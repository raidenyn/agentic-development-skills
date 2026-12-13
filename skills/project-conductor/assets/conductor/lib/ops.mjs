// Generated from src/conductor/lib/ops.mts by scripts/build.mts. Do not edit.
/** A named, recorded step; its value is JSON by convention. */
export function* step(name, run) {
  return yield { op: 'step', name, run };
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

/** Ends the run stopped with `reason`. */
export function* stopRun(reason) {
  yield { op: 'stop', reason };
  return { outcome: 'stopped', reason };
}
