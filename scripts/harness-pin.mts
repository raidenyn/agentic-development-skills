// Installs a named release of the harness tools into this repository's .agents/harness/ (design D7).
//
// A release has both the release tag v<version> and the built tag dist-v<version> locally. The pin
// needs a clean working tree and notes the commit it is on. It then works in a temporary detached
// checkout of that commit: it extracts the built tag's skills/ to a temporary folder, runs every
// installed tool's check, runs each built tool's own update there (hook-runtime first, the rest in
// lock order) and writes .agents/harness/release.json. Only when all of that passed does it copy the
// paths git status reports in the temporary checkout into the working tree, after checking that the
// working tree is still on the starting commit and that each of those paths still equals that
// commit's. It never restores, resets or cleans the working tree, and removes the temporary checkout
// and folder in every case.
//
// Usage: node scripts/harness-pin.mts <version>
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import type { PinRecord } from './harness-pin.types.mts';
import { realRun } from './skills/git.mts';
import type { Run } from './skills/git.types.mts';
import { builtTag } from './skills/pages.mts';

export const RECORD = '.agents/harness/release.json';
const LOCK = '.agents/harness/lock.json';
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const FETCH = 'Run `git fetch --tags` if the release was published, or name a published release.';
const RESTORE =
  'Restore .agents/harness from a commit where its check passes (for example `git checkout origin/main -- .agents/harness`), commit it and pin again.';
const USAGE = 'Usage: node scripts/harness-pin.mts <version>';

/** A refusal or a failed step; its message is printed and the pin exits 1. */
class PinError extends Error {}

type Base = { root: string; run: Run; version: string; tag: string; commit: string; start: string };
type Ctx = Base & { tmp: string; stage: string };
type Change = { path: string; added: boolean; deleted: boolean };
type Result = ReturnType<Run>;

const succeeded = (result: Result): boolean => result.error === undefined && result.status === 0;

/** A failed command's reason and both of its streams, for a message. */
function failure(cmd: string, args: string[], result: Result): string {
  const reason = result.error !== undefined ? result.error.message : `exit status ${result.status}`;
  const output = `${result.stdout}${result.stderr ?? ''}`.trim();
  return `${[cmd, ...args].join(' ')} failed: ${reason}${output === '' ? '' : `\n${output}`}`;
}

/** Runs cmd in cwd and returns its stdout, throwing a PinError on a spawn error or non-zero exit. */
function must(run: Run, cwd: string, cmd: string, args: string[]): string {
  const result = run(cmd, args, { cwd });
  if (succeeded(result)) return result.stdout;
  throw new PinError(failure(cmd, args, result));
}

/** The recorded release of the repository at root, or null when it has no record. */
export function readRecord(root: string): PinRecord | null {
  const file = join(root, RECORD);
  if (!existsSync(file)) return null;
  const value = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof value?.release !== 'string' || typeof value?.commit !== 'string') {
    throw new Error(`${RECORD} is not a valid release record`);
  }
  return { release: value.release, commit: value.commit };
}

/** The order the tools are updated in: hook-runtime first, the rest as given. */
export function toolOrder(lockTools: readonly string[]): string[] {
  const rest = lockTools.filter((tool) => tool !== 'hook-runtime');
  return lockTools.includes('hook-runtime') ? ['hook-runtime', ...rest] : rest;
}

/** The folder skills/<skill>/assets/<tool> under extracted whose tool.json names tool, or null. */
export function findBuiltTool(extracted: string, tool: string): string | null {
  const skills = join(extracted, 'skills');
  if (!existsSync(skills)) return null;
  for (const skill of readdirSync(skills).sort()) {
    const folder = join(skills, skill, 'assets', tool);
    const meta = join(folder, 'tool.json');
    if (existsSync(meta) && JSON.parse(readFileSync(meta, 'utf8'))?.name === tool) return folder;
  }
  return null;
}

/** The commit a local tag points at, or null when there is no such tag. */
function tagCommit(run: Run, root: string, tag: string): string | null {
  const result = run('git', ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], { cwd: root });
  return succeeded(result) ? result.stdout.trim() : null;
}

/** The built tag's commit; refuses a release that lacks either of its tags. */
function requireTags(run: Run, root: string, version: string): string {
  const tag = builtTag(version);
  const commit = tagCommit(run, root, tag);
  if (commit === null) throw new PinError(`There is no local tag ${tag}. ${FETCH}`);
  if (tagCommit(run, root, `v${version}`) === null) throw new PinError(`There is no local tag v${version}. ${FETCH}`);
  return commit;
}

function requireClean(run: Run, root: string): void {
  if (must(run, root, 'git', ['status', '--porcelain']).trim() === '') return;
  throw new PinError('the working tree must be clean: commit or remove every change and untracked file first');
}

/** Writes the built tag's skills/ to <tmp>/built. */
function extract(ctx: Ctx): string {
  const tar = join(ctx.tmp, 'built.tar');
  const built = join(ctx.tmp, 'built');
  must(ctx.run, ctx.root, 'git', ['archive', '--format=tar', `--output=${tar}`, ctx.tag, 'skills']);
  mkdirSync(built);
  must(ctx.run, ctx.root, 'tar', ['-xf', tar, '-C', built]);
  return built;
}

/** The tools the temporary checkout's lock lists, in update order. */
function lockTools(stage: string): string[] {
  try {
    return toolOrder(Object.keys(JSON.parse(readFileSync(join(stage, LOCK), 'utf8')).tools));
  } catch (error) {
    throw new PinError(`cannot read the tools of ${LOCK}: ${(error as Error).message}`);
  }
}

/** Each tool's built folder; refuses a release that lacks a listed tool. */
function builtTools(ctx: Ctx, built: string, tools: string[]): Map<string, string> {
  const folders = new Map<string, string>();
  for (const tool of tools) {
    const folder = findBuiltTool(built, tool);
    if (folder === null) throw new PinError(`${ctx.tag} holds no built ${tool} tool, which ${LOCK} lists`);
    folders.set(tool, folder);
  }
  return folders;
}

/** Runs every installed tool's check in the temporary checkout before the first update. */
function preflight(ctx: Ctx, tools: string[]): void {
  for (const tool of tools) {
    const args = [join('.agents', 'harness', tool, 'cli.mjs'), 'check'];
    const result = ctx.run('node', args, { cwd: ctx.stage });
    if (!succeeded(result))
      throw new PinError(`The installed ${tool} fails its check:\n${failure('node', args, result)}\n${RESTORE}`);
  }
}

/** Runs each built tool's own update with the temporary checkout as the repository. */
function update(ctx: Ctx, folders: Map<string, string>): void {
  for (const [tool, folder] of folders) {
    const args = [join(folder, 'cli.mjs'), 'update'];
    const result = ctx.run('node', args, { cwd: ctx.stage });
    if (!succeeded(result))
      throw new PinError(`The update of ${tool} failed; nothing was copied:\n${failure('node', args, result)}`);
  }
}

function writeRecord(ctx: Ctx): void {
  const record: PinRecord = { release: ctx.version, commit: ctx.commit };
  try {
    writeFileSync(join(ctx.stage, RECORD), `${JSON.stringify(record, null, 2)}\n`);
  } catch (error) {
    throw new PinError(`cannot write ${RECORD}: ${(error as Error).message}`);
  }
}

/** Extracts the release, checks the installed tools, updates them and writes the record, all in the stage. */
function install(ctx: Ctx): void {
  const built = extract(ctx);
  const tools = lockTools(ctx.stage);
  const folders = builtTools(ctx, built, tools);
  preflight(ctx, tools);
  update(ctx, folders);
  writeRecord(ctx);
}

/** The paths the stage changed, added or deleted against the starting commit. */
function changes(ctx: Ctx): Change[] {
  const args = ['status', '--porcelain', '-z', '--untracked-files=all'];
  const entries = must(ctx.run, ctx.stage, 'git', args)
    .split('\0')
    .filter((entry) => entry !== '');
  return entries.map((entry) => {
    const path = entry.slice(3);
    return { path, added: entry.startsWith('??'), deleted: !existsSync(join(ctx.stage, path)) };
  });
}

function requireUnmoved(ctx: Ctx): void {
  const head = must(ctx.run, ctx.root, 'git', ['rev-parse', 'HEAD']).trim();
  if (head === ctx.start) return;
  throw new PinError(`the working tree moved from ${ctx.start} to ${head} while the pin ran; nothing was copied`);
}

/** True when the working tree's path still equals the starting commit's (absent where it has none). */
function unchanged(ctx: Ctx, change: Change): boolean {
  if (change.added) return !existsSync(join(ctx.root, change.path));
  const args = ['diff', '--quiet', ctx.start, '--', change.path];
  const result = ctx.run('git', args, { cwd: ctx.root });
  if (result.error === undefined && (result.status === 0 || result.status === 1)) return result.status === 0;
  throw new PinError(failure('git', args, result));
}

function requireUnchanged(ctx: Ctx, list: Change[]): void {
  for (const change of list) {
    if (unchanged(ctx, change)) continue;
    throw new PinError(`${change.path} changed in the working tree while the pin ran; nothing was copied`);
  }
}

/** Copies the stage's finished result into the working tree, path by path. */
function apply(ctx: Ctx): void {
  const list = changes(ctx);
  requireUnmoved(ctx);
  requireUnchanged(ctx, list);
  for (const change of list) {
    const target = join(ctx.root, change.path);
    if (change.deleted) {
      rmSync(target, { force: true });
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(ctx.stage, change.path), target);
  }
}

/** Works in a detached checkout of the starting commit, removed in every case. */
function inStage(ctx: Ctx): void {
  must(ctx.run, ctx.root, 'git', ['worktree', 'add', '--detach', ctx.stage, ctx.start]);
  try {
    install(ctx);
    apply(ctx);
  } finally {
    const args = ['worktree', 'remove', '--force', ctx.stage];
    const result = ctx.run('git', args, { cwd: ctx.root });
    if (!succeeded(result)) console.error(failure('git', args, result));
  }
}

/** Runs the pin in a temporary folder, removed in every case. */
function pinFrom(base: Base): void {
  const tmp = mkdtempSync(join(tmpdir(), 'harness-pin-'));
  try {
    inStage({ ...base, tmp, stage: join(tmp, 'stage') });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Installs release version into the repository at root and returns the exit code. */
export function pin(version: string, root: string, run: Run = realRun): number {
  try {
    if (!VERSION_RE.test(version)) throw new PinError(`${version} is not a release version (major.minor.patch)`);
    const commit = requireTags(run, root, version);
    requireClean(run, root);
    const start = must(run, root, 'git', ['rev-parse', 'HEAD']).trim();
    pinFrom({ root, run, version, tag: builtTag(version), commit, start });
    console.log(`.agents/harness now holds release ${version} (${builtTag(version)} at ${commit})`);
    return 0;
  } catch (error) {
    if (!(error instanceof PinError)) throw error;
    console.error(error.message);
    return 1;
  }
}

/** Parses `<version>` and runs the pin; returns 2 for a usage error. */
export function main(argv: string[], root: string = resolve(import.meta.dirname, '..'), run: Run = realRun): number {
  if (argv.length !== 1 || argv[0].startsWith('-')) {
    console.error(USAGE);
    return 2;
  }
  return pin(argv[0], root, run);
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
