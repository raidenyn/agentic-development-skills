// The finalize-pending stop predicate (spec "Finalize-pending predicate", "Searched checkouts"): a
// change has an apply receipt and no finalize receipt, so the turn end may block until the agent runs
// verify and finalize. Receipts are plain files under `openspec/changes/<name>/`; the checkouts to
// search are read from the git layout on disk, never by running git, because the handler may not spawn
// a process. Every failure to read a receipt is a `StopError`, which the turn end treats as a handler
// failure and fails open: a reminder is never worth blocking on a damaged checkout. A receipt over
// 65,536 bytes is not a failure but makes only its own change not pending.
import { closeSync, constants, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { PendingChange } from './stops.types.mts';

const CHANGES = ['openspec', 'changes'];
const RECEIPT_LIMIT = 65536; // bytes read from one receipt
const WORKTREE_LIMIT = 32; // linked worktrees visited, in `gitdir` file-name order
const NAME_FULL = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ARCHIVE_PREFIX = /^\d{4}-\d{2}-\d{2}-/;
const ITERATION_RE = /^\*\*Iteration\*\*:\s*`?(\d+)`?/m;
const FAIL_TICKED_RE = /^- \[[xX]\] ❌ FAIL/m;
// The warning sign is U+26A0 with an optional variation selector before the space.
const PASS_TICKED_RE = /^- \[[xX]\] (✅ PASS|⚠\ufe0f? PASS WITH WARNINGS)/m;

/** Unreadable state: a receipt or git link the predicate could not read. The caller fails open. */
export class StopError extends Error {
  override name = 'StopError';
}

const failure = (path: string, cause: unknown) =>
  new StopError(`cannot read ${path}: ${cause instanceof Error ? cause.message : String(cause)}`);
const absent = (error: unknown) => {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
};

// Whether `bare` is true in the `[core]` section of a repository config. Only the one value is
// skimmed: true, yes, on or 1, or the key with no value at all. An unreadable config counts as not
// bare, which can only add a main tree that the root list then skips if it is not a directory.
function coreBare(path: string): boolean {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return false;
  }
  let section: string | null = null;
  for (const line of text.split('\n')) {
    const stripped = line.trim();
    if (stripped.startsWith('[') && stripped.includes(']')) {
      const header = stripped.slice(1, stripped.indexOf(']')).split(/\s+/)[0] ?? '';
      section = header.replace(/"/g, '').toLowerCase();
      continue;
    }
    if (section !== 'core') continue;
    const equals = stripped.indexOf('=');
    const key = (equals === -1 ? stripped : stripped.slice(0, equals)).trim().toLowerCase();
    if (key !== 'bare') continue;
    if (equals === -1) return true;
    const value = stripped
      .slice(equals + 1)
      .split(/[#;]/)[0]
      .trim()
      .replace(/^"|"$/g, '')
      .toLowerCase();
    return value === 'true' || value === 'yes' || value === 'on' || value === '1';
  }
  return false;
}

// The common directory a checkout's `.git` points at: the directory itself for a main checkout, the
// `gitdir` target for a linked worktree or a submodule. `commondir` is resolved relative to the gitdir
// when it holds a relative path. A layout that cannot be read gives null, so the checkout is searched
// alone: a missing root can only leave a reminder unblocked, never block on a wrong tree.
function commonDir(repoRoot: string): string | null {
  const dotGit = join(repoRoot, '.git');
  let info: ReturnType<typeof statSync>;
  try {
    info = statSync(dotGit);
  } catch {
    return null;
  }
  if (info.isDirectory()) return dotGit;
  // Only a regular file is read: a FIFO or a socket at `.git` would block or fail the event loop.
  if (!info.isFile()) return null;
  let text: string;
  try {
    text = readFileSync(dotGit, 'utf8');
  } catch {
    return null;
  }
  const match = /^gitdir:\s*(.+?)\s*$/m.exec(text);
  if (match === null || match[1] === '') return null;
  // `worktree.useRelativePaths` writes the target relative to the worktree root.
  const gitdir = resolve(repoRoot, match[1]);
  try {
    const common = readFileSync(join(gitdir, 'commondir'), 'utf8').trim();
    return common === '' ? gitdir : resolve(gitdir, common);
  } catch {
    return gitdir; // a submodule has no commondir: its gitdir is the common directory
  }
}

// The main working tree that shares `common`: the parent of a non-bare repository's `.git` directory.
// A bare repository's common directory is the repository itself, and a submodule's `.git/modules/x`
// has no main tree of its own.
function mainWorkingTree(common: string): string | null {
  const normalised = resolve(common);
  if (basename(normalised) !== '.git') return null;
  if (coreBare(join(normalised, 'config'))) return null;
  return dirname(normalised);
}

// The linked worktrees of `common`, in `gitdir` file-name order, at most 32. Git writes the path of a
// worktree's `.git` file to `<common>/worktrees/<name>/gitdir`, relative to that directory when the
// repository uses relative worktrees; the checkout is the directory that holds it. An entry that is
// not a directory, or has no readable link, is skipped.
function linkedWorktrees(common: string): string[] {
  const directory = join(common, 'worktrees');
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch (error) {
    if (absent(error)) return [];
    throw failure(directory, error);
  }
  names.sort();
  const roots: string[] = [];
  for (const name of names.slice(0, WORKTREE_LIMIT)) {
    const entry = join(directory, name);
    try {
      if (!statSync(entry).isDirectory()) continue;
    } catch {
      continue;
    }
    let target: string;
    try {
      target = readFileSync(join(entry, 'gitdir'), 'utf8').trim();
    } catch (error) {
      if (absent(error)) continue;
      throw failure(join(entry, 'gitdir'), error);
    }
    if (target === '') continue;
    roots.push(dirname(resolve(entry, target)));
  }
  return roots;
}

/**
 * The checkouts to search for a change's receipts, in visit order: the repository root, then its
 * repository's main working tree when it has one, then the linked worktrees in `gitdir` file-name
 * order. Candidates are returned as real paths, skipping one that is not an existing directory, with
 * one real path visited once however many names reach it.
 */
export function changeRoots(repoRoot: string): string[] {
  const candidates = [repoRoot];
  const common = commonDir(repoRoot);
  if (common !== null) {
    const main = mainWorkingTree(common);
    if (main !== null) candidates.push(main);
    candidates.push(...linkedWorktrees(common));
  }
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (candidate === '') continue;
    let real: string;
    try {
      real = realpathSync(candidate);
      if (!statSync(real).isDirectory()) continue;
    } catch {
      continue;
    }
    if (seen.has(real)) continue;
    seen.add(real);
    roots.push(real);
  }
  return roots;
}

// A receipt's text, absent when there is no file, and oversized past the limit. One non-blocking read
// at most, so a FIFO in a change directory cannot hold the hook. Any other open, read or decode
// failure is unreadable state.
type Receipt = { kind: 'text'; text: string } | { kind: 'absent' } | { kind: 'oversized' };

function readReceipt(path: string): Receipt {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (error) {
    if (absent(error)) return { kind: 'absent' };
    throw failure(path, error);
  }
  const buffer = Buffer.allocUnsafe(RECEIPT_LIMIT + 1);
  let size = 0;
  try {
    for (;;) {
      const read = readSync(fd, buffer, size, RECEIPT_LIMIT + 1 - size, null);
      if (read === 0) break;
      size += read;
      if (size > RECEIPT_LIMIT) return { kind: 'oversized' };
    }
  } catch (error) {
    throw failure(path, error);
  } finally {
    try {
      closeSync(fd);
    } catch {}
  }
  try {
    // A fatal decoder: invalid UTF-8 is a damaged receipt, not replacement characters to parse.
    return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)) };
  } catch (error) {
    throw failure(path, error);
  }
}

// The `**Iteration**` number of a receipt; 0 when the line is missing or its digits are unparsable.
function iteration(text: string): number {
  const match = ITERATION_RE.exec(text);
  if (match === null) return 0;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) ? value : 0;
}

// Whether `root` holds the directory `openspec/changes/archive/<YYYY-MM-DD>-<name>/`. The name after
// the date must be exactly `name`, so archiving `hook-add-x` does not clear `add-x`. Only existence
// matters: an entry that is not a directory, or that cannot be stat'ed, is not an archived copy.
function archived(root: string, name: string): boolean {
  const directory = join(root, ...CHANGES, 'archive');
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch (error) {
    if (absent(error)) return false;
    throw failure(directory, error);
  }
  for (const entry of entries) {
    const prefix = ARCHIVE_PREFIX.exec(entry);
    if (prefix === null || entry.slice(prefix[0].length) !== name) continue;
    try {
      if (statSync(join(directory, entry)).isDirectory()) return true;
    } catch {}
  }
  return false;
}

// Whether `path` exists. A finalize receipt only has to exist to clear its change: its contents are
// never read, so even a directory or an oversized file is a finalize receipt.
function present(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch (error) {
    if (absent(error)) return false;
    throw failure(path, error);
  }
}

// The PendingChange for one change, or null when it is not pending. Every root is searched because a
// finalize receipt or an archived copy anywhere clears the change: the checkout may not see a change
// another worktree finalized. The newest apply receipt is the highest iteration, the first root on a
// tie, and only the verify.md beside it decides whether that iteration failed.
function changePending(roots: string[], name: string): PendingChange | null {
  let newest: { iteration: number; root: string } | null = null;
  for (const root of roots) {
    if (archived(root, name)) return null;
    const directory = join(root, ...CHANGES, name);
    if (present(join(directory, 'finalize.md'))) return null;
    const apply = readReceipt(join(directory, 'apply.md'));
    if (apply.kind === 'absent') continue;
    if (apply.kind === 'oversized') return null; // an oversized receipt makes its change not pending
    const at = iteration(apply.text);
    if (newest === null || at > newest.iteration) newest = { iteration: at, root };
  }
  if (newest === null) return null;
  const verify = readReceipt(join(newest.root, ...CHANGES, name, 'verify.md'));
  if (verify.kind === 'oversized') return null;
  let state: PendingChange['verify'] = 'none';
  if (verify.kind === 'text' && iteration(verify.text) === newest.iteration) {
    if (FAIL_TICKED_RE.test(verify.text)) return null;
    if (PASS_TICKED_RE.test(verify.text)) state = 'pass';
  }
  return { name, iteration: newest.iteration, verify: state };
}

/**
 * The changes that need finalize, as PendingChanges sorted by name.
 *
 * `roots` is a `changeRoots` list and `changes` the session change set. A change is pending when some
 * copy in some root has `apply.md`, no copy has `finalize.md`, no root has an archived copy, and the
 * `verify.md` beside the newest `apply.md` is missing, records another iteration, or has no FAIL box
 * ticked. A receipt over the limit makes only its own change not pending; a name that is not a valid
 * change name is skipped. A StopError propagates, so the turn end fails open.
 */
export function finalizePending(roots: string[], changes: string[]): PendingChange[] {
  const pending: PendingChange[] = [];
  for (const name of changes) {
    if (!NAME_FULL.test(name)) continue;
    const found = changePending(roots, name);
    if (found !== null) pending.push(found);
  }
  return pending.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
