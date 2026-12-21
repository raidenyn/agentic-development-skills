import type {
  AgentOutcome,
  AskAnswer,
  Io,
  Op,
  OpOf,
  OwnedResult,
  RunEnd,
  RunInfo,
  Standing,
  StopCode,
  StoreFailure,
} from './conductor.types.mts';
import { patchRecord } from './run-record.mts';

/** The only workflow the tick waits for: the task run it cancelled. */
const AWAITED_WORKFLOW = 'project-conductor-task';
/** One poll a minute, as `sleep` reads. */
const POLL = '1 minute';
const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];

/** A named, recorded step; its value is JSON by convention, and it sees this run's store and run list. */
export function* step<T>(name: string, run: (io: Io) => Promise<T>): Generator<Op, T, unknown> {
  return (yield { op: 'step', name, run }) as T;
}

/** Whether a value is the store's or a step's failure variant. */
export function isFailure(value: unknown): value is StoreFailure {
  return typeof value === 'object' && value !== null && typeof (value as { failed?: unknown }).failed === 'string';
}

/**
 * A named, recorded step whose throw becomes the failure value: the tick's steps run inside a board's lock, where a
 * failed step would pause the run and let the next tick in, so every one of them answers with a value instead.
 */
export function* attempt<T>(name: string, run: (io: Io) => Promise<T>): Generator<Op, T | StoreFailure, unknown> {
  return (yield {
    op: 'step',
    name,
    run: async (io: Io): Promise<T | StoreFailure> => {
      try {
        return await run(io);
      } catch (error) {
        return { failed: error instanceof Error ? error.message : String(error) };
      }
    },
  }) as T | StoreFailure;
}

/** Holds the board's lock while `body` runs, then gives it back. */
export function* within<T>(pool: string, body: () => Generator<Op, T, unknown>): Generator<Op, T, unknown> {
  return (yield { op: 'within', pool, body }) as T;
}

/** Starts a run and returns its id, or the failure as a value. */
export function* startRun(
  name: string,
  op: { workflow: string; payload: unknown; key: string; subject: string },
): Generator<Op, { runId: string } | { failed: string }, unknown> {
  return (yield { op: 'start', name, ...op }) as { runId: string } | { failed: string };
}

/** Lists runs, or the failure as a value. */
export function* listRuns(
  name: string,
  op: { workflow: string; tag?: string; keyPrefix?: string; statuses: string[] },
): Generator<Op, RunInfo[] | { failed: string }, unknown> {
  return (yield { op: 'runs', name, ...op }) as RunInfo[] | { failed: string };
}

/** Cancels another run: true when the call reached it, or the failure as a value. */
export function* cancelRun(
  name: string,
  op: { runId: string; reason: string },
): Generator<Op, boolean | { failed: string }, unknown> {
  return (yield { op: 'cancel', name, ...op }) as boolean | { failed: string };
}

/** Wakes a run's wait: null on success (so the step has a JSON value), or the failure as a value. */
export function* signalRun(
  name: string,
  op: { workflow: string; channel: string; value: unknown },
): Generator<Op, { failed: string } | null, unknown> {
  return (yield { op: 'signal', name, ...op }) as { failed: string } | null;
}

function ended(run: RunInfo): boolean {
  return ENDED.includes(run.status);
}

/** Polls the run list once a minute until `runId` has ended, or `minutes` have passed; a failed lookup reads as "not ended". */
export function* awaitEnd(name: string, op: { runId: string; minutes: number }): Generator<Op, boolean, unknown> {
  for (let minute = 0; minute <= op.minutes; minute++) {
    const runs = yield* listRuns(`${name}-runs-${minute}`, { workflow: AWAITED_WORKFLOW, statuses: [] });
    if (Array.isArray(runs) && runs.some((run) => run.id === op.runId && ended(run))) return true;
    if (minute < op.minutes) yield* sleep({ name: `${name}-sleep-${minute}`, duration: POLL });
  }
  return false;
}

/** An owned write: guard, check, intent and write in one step. */
export function* owned(op: Extract<Op, { op: 'owned' }>): Generator<Op, OwnedResult, unknown> {
  return (yield op) as OwnedResult;
}

/** An agent turn or a switcher. */
export function* agent(op: OpOf<'agent'>): Generator<Op, AgentOutcome<unknown>, unknown> {
  return (yield { op: 'agent', ...op }) as AgentOutcome<unknown>;
}

/** A question to the owner; null when it was withdrawn. */
export function* ask(op: OpOf<'ask'>): Generator<Op, AskAnswer | null, unknown> {
  return (yield { op: 'ask', ...op }) as AskAnswer | null;
}

/** A wait on a channel: the signal's value, or null on a timeout. */
export function* wait(op: OpOf<'wait'>): Generator<Op, unknown, unknown> {
  return yield { op: 'wait', ...op };
}

/** A wait on a pull request's checks or merge: its standing, or null on a timeout. */
export function* prWait(op: OpOf<'prWait'>): Generator<Op, Standing | null, unknown> {
  return (yield { op: 'prWait', ...op }) as Standing | null;
}

/** A recorded pause. */
export function* sleep(op: OpOf<'sleep'>): Generator<Op, void, unknown> {
  yield { op: 'sleep', ...op };
}

/** The run's title, subject and tags. */
export function* named(naming: OpOf<'name'>): Generator<Op, void, unknown> {
  yield { op: 'name', ...naming };
}

/** The longest stop reason the record keeps: the detail limit the notices and stops use. */
const REASON_LIMIT = 500;

/** Ends the run stopped with `reason` and its code; the record holds both before the run stops. */
export function* stopRun(runId: string, reason: string, code: StopCode): Generator<Op, RunEnd, unknown> {
  yield* step('stop-record', async (io) =>
    patchRecord(io.store, runId, { stopCode: code, stopReason: reason.slice(0, REASON_LIMIT) }),
  );
  yield { op: 'stop', reason };
  return { outcome: 'stopped', reason };
}

/** Ends the run skipped with `reason`. */
export function* skip(reason: string): Generator<Op, RunEnd, unknown> {
  yield { op: 'skip', reason };
  return { outcome: 'skipped', reason };
}
