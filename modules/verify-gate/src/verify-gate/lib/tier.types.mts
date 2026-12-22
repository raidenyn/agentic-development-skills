// The shapes the tiered runner's parts share: the policy, one run's inputs and its outcomes.
// Type-only: never emitted.

export type Level = 'turn-end' | 'task-end';

export type Check = {
  id: string;
  command: string[];
  dependsOn: string[];
};

export type Gate = { timeoutSeconds: number; commands: Check[] };

export type Policy = {
  base: string;
  taskFiles: string[];
  maxBlocks: number;
  gates: Record<Level, Gate>;
};

/** What one run verifies: the checkout, the policy and every path's fingerprint. */
export type Inputs = {
  /** The symbolic branch, or the commit on a detached HEAD. */
  branch: string;
  head: string;
  /** The merge base of HEAD and the configured target. */
  base: string;
  policy: string;
  tree: string;
  stat: string;
  /** The working-tree diff from `base`, untracked paths included. */
  branchPaths: string[];
  /** Path to a digest of its index mode, object id and stat data. */
  fingerprints: Map<string, string>;
};

/** One begun run. `pending` lacks a current command, and holds null for one that must check broadly. */
export type Attempt = {
  dir: string;
  inputs: Inputs;
  ids: string[];
  pending: Map<string, string[] | null>;
};

export type InputCause = 'base' | 'path' | 'state';
