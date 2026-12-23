// The shapes of the guard against rewritten tests (guard.mts). Type-only: never emitted.
import type { Level } from './tier.types.mts';
import type { gitRunner } from './tree.mts';

export type Scope = { commands: string[][]; globs: string[]; digest: string };

/** What a run was judged by: read before the commands start, or after them. */
export type Content = {
  scope: Scope;
  blobs: Map<string, string>;
  scripts: string | null;
  named: string[]; // argv elements as root-relative paths, './' and the root prefix removed
};

// base '' without a merge base; ref is the configured base the merge base was taken from
export type Where = { branch: string; head: string; base: string; ref: string };

export type Item = { value: string; base: string };

export type Baseline = {
  version: 1;
  branch: string;
  head: string;
  ref: string;
  level: Level;
  items: Record<string, Item>;
  accepted: Record<string, string>;
};

export type Guard = {
  repoRoot: string;
  dir: string; // the gate's state folder
  git: ReturnType<typeof gitRunner>;
  where: () => Promise<Where>; // memoized
  baseline: Baseline | null; // null: none, unreadable or not applicable
  trees: Map<string, Promise<Map<string, string>>>; // commit -> path -> `<mode> <object id>`
};

/** `labels` for people, `values` the current value per item key, `key` the ledger key. */
export type Flagged = { labels: string[]; values: Record<string, string>; key: string };
