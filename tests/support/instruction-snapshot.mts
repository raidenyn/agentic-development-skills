// The in-memory `Snapshot` the unit tests build: no git runs, so the unit preload's child-process
// block never fires, and every kind of entry the brief names answers the accessors the check
// groups use. It lives in `tests/support/` because the build ships every non-test `.mts` under
// `src/<tool>/`.
import { normalizeText } from '../../modules/instruction-files/src/instruction-files/lib/snapshot.mts';
import type { IndexEntry, Snapshot } from '../../modules/instruction-files/src/instruction-files/lib/snapshot.types.mts';

export interface MemorySnapshotSpec {
  /** Worktree regular files, tracked unless listed in `untracked`. */
  files?: Record<string, string>;
  /** Keys of `files` that are not in the index. */
  untracked?: string[];
  /** Tracked links present in the worktree (index mode `120000`). */
  links?: Record<string, string>;
  /** Worktree links not in the index. */
  untrackedLinks?: Record<string, string>;
  /** Index-only links absent from the worktree; `blob` returns the target. */
  committedLinks?: Record<string, string>;
  /** Worktree regular files whose index entry is a link; `blob` returns `target`. */
  standIns?: Record<string, { content: string; target: string }>;
  /** Real directories. */
  dirs?: string[];
  /** Present paths whose `read` returns null. */
  unreadable?: string[];
  platform?: string;
}

/** The root every in-memory snapshot reports; no check reads it. */
const ROOT = '/repo';
const FILE_MODE = '100644';
const LINK_MODE = '120000';

interface Blobs {
  bySha: Map<string, string>;
  byContent: Map<string, string>;
}

function intern(blobs: Blobs, content: string): string {
  const known = blobs.byContent.get(content);
  if (known !== undefined) return known;
  const sha = `blob-${blobs.byContent.size + 1}`;
  blobs.byContent.set(content, sha);
  blobs.bySha.set(sha, content);
  return sha;
}

/** The tracked regular files: index mode `100644`, with their content readable and blob-able. */
function trackedFiles(
  spec: MemorySnapshotSpec,
  index: Map<string, IndexEntry>,
  contents: Map<string, string>,
  blobs: Blobs,
): void {
  const untracked = new Set(spec.untracked ?? []);
  for (const [path, content] of Object.entries(spec.files ?? {})) {
    contents.set(path, content);
    if (!untracked.has(path)) index.set(path, { mode: FILE_MODE, sha: intern(blobs, content) });
  }
}

/**
 * The links. `links`, `committedLinks` and `standIns` are index mode `120000`; `untrackedLinks` is
 * not in the index. Only `links` and `untrackedLinks` are in the worktree as links, so only they
 * answer `readlink`; a stand-in is a regular file on disk and a committed link is not checked out.
 */
function linkEntries(spec: MemorySnapshotSpec, index: Map<string, IndexEntry>, blobs: Blobs): Map<string, string> {
  const targets = new Map<string, string>();
  for (const [path, target] of Object.entries(spec.links ?? {})) {
    targets.set(path, target);
    index.set(path, { mode: LINK_MODE, sha: intern(blobs, target) });
  }
  for (const [path, target] of Object.entries(spec.untrackedLinks ?? {})) targets.set(path, target);
  for (const [path, target] of Object.entries(spec.committedLinks ?? {})) {
    index.set(path, { mode: LINK_MODE, sha: intern(blobs, target) });
  }
  for (const [path, standIn] of Object.entries(spec.standIns ?? {})) {
    index.set(path, { mode: LINK_MODE, sha: intern(blobs, standIn.target) });
  }
  return targets;
}

function linkPathSet(spec: MemorySnapshotSpec): Set<string> {
  return new Set([
    ...Object.keys(spec.links ?? {}),
    ...Object.keys(spec.untrackedLinks ?? {}),
    ...Object.keys(spec.committedLinks ?? {}),
    ...Object.keys(spec.standIns ?? {}),
  ]);
}

/** Every path the worktree holds: regular files, links, stand-ins, unreadable entries and folders. */
function worktreePathList(spec: MemorySnapshotSpec, dirs: Set<string>): string[] {
  return [
    ...Object.keys(spec.files ?? {}),
    ...(spec.untracked ?? []),
    ...Object.keys(spec.links ?? {}),
    ...Object.keys(spec.untrackedLinks ?? {}),
    ...Object.keys(spec.standIns ?? {}),
    ...(spec.unreadable ?? []).filter((path) => !dirs.has(path)),
  ];
}

function fileList(spec: MemorySnapshotSpec, dirs: Set<string>): string[] {
  const tracked = [...worktreePathList(spec, dirs), ...Object.keys(spec.committedLinks ?? {})];
  return [...new Set(tracked)].sort();
}

function sizeOf(contents: Map<string, string>, path: string): number | null {
  const content = contents.get(path);
  return content === undefined ? null : Buffer.byteLength(content, 'utf8');
}

function blobOf(blobs: Blobs, sha: string): string {
  const content = blobs.bySha.get(sha);
  if (content === undefined) throw new Error(`no blob ${sha}`);
  return content;
}

/**
 * One snapshot from the spec: every index path (committed links included) is in `files`, untracked
 * entries are too, `links` holds every link kind, and `lexists` is true for every worktree entry.
 */
export function memorySnapshot(spec: MemorySnapshotSpec): Snapshot {
  const dirs = new Set(spec.dirs ?? []);
  const unreadable = new Set(spec.unreadable ?? []);
  const blobs: Blobs = { bySha: new Map(), byContent: new Map() };
  const index = new Map<string, IndexEntry>();
  const contents = new Map<string, string>();
  trackedFiles(spec, index, contents, blobs);
  const targets = linkEntries(spec, index, blobs);
  for (const [path, standIn] of Object.entries(spec.standIns ?? {})) contents.set(path, standIn.content);
  const present = new Set([...worktreePathList(spec, dirs), ...dirs]);
  return {
    root: ROOT,
    platform: spec.platform ?? process.platform,
    files: fileList(spec, dirs),
    index,
    links: linkPathSet(spec),
    read: (path) => {
      const content = contents.get(path);
      return content === undefined || unreadable.has(path) ? null : normalizeText(content);
    },
    size: (path) => sizeOf(contents, path),
    readlink: (path) => targets.get(path) ?? null,
    blob: (sha) => blobOf(blobs, sha),
    lexists: (path) => present.has(path),
    isDir: (path) => dirs.has(path),
  };
}
