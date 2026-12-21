// Type-only declarations of the repository snapshot. Never emitted.

export interface IndexEntry {
  mode: string;
  sha: string;
}

export interface Snapshot {
  /** Resolved repository path. */
  root: string;
  /** `process.platform`, or a test value. */
  platform: string;
  /** Sorted; tracked and untracked-unignored paths, without `/`-ending entries. */
  files: string[];
  index: Map<string, IndexEntry>;
  /** Tracked mode `120000`, or an untracked `lstat` symlink. */
  links: Set<string>;
  /** UTF-8 text, CRLF and lone CR turned into LF; null when the file cannot be read. */
  read(path: string): string | null;
  size(path: string): number | null;
  readlink(path: string): string | null;
  /** `git cat-file -p`. */
  blob(sha: string): string;
  lexists(path: string): boolean;
  /** A real directory, not a link. */
  isDir(path: string): boolean;
}

/** Runs git in the repository and returns its stdout; throws `GitError` when git fails. */
export type GitRunner = (args: string[]) => string;
