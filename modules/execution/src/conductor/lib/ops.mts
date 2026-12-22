import type { AgentOutcome, Io, Op, OpOf, RunEnd, RunInfo, StoreFailure } from './conductor.types.mts';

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

/** A helper's agent turn. */
export function* agent(op: OpOf<'agent'>): Generator<Op, AgentOutcome<unknown>, unknown> {
  return (yield { op: 'agent', ...op }) as AgentOutcome<unknown>;
}

/** A recorded pause. */
export function* sleep(op: OpOf<'sleep'>): Generator<Op, void, unknown> {
  yield { op: 'sleep', ...op };
}

/** The run's title, subject and tags. */
export function* named(naming: OpOf<'name'>): Generator<Op, void, unknown> {
  yield { op: 'name', ...naming };
}

/** Ends the run stopped with `reason`. */
export function* stop(reason: string): Generator<Op, RunEnd, unknown> {
  yield { op: 'stop', reason };
  return { outcome: 'stopped', reason };
}

/** Ends the run skipped with `reason`. */
export function* skip(reason: string): Generator<Op, RunEnd, unknown> {
  yield { op: 'skip', reason };
  return { outcome: 'skipped', reason };
}
