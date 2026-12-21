// The built-in `head-review` proof of the handler (spec "Built-in head-review proof", design D5, D6,
// D11): one check per distinct PR the gated segments name, run in parallel through a runner that is
// the factory's or wraps the supervisor's `ctx.spawn`, raced against the proof cutoff. The worker
// never starts a process itself.
import { headReviewSegments, PROOF_RESERVE_MS } from './deliver.mts';
import { checkHeadReview, HEAD_REVIEW, RECOVERY_NO_PR } from './head-review.mts';
import { readTarget } from './selector.mts';
import type { Clock } from './clock.types.mts';
import type { ProofContext, RunResult, Runner, SpawnContext } from './head-review.types.mts';
import type { Rule } from './rules.types.mts';
import type { TargetRead } from './selector.types.mts';

const MAX_BYTES = 1048576;
// The runner settles this long after its timeout even if the child has not closed.
const SETTLE_MS = 100;
// The check ends this long before the proof cutoff, so its own text arrives first and its cleanup fits.
const CHECK_RESERVE_MS = 1100;
const NO_RUNNER = 'no process runner in this host';

// The real clock, built per call so a test that replaces Date.now or the timer functions is seen.
const realClock = (): Clock => ({ now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout });

const failure = (text: string): string => `${HEAD_REVIEW}: ${text}\n${RECOVERY_NO_PR}`;
const errText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const TIMED_OUT: RunResult = { code: null, stdout: '', stderr: '', timedOut: true, truncated: false };
const failed = (error: string): RunResult => ({
  code: null,
  stdout: '',
  stderr: '',
  timedOut: false,
  truncated: false,
  error,
});

// A spawn failure as the check reads it: any missing-program text becomes `spawn <argv[0]> ENOENT`.
const spawnError = (argv: readonly string[], text: string): string =>
  text.includes('ENOENT') ? `spawn ${argv[0]} ENOENT` : text;

// The supervisor's answer as a run result; an answer that carries an `error` did not start.
function toRunResult(argv: readonly string[], result: any): RunResult {
  if (result?.error !== undefined && result.error !== null) return failed(spawnError(argv, errText(result.error)));
  return {
    code: typeof result?.code === 'number' ? result.code : null,
    stdout: String(result?.stdout ?? ''),
    stderr: String(result?.stderr ?? ''),
    timedOut: result?.timedOut === true,
    truncated: result?.truncated === true,
  };
}

/**
 * A runner over the supervisor's spawn, bound to the checkout and the event's signal, with no prompt
 * for credentials and a 1 MiB output limit. It never rejects, and it settles on its own timer 100 ms
 * after the timeout even when the supervisor has not answered yet.
 */
export function spawnRunner(ctx: SpawnContext, clock: Clock = realClock()): Runner {
  return (argv, timeoutMs) => {
    let timer: unknown;
    const settle = new Promise<RunResult>((resolve) => {
      timer = clock.setTimer(() => resolve(TIMED_OUT), timeoutMs + SETTLE_MS);
    });
    const run = Promise.resolve()
      .then(() =>
        ctx.spawn(argv, {
          cwd: ctx.repoRoot,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' },
          timeoutMs,
          signal: ctx.signal,
          maxBytes: MAX_BYTES,
        }),
      )
      .then(
        (result) => toRunResult(argv, result),
        (error) => failed(spawnError(argv, errText(error))),
      );
    return Promise.race([run, settle]).finally(() => clock.clearTimer(timer));
  };
}

// The distinct targets of the gated segments of every rule that requires `head-review`, in command
// order; the key is the selector plus the `-R` value, and an unreadable segment by its text.
function targets(rules: Rule[], command: string): TargetRead[] {
  const seen = new Map<string, TargetRead>();
  for (const rule of rules.filter((r) => r.requires.includes(HEAD_REVIEW))) {
    const gates = rule.gates.map((pattern) => pattern.regex);
    for (const segment of headReviewSegments(rule, command)) {
      const read = readTarget(gates, segment.masked, segment.original);
      const key = 'error' in read ? `error\0${read.error}` : JSON.stringify([read.selector, read.ghRepo]);
      if (!seen.has(key)) seen.set(key, read);
    }
  }
  return [...seen.values()];
}

// One target's failure text, or null when it passes.
async function checkOne(
  read: TargetRead,
  runner: Runner | null,
  deadline: number,
  now: () => number,
): Promise<string | null> {
  if ('error' in read) return failure(read.error);
  if (runner === null) return failure(NO_RUNNER);
  const result = await checkHeadReview({
    selector: read.selector,
    ghRepo: read.ghRepo,
    runner,
    deadline,
    ciDraftPass: false,
    now,
  });
  return result.ok ? null : result.text;
}

// Every target checked in parallel; the distinct failures joined in command order, or null.
async function checkAll(
  rules: Rule[],
  command: string,
  ctx: ProofContext,
  runner: Runner | null,
  now: () => number,
): Promise<string | null> {
  const deadline = ctx.deadline - PROOF_RESERVE_MS - CHECK_RESERVE_MS;
  const texts = await Promise.all(targets(rules, command).map((read) => checkOne(read, runner, deadline, now)));
  const failures = [...new Set(texts.filter((text): text is string => text !== null))];
  return failures.length === 0 ? null : failures.join('\n\n');
}

/**
 * The `head-review` proof of a gated command: null when every PR its gated segments name is covered,
 * otherwise their failure texts in command order, blank-line separated. It owns the only race for
 * the name, at the proof cutoff; a check still running then is `head-review: proof timed out`.
 */
export async function resolveHeadReview(
  rules: Rule[],
  command: string,
  ctx: ProofContext,
  runner: Runner | null,
  clock: Clock = realClock(),
): Promise<string | null> {
  let timer: unknown;
  const cutoff = new Promise<string>((resolve) => {
    timer = clock.setTimer(
      () => resolve(failure('proof timed out')),
      Math.max(0, ctx.deadline - PROOF_RESERVE_MS - clock.now()),
    );
  });
  const checks = Promise.resolve()
    .then(() => checkAll(rules, command, ctx, runner, clock.now))
    .catch((error) => failure(`unexpected error: ${errText(error)}`));
  try {
    return await Promise.race([checks, cutoff]);
  } finally {
    clock.clearTimer(timer);
  }
}

/** The runner of the built-in proof: the factory's, else one over the supervisor's spawn, else none. */
export function proofRunner(runner: Runner | undefined, ctx: ProofContext, clock?: Clock): Runner | null {
  if (runner !== undefined) return runner;
  const spawn = ctx.spawn;
  if (spawn === undefined) return null;
  return spawnRunner({ repoRoot: ctx.repoRoot, signal: ctx.signal, spawn }, clock);
}
