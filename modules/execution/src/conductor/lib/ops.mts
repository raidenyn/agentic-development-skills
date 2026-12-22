import type { AgentOutcome, Io, Op, OpOf, RunEnd, StoreFailure } from './conductor.types.mts';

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
