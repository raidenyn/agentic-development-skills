// One tiered level under the gate lock: capture the inputs, run what is pending, capture again and
// publish only what the same content proved. The CLI and the hooks share it, and both proofs read
// what it published.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readHarnessConfig } from '../../../../hook-runtime/api/lib/config.mts';
import { begin, evidence, finish, InputError } from './baselines.mts';
import { CONTENDED, PROOF_WAIT_MS, waitLock } from './gate.mts';
import { isTiered, parseLevels, select } from './levels.mts';
import { RUN_DIR, schedule } from './schedule.mts';
import { boundedSpawn, capture, isClean, sameInputs } from './snapshots.mts';
import type { Gap } from './baselines.mts';
import type { IncompleteCause, Inputs, Level, Outcome, Policy, TierContext, TierResult } from './tier.types.mts';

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

// Fills `outcomes` as soon as the commands are over, so an incomplete run still tells what started.
async function complete(policy: Policy, level: Level, ctx: TierContext, outcomes: Outcome[]): Promise<TierResult> {
  sweep(ctx.stateDir);
  const inputs = await inputsOf(policy, ctx);
  const attempt = begin(ctx.stateDir, inputs, select(policy, 'task-end'), select(policy, level));
  outcomes.push(...(await schedule(select(policy, level), attempt, ctx)));
  if (outcomes.some((o) => o.exitKind === 'aborted')) throw new Incomplete('aborted');
  if (outcomes.some((o) => o.exitKind === 'timeout')) throw new Incomplete(ctx.signal.aborted ? 'aborted' : 'deadline');
  assertInTime(ctx);
  if (attempt.pending.size && !sameInputs(inputs, await inputsOf(currentPolicy(ctx), ctx)))
    throw new Incomplete('unstable');
  const clean = level === 'task-end' && (await cleanCheckout(inputs, ctx));
  assertInTime(ctx);
  finish(
    attempt,
    outcomes.filter((o) => o.state === 'passed').map((o) => o.id),
    level,
    clean,
  );
  const status = statusOf(outcomes);
  if (status === 'failed') await ctx.onStableFailure?.(outcomes);
  return { level, status, outcomes, diagnostic: '', dirty: level === 'task-end' && status !== 'failed' && !clean };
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
  try {
    const result = await complete(policy, level, ctx, outcomes);
    return { ...result, elapsedMs: elapsedMs(outcomes) };
  } catch (err) {
    const cause = causeOf(err, ctx);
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
