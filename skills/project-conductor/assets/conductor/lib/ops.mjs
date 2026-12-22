// Generated from modules/execution/src/conductor/lib/ops.mts by scripts/build.mts. Do not edit.
/** A named, recorded step; its value is JSON by convention, and it sees this run's store and run list. */
export function* step(name, run) {
  return yield { op: 'step', name, run };
}

/** Whether a value is the store's or a step's failure variant. */
export function isFailure(value) {
  return typeof value === 'object' && value !== null && typeof value.failed === 'string';
}

/**
 * A named, recorded step whose throw becomes the failure value: the tick's steps run inside a board's lock, where a
 * failed step would pause the run and let the next tick in, so every one of them answers with a value instead.
 */
export function* attempt(name, run) {
  return yield {
    op: 'step',
    name,
    run: async (io) => {
      try {
        return await run(io);
      } catch (error) {
        return { failed: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}

/** Holds the board's lock while `body` runs, then gives it back. */
export function* within(pool, body) {
  return yield { op: 'within', pool, body };
}

/** Starts a run and returns its id, or the failure as a value. */
export function* startRun(name, op) {
  return yield { op: 'start', name, ...op };
}

/** A helper's agent turn. */
export function* agent(op) {
  return yield { op: 'agent', ...op };
}

/** A recorded pause. */
export function* sleep(op) {
  yield { op: 'sleep', ...op };
}

/** The run's title, subject and tags. */
export function* named(naming) {
  yield { op: 'name', ...naming };
}

/** Ends the run stopped with `reason`. */
export function* stop(reason) {
  yield { op: 'stop', reason };
  return { outcome: 'stopped', reason };
}

/** Ends the run skipped with `reason`. */
export function* skip(reason) {
  yield { op: 'skip', reason };
  return { outcome: 'skipped', reason };
}
