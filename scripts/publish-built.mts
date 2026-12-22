// Publishes the built skills of a release as the built tag dist-v<version> (design D5). The release
// workflow runs it after semantic-release has pushed v<version> and published the GitHub release.
//
// When HEAD carries a release tag that has a published GitHub release, it builds dist/skills/, commits
// a copy of it as skills/<name>/..., with groups/<name>/... from the checkout, in a temporary repository (a commit with no parent, on no branch),
// fetches that commit into this repository's object store by path and pushes it to the built tag. The
// built tag is made once and never moved: when the remote has it, an equal tree passes and a different
// one fails. It writes no index, working tree, branch or local tag here, and never forces a push.
//
// Usage: node scripts/publish-built.mts [--remote origin]
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

import { DIST, writeBuild } from './build.mts';
import { GROUPS_REL } from './skills/groups.mts';
import { realRun } from './skills/git.mts';
import type { Run } from './skills/git.types.mts';
import { builtTag } from './skills/pages.mts';

export type Action = 'none' | 'push' | 'same' | 'differs';

type Deps = { run?: Run; build?: (root: string) => void; remote?: string };
type Ctx = { root: string; run: Run; remote: string; version: string; tag: string };
type Built = { commit: string; tree: string };

const RELEASE_RE = /^v(\d+\.\d+\.\d+)$/;
const NAME = 'github-actions[bot]';
const EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

/** A command that failed; its message holds the command, the reason and the runner's stderr. */
class StepError extends Error {}

/** The version of the one stable release tag among the tags at HEAD, or null when there is none; two or more throw. */
export function releaseVersion(tagsAtHead: readonly string[]): string | null {
  const versions = tagsAtHead.map((tag) => RELEASE_RE.exec(tag)?.[1]).filter((v) => v !== undefined);
  if (versions.length > 1) {
    const tags = versions.map((v) => `v${v}`).join(', ');
    throw new StepError(`HEAD has more than one release tag: ${tags}\nSee README → Releasing → Recovery`);
  }
  return versions[0] ?? null;
}

/** What to do with the built tree, given the tree the remote built tag holds (null: no tag). */
export function decide(remoteTree: string | null, builtTree: string): Action {
  if (remoteTree === null) return 'push';
  return remoteTree === builtTree ? 'same' : 'differs';
}

/** True for `gh release view --json isDraft,isPrerelease` output of a release that is neither. */
export function isPublished(json: string): boolean {
  try {
    const value = JSON.parse(json);
    return value?.isDraft === false && value?.isPrerelease === false;
  } catch {
    return false;
  }
}

/** Runs cmd in cwd and returns its stdout, throwing a StepError on a spawn error or non-zero exit. */
function must(run: Run, cwd: string, cmd: string, args: string[]): string {
  const result = run(cmd, args, { cwd });
  if (result.error === undefined && result.status === 0) return result.stdout;
  const reason = result.error !== undefined ? result.error.message : `exit status ${result.status}`;
  const stderr = (result.stderr ?? '').trim();
  throw new StepError(`${[cmd, ...args].join(' ')} failed: ${reason}${stderr === '' ? '' : `\n${stderr}`}`);
}

/** True when GitHub has a published (not draft, not prerelease) release; prints why gh failed. */
function hasPublishedRelease(ctx: Ctx): boolean {
  const args = ['release', 'view', `v${ctx.version}`, '--json', 'isDraft,isPrerelease'];
  const result = ctx.run('gh', args, { cwd: ctx.root });
  if (result.error === undefined && result.status === 0) return isPublished(result.stdout);
  const reason = result.error !== undefined ? result.error.message : (result.stderr ?? '').trim();
  if (reason !== '') console.error(`gh ${args.join(' ')} failed: ${reason}`);
  return false;
}

/** The object the remote built tag points at, or null when the remote has no such tag. */
function remoteTagSha(ctx: Ctx): string | null {
  const out = must(ctx.run, ctx.root, 'git', ['ls-remote', '--tags', ctx.remote, `refs/tags/${ctx.tag}`]);
  const sha = out.trim().split(/\s+/)[0];
  return sha === undefined || sha === '' ? null : sha;
}

/** The tree of the remote built tag, fetched into FETCH_HEAD only: --refmap= keeps a configured
 * remote.<name>.fetch refspec from writing a local tag. */
function remoteTree(ctx: Ctx, sha: string): string {
  must(ctx.run, ctx.root, 'git', ['fetch', '--no-tags', '--refmap=', ctx.remote, `refs/tags/${ctx.tag}`]);
  return must(ctx.run, ctx.root, 'git', ['rev-parse', `${sha}^{tree}`]).trim();
}

/** Every file under dir, relative to base with forward slashes, sorted. */
function filesUnder(base: string, dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true, recursive: true });
  const files = entries.filter((entry) => !entry.isDirectory());
  return files.map((entry) => relative(base, join(entry.parentPath, entry.name)).split('\\').join('/')).sort();
}

/** Fails when the commit lacks a copied file, as a .gitignore or exclude file can make `add -A` do. */
function assertAllCommitted(ctx: Ctx, tmp: string): void {
  const out = must(ctx.run, tmp, 'git', ['ls-tree', '-r', '--name-only', '-z', 'HEAD']);
  const committed = new Set(out.split('\0').filter((path) => path !== ''));
  const folders = ['skills', GROUPS_REL].map((name) => join(tmp, name)).filter((dir) => existsSync(dir));
  const missing = folders.flatMap((dir) => filesUnder(tmp, dir)).filter((path) => !committed.has(path));
  if (missing.length > 0) {
    throw new StepError(`built files not committed (ignored by git?):\n${missing.join('\n')}`);
  }
}

/** Copies the release checkout's groups/ as it is: nothing in it is built. */
function copyGroups(root: string, tmp: string): void {
  const source = join(root, GROUPS_REL);
  if (existsSync(source)) cpSync(source, join(tmp, GROUPS_REL), { recursive: true });
}

/** Commits a copy of dist/skills/ as skills/, and groups/, in the temporary repository tmp. */
function commitBuild(ctx: Ctx, tmp: string, source: string): Built {
  const git = (args: string[]): string => must(ctx.run, tmp, 'git', args).trim();
  git(['init']);
  cpSync(join(ctx.root, DIST), join(tmp, 'skills'), { recursive: true });
  copyGroups(ctx.root, tmp);
  git(['add', '-A']);
  git([
    '-c',
    `user.name=${NAME}`,
    '-c',
    `user.email=${EMAIL}`,
    'commit',
    '-m',
    `build: skills ${ctx.version} from ${source}`,
  ]);
  assertAllCommitted(ctx, tmp);
  return { commit: git(['rev-parse', 'HEAD']), tree: git(['rev-parse', 'HEAD^{tree}']) };
}

/** Carries out the decision; the built commit is fetched from tmp only when it is pushed. */
function act(ctx: Ctx, action: Action, built: Built, tmp: string, remote: string | null): number {
  if (action === 'same') {
    console.log(`${ctx.tag} already holds tree ${built.tree}; nothing to push`);
    return 0;
  }
  if (action === 'differs') {
    console.error(`${ctx.tag} on ${ctx.remote} holds tree ${remote}, but the build is tree ${built.tree}`);
    console.error('A built tag is never moved. See README → Releasing → Recovery');
    return 1;
  }
  must(ctx.run, ctx.root, 'git', ['fetch', tmp, 'HEAD']);
  must(ctx.run, ctx.root, 'git', ['push', ctx.remote, `${built.commit}:refs/tags/${ctx.tag}`]);
  console.log(`pushed ${ctx.tag} (${built.commit}, tree ${built.tree})`);
  return 0;
}

/** Builds, commits in a temporary repository removed in every case, and publishes or compares. */
function publishVersion(ctx: Ctx, build: (root: string) => void): number {
  const source = must(ctx.run, ctx.root, 'git', ['rev-parse', 'HEAD']).trim();
  build(ctx.root);
  const sha = remoteTagSha(ctx);
  const tmp = mkdtempSync(join(tmpdir(), 'publish-built-'));
  try {
    const built = commitBuild(ctx, tmp, source);
    const tree = sha === null ? null : remoteTree(ctx, sha);
    return act(ctx, decide(tree, built.tree), built, tmp, tree);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Publishes the built tag for the release at HEAD of root and returns the exit code. */
export function publishBuilt(root: string, deps: Deps = {}): number {
  const run = deps.run ?? realRun;
  try {
    const tags = must(run, root, 'git', ['tag', '--points-at', 'HEAD']).split(/\r?\n/);
    const version = releaseVersion(tags.filter((tag) => tag !== ''));
    if (version === null) {
      console.log('no release tag at HEAD; nothing to publish');
      return 0;
    }
    const ctx: Ctx = { root, run, remote: deps.remote ?? 'origin', version, tag: builtTag(version) };
    if (!hasPublishedRelease(ctx)) {
      console.error(`v${version} has no published GitHub release`);
      console.error('See README → Releasing → Recovery');
      return 1;
    }
    return publishVersion(ctx, deps.build ?? writeBuild);
  } catch (error) {
    if (!(error instanceof StepError)) throw error;
    console.error(error.message);
    return 1;
  }
}

/** Parses `[--remote <name>]`, returning the remote or null for a usage error. */
function parseRemote(argv: string[]): string | null {
  if (argv.length === 0) return 'origin';
  if (argv.length === 2 && argv[0] === '--remote' && argv[1] !== '') return argv[1];
  return null;
}

if (import.meta.main) {
  const remote = parseRemote(process.argv.slice(2));
  if (remote === null) {
    console.error('Usage: node scripts/publish-built.mts [--remote origin]');
    process.exitCode = 2;
  } else {
    process.exitCode = publishBuilt(resolve(import.meta.dirname, '..'), { remote });
  }
}
