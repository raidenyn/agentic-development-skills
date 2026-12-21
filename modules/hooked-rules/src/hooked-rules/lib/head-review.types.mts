import type { HandlerContext, WorkerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';

// What one process run gives back to the head-review check: the exit code (null when it did not
// start or was killed), its output, and whether it ran out of time, was cut at the output limit, or
// failed to start (`error`, e.g. `spawn gh ENOENT`). Type-only: never emitted.
export type RunResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  error?: string;
};

// Runs one command in the checkout the runner was made for, within `timeoutMs`. It never rejects: a
// spawn failure is `{ code: null, error }`. Type-only: never emitted.
export type Runner = (argv: readonly string[], timeoutMs: number) => Promise<RunResult>;

// The input of one head-review check. `selector` is the PR number, URL or branch (null: the current
// branch's PR); `ghRepo` the `owner/name` passed to `gh -R` (null: `gh` reads `GH_REPO` or the
// checkout); `deadline` the epoch ms by which every call must end; `ciDraftPass` makes a draft PR
// pass with a notice; `now` reads the deadline, absent reads `Date.now` per call. Type-only: never
// emitted.
export type HeadReviewInput = {
  selector: string | null;
  ghRepo: string | null;
  runner: Runner;
  deadline: number;
  ciDraftPass: boolean;
  now?: () => number;
};

// The outcome of one head-review check: a pass, with a notice when the check did not apply, or a
// failure text that starts `head-review: ` and ends with a recovery line. Type-only: never emitted.
export type HeadReviewResult = { ok: true; notice?: string } | { ok: false; text: string };

// The fields of `gh pr view --json` the check reads. Type-only: never emitted.
export type PullRequest = {
  number: number;
  url: string;
  body: string;
  headRefOid: string;
  baseRefName: string;
  isDraft: boolean;
};

// One commit of the `git log` listing: its sha, parents, subject and changed paths. Type-only: never
// emitted.
export type LoggedCommit = { sha: string; parents: string[]; subject: string; files: string[] };

// The state of one running check: its input, the PR number once known (it picks the recovery line)
// and the private ref prefix once the fetch is about to run (it decides the cleanup). Type-only:
// never emitted.
export type CheckState = { input: HeadReviewInput; number: number | null; prefix: string | null };

// What the built-in proof reads of the handler context: the checkout, the deadline, the signal and,
// inside a worker, the supervisor's spawn. Type-only: never emitted.
export type ProofContext = Pick<HandlerContext, 'repoRoot' | 'deadline' | 'signal'> &
  Partial<Pick<WorkerContext, 'spawn'>>;

// The context a runner made from the supervisor's spawn is bound to. Type-only: never emitted.
export type SpawnContext = Pick<HandlerContext, 'repoRoot' | 'signal'> & Pick<WorkerContext, 'spawn'>;
