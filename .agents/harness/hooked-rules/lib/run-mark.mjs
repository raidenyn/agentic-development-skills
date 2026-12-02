// Generated from src/hooked-rules/lib/run-mark.mts by scripts/build.mts. Do not edit.
// The conductor run mark (spec "Conductor phase stop", design D1, D2): the phase and hand-off a
// `task-run` thread records at `<git dir>/agent-harness/conductor-run.json`, where the git dir is the
// event checkout's own `.git` directory or the `gitdir:` target of its `.git` file. Only that one
// checkout is read: the mark belongs to exactly one worktree, so a session in a sibling worktree is
// never held by it. The layout and the mark are read from disk, never by running git, because the
// handler may not spawn a process. An absent mark is no mark; anything damaged or invalid is a
// `StopError`, which the turn end treats as a handler failure and fails open.
import { closeSync, constants, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkoutRoot, readLayout, StopError } from './stops.mjs';

export const RUN_MARK = ['agent-harness', 'conductor-run.json'];
const MARK_LIMIT = 65536; // bytes read from the mark; JSON of this contract is far smaller
const GITDIR = /^gitdir:\s*(.+?)\s*$/m;
const HANDOFFS = ['plan-reported', 'waiting', 'pr-armed'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (v, key) => Object.hasOwn(v, key);
const absent = (error) => {
  const code = error.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
};
const invalid = (path, why) => new StopError(`invalid run mark ${path}: ${why}`);
const failure = (path, cause) =>
  new StopError(`cannot read ${path}: ${cause instanceof Error ? cause.message : String(cause)}`);

// A mark's text, or absent when there is no file. Opened non-blocking and checked with fstat, so a
// FIFO or a directory at the path is unreadable state rather than an empty mark. One byte past the
// limit is read, and a fatal decoder is used, so an oversized or non-UTF-8 mark is invalid instead of
// silently truncated or replaced.

function readMark(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (error) {
    if (absent(error)) return { kind: 'absent' };
    throw failure(path, error);
  }
  let size = 0;
  try {
    const buffer = Buffer.allocUnsafe(MARK_LIMIT + 1);
    if (!fstatSync(fd).isFile()) throw new StopError(`cannot read ${path}: not a regular file`);
    for (;;) {
      const read = readSync(fd, buffer, size, MARK_LIMIT + 1 - size, null);
      if (read === 0) break;
      size += read;
    }
    if (size > MARK_LIMIT) throw new StopError(`cannot read ${path}: larger than ${MARK_LIMIT} bytes`);
    return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)) };
  } catch (error) {
    throw error instanceof StopError ? error : failure(path, error);
  } finally {
    try {
      closeSync(fd);
    } catch {}
  }
}

// The hand-off of a parsed mark: present (the key is required), null or one of the known values.
function markHandoff(value, path) {
  if (!hasOwn(value, 'handoff')) throw invalid(path, 'handoff is missing');
  const handoff = value.handoff;
  if (handoff === null) return null;
  if (typeof handoff !== 'string' || !HANDOFFS.includes(handoff)) {
    throw invalid(path, `handoff is not null, ${HANDOFFS.join(', ')}`);
  }
  return handoff;
}

// The predicate fields of a mark's text; every other field is left to `task-run`.
function parseMark(path, text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalid(path, 'not JSON');
  }
  if (!isObject(value)) throw invalid(path, 'not an object');
  const launchKey = value.launchKey;
  if (typeof launchKey !== 'string' || launchKey === '') throw invalid(path, 'launchKey is not a non-empty string');
  const phase = value.phase;
  if (phase !== 'plan' && phase !== 'implement') throw invalid(path, 'phase is not plan or implement');
  return { launchKey, phase, handoff: markHandoff(value, path) };
}

// The git directory a checkout's `.git` names: the directory itself for a main checkout, the `gitdir:`
// target for a linked worktree or a submodule. The target is resolved against the checkout, which
// `checkoutRoot` has already canonicalised, and `commondir` is never followed: the mark belongs to the
// worktree, not the repository.
function gitDirOf(root) {
  const dotGit = join(root, '.git');
  let info;
  try {
    info = statSync(dotGit);
  } catch {
    return null;
  }
  if (info.isDirectory()) return dotGit;
  const file = readLayout(dotGit);
  if (file.kind === 'absent') return null;
  const match = GITDIR.exec(file.text);
  if (match === null || match[1] === '') return null;
  return resolve(root, match[1]);
}

/**
 * The git directory of the checkout that holds `repoRoot`: `.git` itself when it is a directory, else
 * the `gitdir:` target of the `.git` file resolved against the checkout, never the `commondir`.
 * `repoRoot` may be a subdirectory of the checkout. Null when no checkout is found.
 */
export function checkoutGitDir(repoRoot) {
  const root = checkoutRoot(repoRoot);
  return root === null ? null : gitDirOf(root);
}

/**
 * The run mark of the checkout that holds `repoRoot`, or null when there is no checkout or no mark.
 * The mark must be an object with a non-empty string `launchKey`, a `phase` of `plan` or `implement`
 * and a present `handoff` of null or one of `plan-reported`, `waiting`, `pr-armed`; any other JSON, a
 * damaged file or an unreadable path is a `StopError`, so the turn end fails open.
 */
export function readRunMark(repoRoot) {
  const gitDir = checkoutGitDir(repoRoot);
  if (gitDir === null) return null;
  const path = join(gitDir, ...RUN_MARK);
  const file = readMark(path);
  return file.kind === 'absent' ? null : parseMark(path, file.text);
}
