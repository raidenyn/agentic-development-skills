// Generated from modules/execution/src/conductor/lib/ops.mts by scripts/build.mts. Do not edit.
import { patchRecord } from './run-record.mjs';

/** The only workflow the tick waits for: the task run it cancelled. */
const AWAITED_WORKFLOW = 'project-conductor-task';
/** One poll a minute, as `sleep` reads. */
const POLL = '1 minute';
const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];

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

/** Lists runs, or the failure as a value. */
export function* listRuns(name, op) {
  return yield { op: 'runs', name, ...op };
}

/** Cancels another run: true when the call reached it, or the failure as a value. */
export function* cancelRun(name, op) {
  return yield { op: 'cancel', name, ...op };
}

/** Wakes a run's wait: null on success (so the step has a JSON value), or the failure as a value. */
export function* signalRun(name, op) {
  return yield { op: 'signal', name, ...op };
}

function ended(run) {
  return ENDED.includes(run.status);
}

/** Polls the run list once a minute until `runId` has ended, or `minutes` have passed; a failed lookup reads as "not ended". */
export function* awaitEnd(name, op) {
  for (let minute = 0; minute <= op.minutes; minute++) {
    const runs = yield* listRuns(`${name}-runs-${minute}`, { workflow: AWAITED_WORKFLOW, statuses: [] });
    if (Array.isArray(runs) && runs.some((run) => run.id === op.runId && ended(run))) return true;
    if (minute < op.minutes) yield* sleep({ name: `${name}-sleep-${minute}`, duration: POLL });
  }
  return false;
}

/** An owned write: guard, check, intent and write in one step. */
export function* owned(op) {
  return yield op;
}

/** An agent turn or a switcher. */
export function* agent(op) {
  return yield { op: 'agent', ...op };
}

/** A question to the owner; null when it was withdrawn. */
export function* ask(op) {
  return yield { op: 'ask', ...op };
}

/** A wait on a channel: the signal's value, or null on a timeout. */
export function* wait(op) {
  return yield { op: 'wait', ...op };
}

/** A wait on a pull request's checks or merge: its standing, or null on a timeout. */
export function* prWait(op) {
  return yield { op: 'prWait', ...op };
}

/** A recorded pause. */
export function* sleep(op) {
  yield { op: 'sleep', ...op };
}

/** The run's title, subject and tags. */
export function* named(naming) {
  yield { op: 'name', ...naming };
}

/** The longest stop reason the record keeps: the detail limit the notices and stops use. */
const REASON_LIMIT = 500;

/** Ends the run stopped with `reason` and its code; the record holds both before the run stops. */
export function* stopRun(runId, reason, code) {
  yield* step('stop-record', async (io) =>
    patchRecord(io.store, runId, { stopCode: code, stopReason: reason.slice(0, REASON_LIMIT) }),
  );
  yield { op: 'stop', reason };
  return { outcome: 'stopped', reason };
}

/** Ends the run skipped with `reason`. */
export function* skip(reason) {
  yield { op: 'skip', reason };
  return { outcome: 'skipped', reason };
}
