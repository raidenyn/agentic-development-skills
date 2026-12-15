import {
  applyReleaseWrite,
  readBackRelease,
  readLedger,
  readRelease,
  releaseDecision,
  releaseGuard,
  releaseMade,
  releaseWrites,
  resumeState,
  writeDone,
} from './ledger.mts';
import { attempt, isFailure } from './ops.mts';
import { patchRecordRequired } from './run-record.mts';
import { boardKey } from './run-key.mts';
import type {
  ClaimFacts,
  Intent,
  Ledger,
  LeftoverOutcome,
  Op,
  ReleaseEntry,
  ReleaseProgress,
  ReleaseRead,
  ReleaseWrite,
  RunRecord,
  TickCtx,
  Transition,
} from './conductor.types.mts';

/** The five claim transitions a release write may undo. */
const CLAIM: Transition[] = ['assign', 'status', 'attempt', 'phase', 'branch'];

/**
 * The ledger the release reads from the run record in place of the run's own: the record's facts, the claim intents
 * its `acquired` fields name, and the progress the record kept. The release decision, its guards and its resuming
 * rules are the ledger's own, unchanged.
 */
export function recordLedger(record: RunRecord, progress: ReleaseProgress | undefined): Ledger {
  const held = record.acquired.filter((t): t is Transition => CLAIM.includes(t as Transition));
  const intents: Intent[] = ['facts', ...held];
  return {
    facts: record.facts ?? null,
    intents,
    established: [],
    release: {
      baseline: progress?.baseline ?? null,
      entries: progress?.entries ?? [],
      stamp: progress?.stamp ?? null,
    },
  };
}

/** The step name of one leftover step: the item and the write. */
function stepName(ctx: TickCtx, facts: ClaimFacts, what: string): string {
  return `leftover ${facts.repo}#${facts.issue} ${boardKey(ctx.board.ref.url)} ${what}`;
}

/** The record's progress with `entry` replacing any entry of the same write. */
function withEntry(progress: ReleaseProgress, entry: ReleaseEntry): ReleaseProgress {
  return { ...progress, entries: [...progress.entries.filter((e) => e.write !== entry.write), entry] };
}

/**
 * Saves the progress in the run record: true only when the store durably took it. The required write throws on a
 * missing, malformed or refused record, so no destructive write can follow a baseline that was never stored.
 */
function* save(
  ctx: TickCtx,
  runId: string,
  facts: ClaimFacts,
  progress: ReleaseProgress,
  suffix = '',
): Generator<Op, boolean, unknown> {
  const saved = yield* attempt(
    stepName(ctx, facts, `save ${progress.entries.map((e) => `${e.write}:${e.state}`).join('-') || 'plan'}${suffix}`),
    async (io) => {
      await patchRecordRequired(io.store, runId, { release: progress });
      return true;
    },
  );
  return !isFailure(saved);
}

/** What one write of the release came to: the progress to go on from, the claim kept, or the tick to resume later. */
type WriteOutcome = { progress: ReleaseProgress } | 'kept' | 'pending';

/** The started write's own state: done, to keep the claim, or to be written again at its before-state. */
type Resumed = { kind: 'done'; stamp: string | null } | { kind: 'retry'; read: ReleaseRead } | { kind: 'keep' };

/** One fresh read of the release's conditions, or the failure as `pending`. */
function* freshRead(ctx: TickCtx, facts: ClaimFacts, what: string): Generator<Op, ReleaseRead | 'pending', unknown> {
  const read = yield* attempt(stepName(ctx, facts, `${what} read`), () => readRelease(ctx.deps, facts));
  return isFailure(read) ? 'pending' : read;
}

/** The started entry resolved on a fresh read: its field at the target it made, at the before-state, or neither. */
function* resolveStarted(
  ctx: TickCtx,
  facts: ClaimFacts,
  record: RunRecord,
  progress: ReleaseProgress,
  entry: ReleaseEntry,
): Generator<Op, Resumed | 'pending', unknown> {
  const read = yield* freshRead(ctx, facts, `${entry.write} resume`);
  if (read === 'pending') return 'pending';
  const state = resumeState(entry, recordLedger(record, progress), read);
  if (state === 'keep') return { kind: 'keep' };
  if (state === 'retry') return { kind: 'retry', read };
  return { kind: 'done', stamp: read.item?.status?.updatedAt ?? null };
}

/** A started write the record kept: marked done with the renewed stamp, or kept when the field is someone else's. */
function* doneEntry(
  ctx: TickCtx,
  runId: string,
  facts: ClaimFacts,
  progress: ReleaseProgress,
  entry: ReleaseEntry,
  stamp: string | null,
): Generator<Op, WriteOutcome, unknown> {
  const next = withEntry(progress, { ...entry, state: 'done' });
  if (entry.write === 'r4b' && stamp !== null) next.stamp = stamp;
  return (yield* save(ctx, runId, facts, next)) ? { progress: next } : 'pending';
}

/**
 * The mutation of one write, in the same step as its own fresh read and guard: an owner edit or a rename between the
 * started entry and the call refuses the write, which the caller reports as the claim kept.
 */
async function guardedWrite(
  ctx: TickCtx,
  record: RunRecord,
  facts: ClaimFacts,
  progress: ReleaseProgress,
  write: ReleaseWrite,
  entry: ReleaseEntry,
): Promise<{ state: 'written' | 'refused' }> {
  const read = await readRelease(ctx.deps, facts);
  const ledger = recordLedger(record, progress);
  if (releaseMade(write, ledger, read, entry.at) || releaseGuard(write, ledger, read) !== null) {
    return { state: 'refused' };
  }
  await applyReleaseWrite(ctx.deps.gh, facts, write);
  return { state: 'written' };
}

/** One write made now: the guard on a fresh read, the started entry, the guarded write and its read back. */
function* freshWrite(
  ctx: TickCtx,
  runId: string,
  record: RunRecord,
  facts: ClaimFacts,
  progress: ReleaseProgress,
  write: ReleaseWrite,
  read: ReleaseRead | null,
): Generator<Op, WriteOutcome, unknown> {
  const entry: ReleaseEntry = { write, state: 'started', at: ctx.deps.now().toISOString() };
  const started = withEntry(progress, entry);
  const current = read ?? (yield* freshRead(ctx, facts, write));
  if (current === 'pending') return 'pending';
  if (releaseMade(write, recordLedger(record, started), current, entry.at)) {
    return yield* doneEntry(ctx, runId, facts, started, entry, current.item?.status?.updatedAt ?? null);
  }
  if (releaseGuard(write, recordLedger(record, started), current) !== null) return 'kept';
  if ((yield* save(ctx, runId, facts, started)) === false) return 'pending';
  const wrote = yield* attempt(stepName(ctx, facts, `${write} write`), () =>
    guardedWrite(ctx, record, facts, started, write, entry),
  );
  if (isFailure(wrote)) return 'pending';
  if (wrote.state === 'refused') return 'kept';
  const snap = yield* attempt(stepName(ctx, facts, `${write} back`), () => readBackRelease(ctx.deps, facts, entry));
  if (isFailure(snap)) return 'pending';
  const next = withEntry(started, { ...entry, state: 'done' });
  if (write === 'r4b') next.stamp = snap.statusStamp;
  return (yield* save(ctx, runId, facts, next)) ? { progress: next } : 'pending';
}

/** One release write: a started one resumed from its own field, else made now. */
function* oneWrite(
  ctx: TickCtx,
  runId: string,
  record: RunRecord,
  facts: ClaimFacts,
  progress: ReleaseProgress,
  write: ReleaseWrite,
): Generator<Op, WriteOutcome, unknown> {
  const started = progress.entries.find((e) => e.write === write && e.state === 'started');
  if (started === undefined) return yield* freshWrite(ctx, runId, record, facts, progress, write, null);
  const resumed = yield* resolveStarted(ctx, facts, record, progress, started);
  if (resumed === 'pending') return 'pending';
  if (resumed.kind === 'keep') return 'kept';
  if (resumed.kind === 'done') return yield* doneEntry(ctx, runId, facts, progress, started, resumed.stamp);
  return yield* freshWrite(ctx, runId, record, facts, progress, write, resumed.read);
}

/** The writes the release makes, from its progress or, for a begun release without them, from its baseline. */
function writesOf(progress: ReleaseProgress): ReleaseWrite[] {
  return progress.writes.length > 0 ? progress.writes : releaseWrites(progress.baseline.acquired);
}

/** The release's plan on this tick: a begun release resumed as it stands, or the decision made on a fresh read. */
function* planOf(
  ctx: TickCtx,
  runId: string,
  record: RunRecord,
  facts: ClaimFacts,
): Generator<Op, { progress: ReleaseProgress } | LeftoverOutcome, unknown> {
  if (record.release !== undefined) return { progress: record.release };
  const read = yield* freshRead(ctx, facts, 'decide');
  if (read === 'pending') return 'pending';
  const decision = releaseDecision(recordLedger(record, undefined), read);
  if (decision.kind !== 'release') return 'kept';
  const progress: ReleaseProgress = { baseline: decision.baseline, writes: decision.writes, entries: [], stamp: null };
  return (yield* save(ctx, runId, facts, progress)) ? { progress } : 'pending';
}

/**
 * The record's release marked finished with `done`; a failed write is `pending`. A release that never stored a
 * baseline still gets a finished progress, so its record is never judged for it again.
 */
function* finish(
  ctx: TickCtx,
  runId: string,
  facts: ClaimFacts,
  progress: ReleaseProgress | null,
  done: 'released' | 'kept',
): Generator<Op, LeftoverOutcome, unknown> {
  const base = progress ?? { baseline: { snapshot: facts.before, acquired: [] }, writes: [], entries: [], stamp: null };
  const finished: ReleaseProgress = { ...base, done };
  return (yield* save(ctx, runId, facts, finished, ` finished ${done}`)) ? done : 'pending';
}

/** The release's writes in order, with the latest progress: the claim kept or the tick to resume later ends it early. */
function* runWrites(
  ctx: TickCtx,
  runId: string,
  record: RunRecord,
  facts: ClaimFacts,
  start: ReleaseProgress,
): Generator<Op, { progress: ReleaseProgress; state: 'ok' | 'kept' | 'pending' }, unknown> {
  let progress = start;
  for (const write of writesOf(progress)) {
    if (writeDone(recordLedger(record, progress), write)) continue;
    const outcome = yield* oneWrite(ctx, runId, record, facts, progress, write);
    if (typeof outcome === 'string') return { progress, state: outcome };
    progress = outcome.progress;
  }
  return { progress, state: 'ok' };
}

/**
 * The leftover release of an ended run of the item's current claim, from the run record's facts, acquired fields and
 * progress: the same decision, order, guarded writes and renewal of Status as "Release on cancel". It starts nothing
 * when the run's ledger still holds a release snapshot, resumes a begun release whatever the eligibility says now, and
 * keeps its progress in the record so a later tick goes on. A field someone else changed, or work that is not empty,
 * keeps the claim with no write.
 */
export function* leftoverRelease(
  ctx: TickCtx,
  runId: string,
  record: RunRecord,
): Generator<Op, LeftoverOutcome, unknown> {
  if (record.release?.done !== undefined) return record.release.done;
  const facts = record.facts;
  if (facts === undefined) return 'kept';
  const ledger = yield* attempt(stepName(ctx, facts, 'ledger'), (io) => readLedger(io.store, runId));
  if (isFailure(ledger)) return 'pending';
  // The cleanup started a release of its own and kept its ledger: the tick starts none.
  if (ledger !== null && ledger.release.baseline !== null) return 'kept';
  const planned = yield* planOf(ctx, runId, record, facts);
  if (typeof planned === 'string') {
    return planned === 'kept' ? yield* finish(ctx, runId, facts, record.release ?? null, 'kept') : planned;
  }
  const outcome = yield* runWrites(ctx, runId, record, facts, planned.progress);
  // The latest progress is the one the record keeps, so a kept or resumed claim never loses the writes already made.
  if (outcome.state === 'pending') return 'pending';
  if (outcome.state === 'kept') return yield* finish(ctx, runId, facts, outcome.progress, 'kept');
  return yield* finish(ctx, runId, facts, outcome.progress, 'released');
}
