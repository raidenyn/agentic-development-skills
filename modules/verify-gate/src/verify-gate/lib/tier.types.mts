// The shapes the tiered runner's parts share: the policy, one run's inputs and its outcomes.
// Type-only: never emitted.
import type { Clock } from './clock.types.mts';
import type { Failure, Lock, Spawn } from './gate.mts';
import type { Flagged } from './guard.types.mts';
import type { ExitKind, runCommand } from './run.mts';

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
  testFiles: string[] | null;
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
  /** Path to `<mode> <object id>`, what the guard compares. */
  blobs: Map<string, string>;
};

/** One begun run. `pending` lacks a current command, and holds null for one that must check broadly. */
export type Attempt = {
  dir: string;
  inputs: Inputs;
  ids: string[];
  pending: Map<string, string[] | null>;
};

export type InputCause = 'base' | 'path' | 'state';

/** What one level run needs from its caller, the CLI or a hook. */
export type RunContext = {
  repoRoot: string;
  stateDir: string;
  trigger: 'task' | 'turn-end';
  /** Whether a hook started the run; only then do commands get a phase file. */
  hook: boolean;
  spawn: Spawn;
  clock: Clock;
  signal: AbortSignal;
  /** Epoch milliseconds by which the run must be over, its final validation included. */
  deadline: number;
  cleanupDeadline?: number;
  runCommand?: typeof runCommand;
  /** The reading durations come from; defaults to `performance.now`. */
  elapsedNow?: () => number;
};

/** One command's result. The readings and the exit kind are set only when it started. */
export type Outcome = {
  id: string;
  state: 'passed' | 'cached' | 'failed' | 'blocked';
  tail: string;
  startedAt?: number;
  endedAt?: number;
  exitKind?: ExitKind;
  failure?: Failure;
  phases?: string;
  /** Why a blocked command did not start. */
  reason?: string;
};

/** Why a run certified nothing. `deadline` is the level's own budget. */
export type IncompleteCause = 'aborted' | 'contended' | 'deadline' | 'unstable' | InputCause;

/** A run's context: the scheduler's part, the gate lock and what the caller does with a result. */
export type TierContext = RunContext & {
  lock: Lock;
  /** The verify-gate section as it is now; defaults to the one in `.agents/harness.json`. */
  readSection?: () => unknown;
  /** Runs under the gate lock after a stable run failed. */
  onStableFailure?: (outcomes: Outcome[]) => Promise<void>;
  /** Runs under the gate lock when the budget or the input ended the run; `key` identifies the cause. */
  onIncomplete?: (key: string) => Promise<void>;
  /** Runs under the gate lock when a run without a failed command published nothing as flagged. */
  onFlagged?: (flagged: Flagged) => Promise<void>;
};

export type TierResult = {
  level: Level;
  status: 'passed' | 'skipped' | 'failed' | 'incomplete' | 'flagged';
  /** What changed since a failure; set for `flagged`, and for `failed` when something did. */
  flagged?: Flagged;
  outcomes: Outcome[];
  /** From the first command's start to the last one's end; set only when a command started. */
  elapsedMs?: number;
  cause?: IncompleteCause;
  /** What to tell about an incomplete run. */
  diagnostic: string;
  /** A successful task-end that bound no PR proof, because the checkout was not clean. */
  dirty?: boolean;
};
