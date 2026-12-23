// One tiered level under the gate lock: capture the inputs, run what is pending, capture again and
// publish only what the same content proved. The CLI and the hooks share it, and both proofs read
// what it published.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readHarnessConfig } from '../../../../hook-runtime/api/lib/config.mts';
import { begin, evidence, finish, InputError } from './baselines.mts';
import { CONTENDED, PROOF_WAIT_MS, waitLock } from './gate.mts';
import { closeBaseline, contentOf, judge, loadGuard, recordFailure, scopeOf } from './guard.mts';
import { isTiered, parseLevels, select } from './levels.mts';
import { RUN_DIR, schedule } from './schedule.mts';
import { boundedSpawn, capture, isClean, sameInputs } from './snapshots.mts';
import { gitRunner } from './tree.mts';
import type { Gap } from './baselines.mts';
import type { Content, Flagged, Guard } from './guard.types.mts';
import type {
  Attempt,
  IncompleteCause,
  Inputs,
  Level,
  Outcome,
  Policy,
  TierContext,
  TierResult,
} from './tier.types.mts';

const TOOL = 'verify-gate';
export const RUN_CLI = 'node .agents/harness/verify-gate/cli.mjs run';
export const DIRTY = `PR proof requires a clean checkout. Commit and rerun ${RUN_CLI} task-end.`;
export const TIER_PROOFS: Readonly<Record<Level, string>> = Object.freeze({
  'turn-end': 'verify-pass',
  'task-end': 'verify-task-end-pass',
});
export const NEEDS_TIERS = `${TIER_PROOFS['task-end']}: tiered mode required`;
const PROOF_MARGIN_MS = 500;

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Ends a run that must certify nothing. */
class Incomplete extends Error {
  declare why: IncompleteCause;

  constructor(why: IncompleteCause, message = '') {
    super(message);
    this.why = why;
  }
}

// ---- outcomes as text ---------------------------------------------------------------------------

export function failureDetail({ failure, tail }: Outcome): string {
  switch (failure?.exitKind) {
    case 'spawn-error':
      return tail;
    case 'signal':
      return `killed by ${failure.signal}`;
    case 'exit':
      return `exit code ${failure.code}`;
    default:
      return String(failure?.exitKind);
  }
}

const took = ({ startedAt, endedAt }: Outcome): string => `${Math.round(endedAt! - startedAt!)} ms`;

function outcomeLine(o: Outcome): string {
  switch (o.state) {
    case 'cached':
      return `${o.id}: no change since its last pass`;
    case 'blocked':
      return `${o.id}: not run (${o.reason})`;
    case 'passed':
      return `${o.id}: passed in ${took(o)}`;
    default:
      return `${o.id}: failed (${failureDetail(o)}) in ${took(o)}`;
  }
}

/** One line per command, in declaration order. */
export const outcomeLines = (outcomes: readonly Outcome[]): string[] => outcomes.map(outcomeLine);

/** The output of every failed command, in declaration order. */
export const failureTails = (outcomes: readonly Outcome[]): string[] =>
  outcomes
    .filter((o) => o.state === 'failed' && o.tail && o.failure?.exitKind !== 'spawn-error')
    .map((o) => `${o.id} output:\n${o.tail}`);

function diagnose(why: IncompleteCause, level: Level, policy: Policy, message: string): string {
  switch (why) {
    case 'aborted':
      return 'Verification was cancelled; nothing was recorded.';
    case 'contended':
      return CONTENDED;
    case 'unstable':
      return 'The content, HEAD, branch, base or config changed during verification; nothing was recorded. Run it again.';
    case 'deadline':
      return level === 'turn-end'
        ? `Verification timed out. Run ${RUN_CLI} task-end to retry with the longer budget.`
        : `Verification timed out after ${policy.gates[level].timeoutSeconds} s. Raise verify-gate.gates.task-end.timeoutSeconds or move the slowest check to CI.`;
    default:
      return `Verification could not start from this checkout: ${message}`;
  }
}

// ---- one run ------------------------------------------------------------------------------------

const readSection = (ctx: TierContext): unknown =>
  ctx.readSection ? ctx.readSection() : readHarnessConfig(ctx.repoRoot)[TOOL];

// The policy the repository has now; one that no longer parses is a changed input.
function currentPolicy(ctx: TierContext): Policy {
  try {
    const section = readSection(ctx);
    if (isTiered(section)) return parseLevels(section);
  } catch {}
  throw new Incomplete('unstable');
}

function assertInTime(ctx: TierContext): void {
  if (ctx.signal.aborted) throw new Incomplete('aborted');
  if (ctx.clock.now() >= ctx.deadline) throw new Incomplete('deadline');
}

const inputsOf = (policy: Policy, ctx: TierContext): Promise<Inputs> =>
  capture(ctx.repoRoot, ctx.stateDir, policy, ctx.spawn, ctx.signal, ctx.clock, ctx.deadline);

const cleanCheckout = (inputs: Inputs, ctx: TierContext): Promise<boolean> =>
  isClean(ctx.repoRoot, ctx.stateDir, inputs, boundedSpawn(ctx.spawn, ctx.signal, ctx.clock, ctx.deadline));

// A crashed run's private folders; its lock is free, so nothing reads them.
function sweep(stateDir: string): void {
  for (const name of readdirSync(stateDir))
    if (name.startsWith(RUN_DIR)) rmSync(join(stateDir, name), { recursive: true, force: true });
}

function elapsedMs(outcomes: readonly Outcome[]): number | undefined {
  const ran = outcomes.filter((o) => o.startedAt !== undefined);
  if (!ran.length) return undefined;
  return Math.round(Math.max(...ran.map((o) => o.endedAt!)) - Math.min(...ran.map((o) => o.startedAt!)));
}

function statusOf(outcomes: readonly Outcome[]): 'passed' | 'skipped' | 'failed' {
  if (outcomes.some((o) => o.state === 'failed')) return 'failed';
  return outcomes.some((o) => o.state === 'passed') ? 'passed' : 'skipped';
}

// ---- the guard ----------------------------------------------------------------------------------

// The guard and what this run is judged by, once its inputs are read.
type Watch = { guard: Guard; start: Content };

async function watchRun(policy: Policy, inputs: Inputs, ctx: TierContext): Promise<Watch> {
  const spawn = boundedSpawn(ctx.spawn, ctx.signal, ctx.clock, ctx.deadline);
  const git = gitRunner({ repoRoot: ctx.repoRoot, stateDir: ctx.stateDir, spawn, signal: ctx.signal });
  const { branch, head, base } = inputs;
  const where = async () => ({ branch, head, base, ref: policy.base });
  const guard = await loadGuard({ repoRoot: ctx.repoRoot, dir: ctx.stateDir, git, where });
  return { guard, start: contentOf(ctx.repoRoot, scopeOf(policy), inputs.blobs) };
}

// Publishes what the run proved, unless what it is judged by changed after a failure.
async function publish(
  level: Level,
  ctx: TierContext,
  attempt: Attempt,
  outcomes: Outcome[],
  { guard, start }: Watch,
  now: Inputs,
  clean: boolean,
): Promise<Flagged | null> {
  const flagged = await judge(guard, contentOf(ctx.repoRoot, start.scope, now.blobs));
  assertInTime(ctx);
  if (flagged) return flagged;
  if (statusOf(outcomes) !== 'failed') closeBaseline(guard, level);
  const passed = outcomes.filter((o) => o.state === 'passed').map((o) => o.id);
  finish(attempt, passed, level, clean);
  return null;
}

// Records a failure and tells the caller how the run ended.
async function ending(
  level: Level,
  ctx: TierContext,
  outcomes: Outcome[],
  { guard, start }: Watch,
  flagged: Flagged | null,
): Promise<TierResult['status']> {
  const status = statusOf(outcomes);
  if (status === 'failed') {
    await recordFailure(guard, start, level);
    await ctx.onStableFailure?.(outcomes);
    return status;
  }
  if (!flagged) return status;
  await ctx.onFlagged?.(flagged);
  return 'flagged';
}

// Fills `outcomes` as soon as the commands are over, so an incomplete run still tells what started.
async function complete(
  policy: Policy,
  level: Level,
  ctx: TierContext,
  outcomes: Outcome[],
  watched: { run?: Watch },
): Promise<TierResult> {
  sweep(ctx.stateDir);
  const inputs = await inputsOf(policy, ctx);
  const watch = await watchRun(policy, inputs, ctx);
  watched.run = watch;
  const attempt = begin(ctx.stateDir, inputs, select(policy, 'task-end'), select(policy, level));
  outcomes.push(...(await schedule(select(policy, level), attempt, ctx)));
  if (outcomes.some((o) => o.exitKind === 'aborted')) throw new Incomplete('aborted');
  if (outcomes.some((o) => o.exitKind === 'timeout')) throw new Incomplete(ctx.signal.aborted ? 'aborted' : 'deadline');
  assertInTime(ctx);
  const now = attempt.pending.size ? await inputsOf(currentPolicy(ctx), ctx) : inputs;
  if (!sameInputs(inputs, now)) throw new Incomplete('unstable');
  const clean = level === 'task-end' && (await cleanCheckout(inputs, ctx));
  assertInTime(ctx);
  const flagged = await publish(level, ctx, attempt, outcomes, watch, now, clean);
  const status = await ending(level, ctx, outcomes, watch, flagged);
  const dirty = level === 'task-end' && !clean && (status === 'passed' || status === 'skipped');
  return { level, status, outcomes, diagnostic: '', dirty, ...(flagged ? { flagged } : {}) };
}

// Cancellation and the deadline explain whatever else went wrong after them.
function causeOf(err: unknown, ctx: TierContext): Incomplete {
  if (ctx.signal.aborted) return new Incomplete('aborted');
  if (ctx.clock.now() >= ctx.deadline) return new Incomplete('deadline');
  if (err instanceof Incomplete) return err;
  if (err instanceof InputError) return new Incomplete(err.input, err.message);
  return new Incomplete('state', errText(err));
}

function chargeKey(why: IncompleteCause, level: Level): string | null {
  if (why === 'deadline') return `deadline:${level}`;
  return why === 'base' || why === 'path' || why === 'state' ? `input:${why}` : null;
}

/** Runs `level` once; the budget covers the wait for the lock too. */
export async function runTier(policy: Policy, level: Level, context: TierContext): Promise<TierResult> {
  const budget = context.clock.now() + policy.gates[level].timeoutSeconds * 1000;
  const ctx = { ...context, deadline: Math.min(context.deadline, budget) };
  const { lock, signal, clock, stateDir } = ctx;
  const outcomes: Outcome[] = [];
  const incomplete = ({ why, message }: Incomplete): TierResult => ({
    level,
    status: 'incomplete',
    outcomes,
    cause: why,
    diagnostic: diagnose(why, level, policy, message),
  });
  mkdirSync(stateDir, { recursive: true });
  const held = await waitLock(lock, stateDir, ctx.deadline, { signal, clock });
  if (!held) return incomplete(new Incomplete(signal.aborted ? 'aborted' : 'contended'));
  const watched: { run?: Watch } = {};
  try {
    const result = await complete(policy, level, ctx, outcomes, watched);
    return { ...result, elapsedMs: elapsedMs(outcomes) };
  } catch (err) {
    const cause = causeOf(err, ctx);
    if (cause.why === 'deadline' && watched.run) await recordFailure(watched.run.guard, watched.run.start, level);
    const key = chargeKey(cause.why, level);
    if (key) await ctx.onIncomplete?.(key);
    return { ...incomplete(cause), elapsedMs: elapsedMs(outcomes) };
  } finally {
    await held.release();
  }
}

// ---- the proofs ---------------------------------------------------------------------------------

const GAPS: Readonly<Record<Level, Record<Gap, string>>> = {
  'turn-end': { none: 'no fast pass', head: 'HEAD changed', inputs: 'verification inputs changed' },
  'task-end': { none: 'no task-end pass', head: 'HEAD changed', inputs: 'verification inputs changed' },
};

async function gapOf(policy: Policy, level: Level, ctx: TierContext): Promise<string | null> {
  const inputs = await inputsOf(policy, ctx);
  if (level === 'task-end' && !(await cleanCheckout(inputs, ctx))) return 'dirty checkout';
  const gap = evidence(ctx.stateDir, inputs, select(policy, level), level);
  return gap && GAPS[level][gap];
}

/** null when `level` is proved for the current checkout, else the first reason; starts no command. */
export async function tierProof(section: unknown, level: Level, ctx: TierContext): Promise<string | null> {
  const say = (reason: string): string => `${TIER_PROOFS[level]}: ${reason}`;
  const until = Math.min(ctx.clock.now() + PROOF_WAIT_MS, ctx.deadline - PROOF_MARGIN_MS);
  const held = await waitLock(ctx.lock, ctx.stateDir, until, { signal: ctx.signal, clock: ctx.clock });
  if (!held) return say('verification is running');
  try {
    const gap = await gapOf(parseLevels(section), level, ctx);
    return gap && say(gap);
  } catch (err) {
    return say(`inputs unavailable: ${errText(err)}`);
  } finally {
    await held.release();
  }
}
