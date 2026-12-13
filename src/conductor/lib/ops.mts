import type { AgentOutcome, AskAnswer, Op, OwnedResult, RunEnd, Standing } from './conductor.types.mts';

type OpOf<K extends Op['op']> = Omit<Extract<Op, { op: K }>, 'op'>;

/** A named, recorded step; its value is JSON by convention. */
export function* step<T>(name: string, run: () => Promise<T>): Generator<Op, T, unknown> {
  return (yield { op: 'step', name, run }) as T;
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
export function* wait(name: string, channel: string, timeout: string): Generator<Op, unknown, unknown> {
  return yield { op: 'wait', name, channel, timeout };
}

/** A wait on a pull request's checks or merge: its standing, or null on a timeout. */
export function* prWait(op: OpOf<'prWait'>): Generator<Op, Standing | null, unknown> {
  return (yield { op: 'prWait', ...op }) as Standing | null;
}

export function* sleep(name: string, duration: string): Generator<Op, void, unknown> {
  yield { op: 'sleep', name, duration };
}

/** The run's title, subject and tags. */
export function* named(naming: OpOf<'name'>): Generator<Op, void, unknown> {
  yield { op: 'name', ...naming };
}

/** Ends the run stopped with `reason`. */
export function* stopRun(reason: string): Generator<Op, RunEnd, unknown> {
  yield { op: 'stop', reason };
  return { outcome: 'stopped', reason };
}
