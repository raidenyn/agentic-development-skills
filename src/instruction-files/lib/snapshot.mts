// The snapshot core (design D2): git runs once here, and every check group is a pure function of
// the settings and this snapshot. The file list, the index modes and the links follow veles
// `docs/checks/check_agent_files.py` (`list_files`, `index_entries`, `list_links`, `_read_text`).
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { join, resolve } from 'node:path';

import type { GitRunner, IndexEntry, Snapshot } from './snapshot.types.mts';

const LINK_MODE = '120000';
const NUL = '\0';

/** A git query that failed; the message names the arguments, the repo and git's stderr. */
export class GitError extends Error {}

/** The runner the tool uses: `git <args>` in `repoRoot`, with git's stderr in the error. */
export function execGit(repoRoot: string): GitRunner {
  return (args) => {
    try {
      return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      const detail = collapse(errorText(err));
      throw new GitError(`git ${args.join(' ')} failed in ${repoRoot}: ${detail}`);
    }
  };
}

/** CRLF and lone CR become LF; a snapshot never hands a check group a stray carriage return. */
export function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function errorText(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const stderr = (err as { stderr?: unknown }).stderr;
    if (typeof stderr === 'string') return stderr;
    if (stderr instanceof Uint8Array) return Buffer.from(stderr).toString('utf8');
  }
  return err instanceof Error ? err.message : String(err);
}

function splitNul(output: string): string[] {
  return output.split(NUL).filter((entry) => entry !== '');
}

/** Tracked and untracked-but-not-ignored paths, without directory entries (nested worktrees). */
function fileList(run: GitRunner): string[] {
  return splitNul(run(['ls-files', '-z', '-co', '--exclude-standard']))
    .filter((path) => !path.endsWith('/'))
    .sort();
}

/** One `ls-files -s -z` record: `<mode> <sha> <stage>\t<path>`; malformed records are ignored. */
function indexRecord(record: string): [string, IndexEntry] | null {
  const tab = record.indexOf('\t');
  if (tab < 0) return null;
  const fields = record.slice(0, tab).split(' ');
  const path = record.slice(tab + 1);
  if (path === '' || fields.length < 2) return null;
  return [path, { mode: fields[0], sha: fields[1] }];
}

function indexEntries(run: GitRunner): Map<string, IndexEntry> {
  const index = new Map<string, IndexEntry>();
  for (const record of splitNul(run(['ls-files', '-s', '-z']))) {
    const parsed = indexRecord(record);
    if (parsed !== null) index.set(parsed[0], parsed[1]);
  }
  return index;
}

function lstat(full: string): Stats | null {
  try {
    return lstatSync(full);
  } catch {
    return null;
  }
}

/** Paths that are symlinks: the index mode for tracked ones, the file system for new ones. */
function linkPaths(files: readonly string[], index: Map<string, IndexEntry>, root: string): Set<string> {
  const links = new Set<string>();
  for (const path of files) {
    const entry = index.get(path);
    let linked: boolean;
    if (entry === undefined) linked = lstat(join(root, path))?.isSymbolicLink() ?? false;
    else linked = entry.mode === LINK_MODE;
    if (linked) links.add(path);
  }
  return links;
}

function readText(full: string): string | null {
  try {
    return normalizeText(readFileSync(full).toString('utf8'));
  } catch {
    return null;
  }
}

function sizeOf(full: string): number | null {
  try {
    return statSync(full).size;
  } catch {
    return null;
  }
}

function linkTarget(full: string): string | null {
  try {
    return readlinkSync(full);
  } catch {
    return null;
  }
}

/** `lstat` and not `exists`: a dangling symlink still exists as an entry. */
function exists(full: string): boolean {
  return lstat(full) !== null;
}

/** A real directory; a symlink to a directory is a link, not a directory. */
function isDirectory(full: string): boolean {
  return lstat(full)?.isDirectory() ?? false;
}

/**
 * One snapshot of the repository at `repoRoot`: git through `run` (the injected runner in tests),
 * two listing commands once each, and the worktree read for each accessor call.
 */
export function gitSnapshot(repoRoot: string, run: GitRunner = execGit(repoRoot), platform?: string): Snapshot {
  const root = resolve(repoRoot);
  const files = fileList(run);
  const index = indexEntries(run);
  const links = linkPaths(files, index, root);
  const full = (path: string): string => join(root, path);
  return {
    root,
    platform: platform ?? process.platform,
    files,
    index,
    links,
    read: (path) => readText(full(path)),
    size: (path) => sizeOf(full(path)),
    readlink: (path) => linkTarget(full(path)),
    blob: (sha) => run(['cat-file', '-p', sha]),
    lexists: (path) => exists(full(path)),
    isDir: (path) => isDirectory(full(path)),
  };
}
