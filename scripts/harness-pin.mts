// Installs a named release of the harness tools into this repository's .agents/harness/ (design D7).
//
// A release has both the release tag v<version> and the built tag dist-v<version> locally. The pin
// needs a clean working tree and notes the commit it is on. It then works in a temporary detached
// checkout of that commit: it extracts the built tag's skills/ to a temporary folder, runs every
// installed tool's check, runs each built tool's own update there (hook-runtime first, rule-engine
// second, the rest in lock order) and writes .agents/harness/release.json. Only when all of that
// passed does it copy the paths git status reports in the temporary checkout into the working tree,
// after checking that the working tree is still on the starting commit and that each of those paths
// still equals that commit's. It never restores, resets or cleans the working tree, and removes the
// temporary checkout and folder in every case.
//
// --check compares every tool folder the lock lists with the same tool in the recorded release's built
// tag and fails on each file that differs, is missing or is extra, on a recorded tag that is absent or
// points at another commit, and on a missing record unless --allow-unpinned is given. Like the tools'
// own file list, it skips every file or folder whose name starts with a dot. --status prints the
// record, the newest release that has both tags and how many releases are newer; it exits 0 whatever
// the distance, and 1 only when git or the record cannot be read.
//
// Usage: node scripts/harness-pin.mts <version> | --check [--allow-unpinned] | --status
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';

import type { PinRecord } from './harness-pin.types.mts';
import { realRun } from './skills/git.mts';
import type { Run } from './skills/git.types.mts';
import { builtTag } from './skills/pages.mts';

export const RECORD = '.agents/harness/release.json';
const LOCK = '.agents/harness/lock.json';
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const FETCH = 'Run `git fetch --tags` if the release was published, or name a published release.';
const FETCH_RECORDED = 'Run `git fetch --tags`, or pin a published release.';
const RESTORE =
  'Restore .agents/harness from a commit where its check passes (for example `git checkout origin/main -- .agents/harness`), commit it and pin again.';
const USAGE = 'Usage: node scripts/harness-pin.mts <version> | --check [--allow-unpinned] | --status';
const UNPINNED = 'not pinned to a release';

/** A refusal or a failed step; its message is printed and the pin exits 1. */
class PinError extends Error {}

type Ctx = {
  root: string;
  run: Run;
  version: string;
  tag: string;
  commit: string;
  start: string;
  tmp: string;
  stage: string;
};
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

/** The order the tools are updated in: hook-runtime, then the rule engine its plug-ins need, then the rest as given. */
export function toolOrder(lockTools: readonly string[]): string[] {
  const first = ['hook-runtime', 'rule-engine'].filter((tool) => lockTools.includes(tool));
  return [...first, ...lockTools.filter((tool) => !first.includes(tool))];
}

/** The name a built tool.json gives; a file that is not JSON is a PinError naming tag and tool. */
function builtName(meta: string, tag: string, tool: string): unknown {
  try {
    return JSON.parse(readFileSync(meta, 'utf8'))?.name;
  } catch (error) {
    throw new PinError(`${tag} holds a ${tool} tool.json that cannot be read: ${(error as Error).message}`);
  }
}

/** The folder skills/<skill>/assets/<tool> under extracted (taken from tag) whose tool.json names tool, or null. */
export function findBuiltTool(extracted: string, tool: string, tag = 'the release'): string | null {
  const skills = join(extracted, 'skills');
  if (!existsSync(skills)) return null;
  for (const skill of readdirSync(skills).sort()) {
    const folder = join(skills, skill, 'assets', tool);
    const meta = join(folder, 'tool.json');
    if (existsSync(meta) && builtName(meta, tag, tool) === tool) return folder;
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
  if (must(run, root, 'git', ['status', '--porcelain', '--untracked-files=normal']).trim() === '') return;
  throw new PinError('the working tree must be clean: commit or remove every change and untracked file first');
}

/** Writes the skills/ of the built tag's tree rev to <tmp>/built. */
function extract(run: Run, root: string, tmp: string, rev: string): string {
  const tar = join(tmp, 'built.tar');
  const built = join(tmp, 'built');
  must(run, root, 'git', ['archive', '--format=tar', `--output=${tar}`, rev, 'skills']);
  mkdirSync(built);
  must(run, root, 'tar', ['-xf', tar, '-C', built]);
  return built;
}

/** The tools the lock under dir lists, in update order. */
function lockTools(dir: string): string[] {
  try {
    return toolOrder(Object.keys(JSON.parse(readFileSync(join(dir, LOCK), 'utf8')).tools));
  } catch (error) {
    throw new PinError(`cannot read the tools of ${LOCK}: ${(error as Error).message}`);
  }
}

const noBuiltTool = (tag: string, tool: string): string => `${tag} holds no built ${tool} tool, which ${LOCK} lists`;

/** Each tool's built folder; refuses a release that lacks a listed tool. */
function builtTools(ctx: Ctx, built: string, tools: string[]): Map<string, string> {
  const folders = new Map<string, string>();
  for (const tool of tools) {
    const folder = findBuiltTool(built, tool, ctx.tag);
    if (folder === null) throw new PinError(noBuiltTool(ctx.tag, tool));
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
  const built = extract(ctx.run, ctx.root, ctx.tmp, ctx.commit);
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

/** Removes the folders above target that its deletion left empty, up to the repository root. */
function removeEmptyParents(root: string, target: string): void {
  for (let dir = dirname(target); dir !== root && readdirSync(dir).length === 0; dir = dirname(dir)) rmdirSync(dir);
}

/** Copies or deletes one path of the stage's result in the working tree. */
function copyOne(ctx: Ctx, change: Change): void {
  const target = join(ctx.root, change.path);
  if (change.deleted) {
    rmSync(target, { force: true });
    removeEmptyParents(ctx.root, target);
    return;
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(ctx.stage, change.path), target);
}

/** Copies the stage's finished result into the working tree, path by path. */
function apply(ctx: Ctx): void {
  const list = changes(ctx);
  requireUnmoved(ctx);
  requireUnchanged(ctx, list);
  for (const change of list) {
    try {
      copyOne(ctx, change);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new PinError(
        `copying ${change.path} failed (${reason}); .agents/harness may be half-written. ` +
          'Run git checkout -- .agents/harness and remove any new untracked files there before pinning again',
      );
    }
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

/** Calls fn with a temporary folder, removed in every case. */
function withTemp<T>(fn: (tmp: string) => T): T {
  const tmp = mkdtempSync(join(tmpdir(), 'harness-pin-'));
  try {
    return fn(tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Runs fn and returns its exit code; a PinError is printed and becomes 1. */
function report(fn: () => number): number {
  try {
    return fn();
  } catch (error) {
    if (!(error instanceof PinError)) throw error;
    console.error(error.message);
    return 1;
  }
}

/** Installs release version into the repository at root and returns the exit code. */
export function pin(version: string, root: string, run: Run = realRun): number {
  return report(() => {
    if (!VERSION_RE.test(version)) throw new PinError(`${version} is not a release version (major.minor.patch)`);
    const commit = requireTags(run, root, version);
    requireClean(run, root);
    const start = must(run, root, 'git', ['rev-parse', 'HEAD']).trim();
    const base = { root, run, version, tag: builtTag(version), commit, start };
    withTemp((tmp) => inStage({ ...base, tmp, stage: join(tmp, 'stage') }));
    console.log(`.agents/harness now holds release ${version} (${builtTag(version)} at ${commit})`);
    return 0;
  });
}

/** The record, with a record that cannot be read turned into a PinError. */
function loadRecord(root: string): PinRecord | null {
  try {
    return readRecord(root);
  } catch (error) {
    throw new PinError(`cannot read ${RECORD}: ${(error as Error).message}`);
  }
}

/** Refuses a recorded built tag that is absent or points at a commit other than the recorded one. */
function requireRecordedTag(run: Run, root: string, tag: string, recorded: string): void {
  const commit = tagCommit(run, root, tag);
  if (commit === null) throw new PinError(`There is no local tag ${tag}, which ${RECORD} names. ${FETCH_RECORDED}`);
  if (commit === recorded) return;
  throw new PinError(
    `${tag} points at ${commit}, but ${RECORD} records ${recorded}; the built tag moved since the pin`,
  );
}

/**
 * Every file under dir, relative to dir with / separators, sorted; none when dir is absent. Like the
 * tools' listToolFiles, it skips every file or folder whose name starts with a dot.
 */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep))
    .filter((parts) => !parts.some((part) => part.startsWith('.')))
    .map((parts) => parts.join('/'))
    .sort();
}

/** Each file of the installed folder that differs from the built one, is missing there or is extra. */
function compareFolders(installed: string, built: string, label: string): string[] {
  const have = filesUnder(installed);
  const want = filesUnder(built);
  const problems: string[] = [];
  for (const file of want) {
    if (!have.includes(file)) problems.push(`${label}/${file} is missing (the release has it)`);
    else if (!readFileSync(join(installed, file)).equals(readFileSync(join(built, file))))
      problems.push(`${label}/${file} differs from the release`);
  }
  for (const file of have) if (!want.includes(file)) problems.push(`${label}/${file} is extra (the release lacks it)`);
  return problems;
}

/** The problems of every tool the lock lists against the built tag's tree at commit. */
function compareRelease(run: Run, root: string, tag: string, commit: string): string[] {
  return withTemp((tmp) => {
    const built = extract(run, root, tmp, commit);
    return lockTools(root).flatMap((tool) => {
      const folder = findBuiltTool(built, tool, tag);
      if (folder === null) return [noBuiltTool(tag, tool)];
      const label = `.agents/harness/${tool}`;
      return compareFolders(join(root, '.agents', 'harness', tool), folder, label);
    });
  });
}

/** The exit code for a repository with no record. */
function unpinned(allowUnpinned: boolean): number {
  if (!allowUnpinned) {
    throw new PinError(
      `this repository is ${UNPINNED}: ${RECORD} does not exist; pin a release with \`node scripts/harness-pin.mts <version>\``,
    );
  }
  console.log(UNPINNED);
  return 0;
}

/** Compares the installed tools with the recorded release and returns the exit code. */
export function checkPin(root: string, allowUnpinned: boolean, run: Run = realRun): number {
  return report(() => {
    const record = loadRecord(root);
    if (record === null) return unpinned(allowUnpinned);
    const tag = builtTag(record.release);
    requireRecordedTag(run, root, tag, record.commit);
    const problems = compareRelease(run, root, tag, record.commit);
    const name = `release ${record.release} (${tag} at ${record.commit})`;
    if (problems.length > 0) throw new PinError([`.agents/harness differs from ${name}:`, ...problems].join('\n'));
    console.log(`.agents/harness equals ${name}`);
    return 0;
  });
}

/** Negative, zero or positive as version a is below, equal to or above version b (major.minor.patch). */
function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

/** The versions that have both v<version> and dist-v<version> among tags, in version order. */
export function releases(tags: readonly string[]): string[] {
  const names = new Set(tags);
  const versions = tags.filter((tag) => tag.startsWith('v')).map((tag) => tag.slice(1));
  return versions.filter((v) => VERSION_RE.test(v) && names.has(builtTag(v))).sort(compareVersions);
}

/** The versions of all above pinned, in the order given. */
export function newer(all: readonly string[], pinned: string): string[] {
  return all.filter((version) => compareVersions(version, pinned) > 0);
}

function statusLine(record: PinRecord | null, all: string[]): string {
  const newest = all.length === 0 ? 'no release has a built tag' : `newest release ${all.at(-1)}`;
  if (record === null) return `${UNPINNED}; ${newest}`;
  const pinned = `pinned to release ${record.release} (${builtTag(record.release)} at ${record.commit})`;
  return `${pinned}; ${newest}; ${newer(all, record.release).length} newer`;
}

/** Prints the record, the newest release and how many releases are newer; returns the exit code. */
export function status(root: string, run: Run = realRun): number {
  return report(() => {
    const tags = must(run, root, 'git', ['tag', '--list']).split('\n');
    console.log(statusLine(loadRecord(root), releases(tags.map((tag) => tag.trim()))));
    return 0;
  });
}

/** The exit code of the command argv names, or null when argv names none. */
function dispatch(argv: string[], root: string, run: Run): number | null {
  const options = [...argv].sort().join(' ');
  if (options === '--check') return checkPin(root, false, run);
  if (options === '--allow-unpinned --check') return checkPin(root, true, run);
  if (options === '--status') return status(root, run);
  if (argv.length === 1 && !argv[0].startsWith('-')) return pin(argv[0], root, run);
  return null;
}

/** Parses the arguments and runs the pin, --check or --status; returns 2 for a usage error. */
export function main(argv: string[], root: string = resolve(import.meta.dirname, '..'), run: Run = realRun): number {
  const code = dispatch(argv, root, run);
  if (code !== null) return code;
  console.error(USAGE);
  return 2;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
