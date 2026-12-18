import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { EngineCtx, EngineGlobals, Ledger, Op, RunEnd, Store } from './lib/conductor.types.mts';
import { emptyLedger, ledgerKey } from './lib/ledger.mts';
import { recordKey } from './lib/run-record.mts';
import { taskResultSchema } from './lib/result.mts';

type Conductor = typeof import('./conductor.mts');
type Engine = typeof import('./engine.mts');
interface Call {
  tag: string;
  args: any[];
}
/** A recording stand-in for an engine effect: `yield*` yields it once and returns what the driver sends. */
interface Eff {
  tag: string;
  args: any[];
  run?: () => unknown;
  [Symbol.iterator](): Generator<unknown, any, unknown>;
}

const GLOBALS = ['T3', 'Effect', 'Schema', 'Option'] as const;
const none = { _tag: 'None' };
const some = (value: unknown) => ({ _tag: 'Some', value });
const CONTEXT = { context: true };

function eff(tag: string, args: any[]): Eff {
  return {
    tag,
    args,
    run: () => [],
    *[Symbol.iterator]() {
      return yield this;
    },
  };
}

/** A store entry whose effects are `{run}` objects; `seen` holds what each update's callback received. */
function fakeEntry(initial?: unknown, failUpdate?: number) {
  const box: { stored: unknown; seen: unknown[] } = { stored: initial === undefined ? none : some(initial), seen: [] };
  let updates = 0;
  const entry = {
    get: { run: () => box.stored },
    delete: {
      run: () => {
        box.stored = none;
      },
    },
    update: (f: (o: unknown) => unknown) => ({
      run: () => {
        updates += 1;
        if (updates === failUpdate) throw new Error('store down');
        box.seen.push(box.stored);
        const v = f(box.stored);
        box.stored = v === undefined ? none : some(v);
        return box.stored;
      },
    }),
  };
  return { entry, box };
}
const runEffect = async (e: any) => e.run();

/** A store entry whose every effect throws, as a failed T3 store call does. */
function throwingEntry() {
  const failed = () => {
    throw new Error('store down');
  };
  return { get: { run: failed }, delete: { run: failed }, update: () => ({ run: failed }) };
}

/** A fake host whose store entries are made per key; `initial` is the value each key starts with and `failUpdate`
 * the one-based update of that key which throws, as a failed T3 store call does. */
function fakeHost(initial: Record<string, unknown> = {}, failUpdate: Record<string, number> = {}) {
  const calls: Call[] = [];
  const boxes = new Map<string, ReturnType<typeof fakeEntry>>();
  const entryOf = (key: string) => {
    if (!boxes.has(key)) boxes.set(key, fakeEntry(initial[key], failUpdate[key]));
    return boxes.get(key)!.entry;
  };
  const boxOf = (key: string) => {
    entryOf(key);
    return boxes.get(key)!.box;
  };
  const rec =
    (tag: string) =>
    (...args: any[]) => {
      calls.push({ tag, args });
      return eff(tag, args);
    };
  const step = rec('T3.step') as any;
  step.try = rec('T3.step.try');
  const g = {
    T3: {
      workflow: rec('T3.workflow'),
      step,
      agent: { try: rec('T3.agent.try') },
      ask: rec('T3.ask'),
      wait: rec('T3.wait'),
      sleep: rec('T3.sleep'),
      stop: rec('T3.stop'),
      skip: rec('T3.skip'),
      within: rec('T3.within'),
      start: rec('T3.start'),
      runs: rec('T3.runs'),
      cancel: rec('T3.cancel'),
      signal: rec('T3.signal'),
      title: rec('T3.title'),
      subject: rec('T3.subject'),
      tags: rec('T3.tags'),
      pullRequests: { wait: rec('T3.pullRequests.wait') },
      store: {
        entry: (...args: any[]) => {
          calls.push({ tag: 'T3.store.entry', args });
          return entryOf(String(args[0]));
        },
        entries: rec('T3.store.entries'),
      },
      every: rec('T3.every'),
      webhook: rec('T3.webhook'),
    },
    Effect: {
      fn: (body: unknown) => {
        calls.push({ tag: 'Effect.fn', args: [body] });
        return body;
      },
      gen: rec('Effect.gen'),
      tryPromise: rec('Effect.tryPromise'),
      map: rec('Effect.map'),
      context: rec('Effect.context'),
      runPromiseWith: (c: unknown) => {
        calls.push({ tag: 'Effect.runPromiseWith', args: [c] });
        return runEffect;
      },
    },
    Schema: {
      Unknown: { unknown: true },
      String: { string: true },
      Number: { number: true },
      Boolean: { boolean: true },
      Null: { null: true },
      Struct: (fields: unknown) => ({ struct: fields }),
      optional: (inner: unknown) => ({ optional: inner }),
      Literals: (values: unknown) => ({ literals: values }),
      NullOr: (inner: unknown) => ({ nullOr: inner }),
      Array: (inner: unknown) => ({ array: inner }),
      Union: (members: unknown[]) => ({ union: members }),
    },
    Option: { isNone: (o: any) => o._tag === 'None' },
  };
  return { g: g as unknown as EngineGlobals, calls, boxOf };
}

/** Runs a generator of stub effects, answering each with `answer`. */
function runSync(gen: Generator<unknown, unknown, unknown>, answer: (e: Eff) => unknown): unknown {
  let r = gen.next();
  while (!r.done) r = gen.next(answer(r.value as Eff));
  return r.value;
}

/** The wait marker a stored store value holds, or undefined. */
function waitingOf(stored: unknown): unknown {
  return (stored as { value: { waiting?: unknown } }).value.waiting;
}

/** A run record with nothing in it, for the wait's marker writes. */
function bareRecord(): Record<string, unknown> {
  return {
    board: 'b',
    repo: 'o/r',
    issue: 1,
    attempt: 1,
    launchKey: 'o/r#1 attempt 1',
    acquired: [],
    isRestart: false,
    claim: 'none',
  };
}

/** A recorded step journal: a step named in it answers its recorded value instead of running its effect. */
type StepJournal = Map<string, unknown>;

/** Runs a recorded step's effect and returns its value. */
function runStepEffect(step: Eff): Promise<unknown> {
  return runGen(step.args[2] as Eff);
}

/**
 * Runs a generator as the engine does: a recorded `T3.step` returns its journal value; `retry` runs that step's
 * effect twice before its result is recorded, as a step whose first run was not recorded.
 */
async function runRecorded(
  gen: Generator<unknown, unknown, unknown>,
  answer: (e: Eff) => unknown,
  journal: StepJournal,
  retry?: string,
): Promise<unknown> {
  let retried = false;
  let r = gen.next();
  while (!r.done) {
    const e = r.value as Eff;
    if (e.tag !== 'T3.step') {
      r = gen.next(e.tag === 'Effect.gen' ? await runGen(e) : answer(e));
      continue;
    }
    const name = String(e.args[0]);
    if (journal.has(name)) {
      r = gen.next(journal.get(name));
      continue;
    }
    let value = await runStepEffect(e);
    if (name === retry && !retried) {
      retried = true;
      value = await runStepEffect(e);
    }
    journal.set(name, value);
    r = gen.next(value);
  }
  return r.value;
}

/** Runs an `Effect.gen` stub: the context effect gets CONTEXT, a `tryPromise` its promise's value. */
async function runGen(e: Eff): Promise<unknown> {
  const it = (e.args[0] as () => Generator<unknown, unknown, unknown>)();
  let r = it.next();
  while (!r.done) {
    const y = r.value as Eff;
    r = it.next(y.tag === 'Effect.context' ? CONTEXT : await y.args[0]());
  }
  return r.value;
}

function withGlobals(t: { after(f: () => void): void }, g: EngineGlobals): void {
  const saved = GLOBALS.map((k) => Object.getOwnPropertyDescriptor(globalThis, k));
  Object.assign(globalThis, g);
  t.after(() => {
    GLOBALS.forEach((k, i) => {
      const d = saved[i];
      if (d === undefined) delete (globalThis as any)[k];
      else Object.defineProperty(globalThis, k, d);
    });
  });
}

let conductor: Conductor;
let engine: Engine;
const touched: string[] = [];

before(async () => {
  for (const k of GLOBALS) {
    assert.equal((globalThis as any)[k], undefined);
    Object.defineProperty(globalThis, k, {
      configurable: true,
      get: () => {
        touched.push(k);
        return undefined;
      },
    });
  }
  try {
    conductor = await import('./conductor.mts');
    engine = await import('./engine.mts');
  } finally {
    for (const k of GLOBALS) delete (globalThis as any)[k];
  }
});

const ctxOf = (g: EngineGlobals): EngineCtx => ({ runId: 'run-1', g });
const answerOf = (value: unknown) => () => value;

/** The task run's definition and the tick's, in the order `definitions` lists them. */
const taskOf = () => conductor.taskDefinition;
const tickOf = () => conductor.tickDefinition;
const smokeOf = () => conductor.smokeDefinition;

describe('definition', () => {
  it('imports without touching a host global, and lists all three workflows', () => {
    assert.deepEqual(touched, []);
    assert.deepEqual(
      conductor.definitions.map((d) => d.name),
      ['project-conductor-task', 'project-conductor-tick', 'project-conductor-smoke'],
    );
  });

  it('options gives version 3, the payload union and onEnd', (t) => {
    const { g } = fakeHost();
    withGlobals(t, g);
    const o = taskOf().options() as { version: number; payload: any; onEnd: unknown };
    assert.equal(o.version, 3);
    assert.equal(typeof o.onEnd, 'function');
    assert.deepEqual(
      o.payload.union.map((variant: any) => Object.keys(variant.struct)),
      [
        ['board', 'repo', 'issue', 'attempt', 'ready', 'project', 'admittedBy'],
        [
          'board',
          'repo',
          'issue',
          'attempt',
          'project',
          'resume',
          'restart',
          'branch',
          'worktree',
          'takeoversSeen',
          'admittedBy',
        ],
      ],
    );
  });

  it('the smoke definition is version 1 with a board payload and neither triggers nor onEnd', (t) => {
    const { g } = fakeHost();
    withGlobals(t, g);
    const o = smokeOf().options() as Record<string, any>;
    assert.equal(o.version, 1);
    assert.deepEqual(Object.keys(o.payload.struct), ['board']);
    assert.equal('triggers' in o, false);
    assert.equal('onEnd' in o, false);
  });

  it('body calls Effect.fn once', (t) => {
    const { g, calls } = fakeHost();
    withGlobals(t, g);
    taskOf().body();
    assert.equal(calls.filter((c) => c.tag === 'Effect.fn').length, 1);
  });

  it('body runs the task run, whose first step creates the run record', (t) => {
    const { g } = fakeHost();
    withGlobals(t, g);
    const fn = taskOf().body() as unknown as (p: unknown, run: { id: string }) => Generator<unknown>;
    const payload = {
      board: 'https://github.com/orgs/o/projects/1',
      repo: 'o/r',
      issue: 7,
      attempt: 1,
      ready: 'x',
      project: '/p',
    };
    const first = fn(payload, { id: 'run-1' }).next();
    assert.equal(first.done, false);
    assert.equal((first.value as Eff).tag, 'T3.step');
    assert.deepEqual((first.value as Eff).args.slice(0, 1), ['record']);
  });

  it('onEnd of a completed run writes the end and deletes the ledger through the store bridge', async (t) => {
    const { g, calls, boxOf } = fakeHost({
      [ledgerKey('run-9')]: emptyLedger(),
      [recordKey('run-9')]: { claim: 'complete' },
    });
    withGlobals(t, g);
    const { onEnd } = taskOf().options() as { onEnd: (p: unknown, end: unknown) => Eff };
    await runGen(onEnd({}, { id: 'run-9', outcome: 'completed' }));
    assert.deepEqual(boxOf(recordKey('run-9')).stored, some({ claim: 'complete', outcome: 'completed' }));
    assert.deepEqual(boxOf(ledgerKey('run-9')).stored, none);
    const keys = calls.filter((c) => c.tag === 'T3.store.entry').map((c) => c.args[0]);
    assert.equal(keys[0], recordKey('run-9'));
    assert.ok(keys.indexOf(recordKey('run-9')) < keys.indexOf(ledgerKey('run-9')));
    assert.equal(keys.filter((key) => key === ledgerKey('run-9')).length, 1);
    assert.equal(keys.at(-1), ledgerKey('run-9'));
    assert.deepEqual(calls.find((c) => c.tag === 'Effect.runPromiseWith')?.args, [CONTEXT]);
  });
});

describe('the tick definition', () => {
  it('registers the timer and the github webhook, the fixed key and an unknown payload', (t) => {
    const { g, calls } = fakeHost();
    withGlobals(t, g);
    const o = tickOf().options() as { version: number; payload: unknown; triggers: Eff[]; onEnd: unknown };
    assert.equal(tickOf().name, 'project-conductor-tick');
    assert.equal(o.version, 2);
    assert.deepEqual(o.payload, { unknown: true });
    assert.equal(o.triggers.length, 2);
    assert.deepEqual(
      o.triggers.map((e) => [e.tag, e.args[0]]),
      [
        ['T3.every', '10 minutes'],
        ['T3.webhook', 'github'],
      ],
    );
    const key = o.triggers[1]?.args[1].key as (payload: unknown) => string;
    assert.equal(key({ method: 'POST', headers: { 'x-github-delivery': 'd-1' }, body: '{}' }), 'github/d-1');
    assert.equal(key({ method: 'POST', headers: {}, body: '{}' }), 'github/none');
    assert.equal(key({ scheduledAt: 'x' }), 'github/none');
    assert.ok(calls.some((c) => c.tag === 'T3.webhook'));
  });

  it('body runs the tick, whose first step is the discovery of a timer tick', (t) => {
    const { g } = fakeHost();
    withGlobals(t, g);
    const fn = tickOf().body() as unknown as (p: unknown, run: { id: string }) => Generator<unknown>;
    const first = fn({ scheduledAt: '2026-12-14T00:00:00Z' }, { id: 'run-1' }).next();
    assert.equal(first.done, false);
    const value = first.value as Eff;
    assert.equal(value.tag, 'T3.step');
    assert.equal(value.args[0], 'discover');
  });
});

describe('onEnd outcomes', () => {
  it('onEnd of a cancelled run goes through releaseOnCancel: an empty ledger proves nothing and is deleted', async (t) => {
    const { g, boxOf } = fakeHost({ [ledgerKey('run-9')]: emptyLedger() });
    withGlobals(t, g);
    const { onEnd } = taskOf().options() as { onEnd: (p: unknown, end: unknown) => Eff };
    await runGen(onEnd({}, { id: 'run-9', outcome: 'cancelled' }));
    assert.deepEqual(boxOf(ledgerKey('run-9')).stored, none);
  });

  /** A host whose record entry fails `fail`, and whose ledger entry is normal. */
  function hostWithRecordFailure(t: { after(f: () => void): void }, fail: 'read' | 'write' | 'both') {
    const { g, boxOf } = fakeHost({
      [ledgerKey('run-9')]: emptyLedger(),
      [recordKey('run-9')]: { claim: 'complete' },
    });
    const normalEntry = g.T3.store.entry;
    const entry = (key: string) => {
      const normal = normalEntry(key);
      if (key !== recordKey('run-9')) return normal;
      if (fail === 'both') return throwingEntry();
      const failed = () => {
        throw new Error('store down');
      };
      return fail === 'read'
        ? { get: { run: failed }, delete: normal.delete, update: normal.update }
        : { get: normal.get, delete: normal.delete, update: () => ({ run: failed }) };
    };
    g.T3.store.entry = entry;
    withGlobals(t, g);
    return { g, boxOf };
  }

  for (const fail of ['read', 'write', 'both'] as const) {
    it(`onEnd throws and keeps the ledger when the run record's end does not land (${fail})`, async (t) => {
      const { boxOf } = hostWithRecordFailure(t, fail);
      const { onEnd } = taskOf().options() as { onEnd: (p: unknown, end: unknown) => Eff };
      await assert.rejects(runGen(onEnd({}, { id: 'run-9', outcome: 'completed' })), /store down/);
      assert.deepEqual(boxOf(ledgerKey('run-9')).stored, some(emptyLedger()));
    });
  }

  it('onEnd settles a run that has no record, as a run cancelled before its first step', async (t) => {
    const { g, boxOf } = fakeHost({ [ledgerKey('run-9')]: emptyLedger() });
    withGlobals(t, g);
    const { onEnd } = taskOf().options() as { onEnd: (p: unknown, end: unknown) => Eff };
    await runGen(onEnd({}, { id: 'run-9', outcome: 'stopped' }));
    assert.deepEqual(boxOf(ledgerKey('run-9')).stored, none);
  });

  it('onEnd of a cancelled run with a ledger that does not decode throws and keeps the entry', async (t) => {
    const { g, boxOf } = fakeHost({ [ledgerKey('run-9')]: { facts: 1 } });
    withGlobals(t, g);
    const { onEnd } = taskOf().options() as { onEnd: (p: unknown, end: unknown) => Eff };
    await assert.rejects(runGen(onEnd({}, { id: 'run-9', outcome: 'cancelled' })), /not a conductor ledger/);
    assert.deepEqual(boxOf(ledgerKey('run-9')).stored, some({ facts: 1 }));
  });

  it('onEnd of an unknown outcome keeps the ledger', async (t) => {
    const stored = { ...emptyLedger(), intents: ['facts'] };
    const { g, boxOf } = fakeHost({ [ledgerKey('run-9')]: stored });
    withGlobals(t, g);
    const { onEnd } = taskOf().options() as { onEnd: (p: unknown, end: unknown) => Eff };
    await runGen(onEnd({}, { id: 'run-9', outcome: 'failed' }));
    assert.deepEqual(boxOf(ledgerKey('run-9')).stored, some(stored));
  });
});

describe('perform: agent', () => {
  const threadOp: Op = {
    op: 'agent',
    name: 'turn-2',
    kind: 'task',
    brief: 'b',
    thread: { threadId: 't1' },
    project: undefined,
    timeout: '12 hours',
  };

  it('a thread turn sends only thread, brief, returns and timeout', () => {
    const { g, calls } = fakeHost();
    runSync(engine.perform(threadOp, ctxOf(g)), answerOf({ outcome: 'done', value: 1, thread: { threadId: 't1' } }));
    const [call] = calls;
    assert.equal(call?.tag, 'T3.agent.try');
    assert.equal(call?.args[0], 'turn-2');
    assert.deepEqual(call?.args[1], {
      brief: 'b',
      returns: taskResultSchema(g.Schema),
      timeout: '12 hours',
      thread: { threadId: 't1' },
    });
  });

  it('a new thread sends project, model, workspace and title; a switch returns the switch schema', () => {
    const { g, calls } = fakeHost();
    const op: Op = {
      op: 'agent',
      name: 'switch-1',
      kind: 'switch',
      brief: 'b',
      project: '/p',
      model: { instanceId: 'i', model: 'm', options: [] },
      workspace: { type: 'root' },
      title: 'k',
      timeout: '45 minutes',
    };
    runSync(engine.perform(op, ctxOf(g)), answerOf({ outcome: 'failed', reason: 'r' }));
    const opts = calls[0]?.args[1];
    assert.deepEqual(Object.keys(opts).sort(), [
      'brief',
      'model',
      'project',
      'returns',
      'timeout',
      'title',
      'workspace',
    ]);
    assert.deepEqual(Object.keys(opts.returns.struct), ['configured', 'readBack', 'sent', 'ended', 'detail']);
  });

  it('a smoke turn returns the word', () => {
    const { g, calls } = fakeHost();
    const op: Op = { op: 'agent', name: 'smoke turn', kind: 'smoke', brief: 'b', timeout: '5 minutes' };
    runSync(engine.perform(op, ctxOf(g)), answerOf({ outcome: 'failed', reason: 'r' }));
    assert.deepEqual(Object.keys(calls[0]?.args[1].returns.struct), ['word']);
  });

  it('maps the result to an outcome with the handle threadId, omitted without a handle', () => {
    const { g } = fakeHost();
    const done = runSync(
      engine.perform(threadOp, ctxOf(g)),
      answerOf({ outcome: 'done', value: { kind: 'done' }, thread: { threadId: 't1' } }),
    );
    assert.deepEqual(done, { outcome: 'done', value: { kind: 'done' }, thread: { threadId: 't1' }, threadId: 't1' });
    const failed = runSync(engine.perform(threadOp, ctxOf(g)), answerOf({ outcome: 'failed', reason: 'r' }));
    assert.deepEqual(failed, { outcome: 'failed', reason: 'r' });
    assert.equal('threadId' in (failed as object), false);
  });
});

describe('perform: a wait that marks its wait in the record', () => {
  const key = 'project-conductor/run/run-1';
  const op: Op = {
    op: 'wait',
    name: 'hold-1-1',
    channel: 'run-1/hold',
    timeout: '24 hours',
    waiting: { kind: 'hold' },
  };
  const CARE = { kind: 'care', pr: 9 };
  const waitAnswer = (e: Eff) => (e.tag === 'T3.wait' ? some({ ok: true }) : undefined);

  it('a hold wait marks the record with the wait and clears it when the wait ends', async () => {
    const { g, boxOf } = fakeHost({ [key]: bareRecord() });
    const seen: unknown[] = [];
    const value = await runRecorded(
      engine.perform(op, ctxOf(g)),
      (e) => {
        if (e.tag === 'T3.wait') {
          seen.push(waitingOf(boxOf(key).stored) ?? null);
          return some({ ok: true });
        }
        return undefined;
      },
      new Map(),
    );
    assert.deepEqual(value, { ok: true });
    // The record held the wait while the wait was in progress, and the wait's end cleared it again.
    assert.deepEqual(seen, [{ kind: 'hold', wait: 'hold-1-1' }]);
    assert.equal(waitingOf(boxOf(key).stored), undefined);
  });

  it('Replay after an earlier hold', async () => {
    const { g, boxOf } = fakeHost({ [key]: bareRecord() });
    const journal: StepJournal = new Map();
    await runRecorded(engine.perform(op, ctxOf(g)), waitAnswer, journal);
    assert.equal(waitingOf(boxOf(key).stored), undefined);
    // A later care round marked the record; replaying the hold with its recorded steps leaves that mark.
    const record = (boxOf(key).stored as { value: Record<string, unknown> }).value;
    record.waiting = CARE;
    await runRecorded(engine.perform(op, ctxOf(g)), waitAnswer, journal);
    assert.deepEqual(waitingOf(boxOf(key).stored), CARE);

    // A hold not driven before marks with its wait and puts the earlier mark back after its release.
    const fresh = fakeHost({ [key]: { ...bareRecord(), waiting: CARE } });
    let during: unknown;
    await runRecorded(
      engine.perform(op, ctxOf(fresh.g)),
      (e) => {
        if (e.tag === 'T3.wait') during = waitingOf(fresh.boxOf(key).stored);
        return waitAnswer(e);
      },
      new Map(),
    );
    assert.deepEqual(during, { kind: 'hold', wait: 'hold-1-1', before: CARE });
    assert.deepEqual(waitingOf(fresh.boxOf(key).stored), CARE);

    // A retried mark step keeps the mark it replaced, and a retried unmark step changes nothing more.
    for (const retry of ['hold-1-1-mark', 'hold-1-1-unmark']) {
      const host = fakeHost({ [key]: { ...bareRecord(), waiting: CARE } });
      await runRecorded(engine.perform(op, ctxOf(host.g)), waitAnswer, new Map(), retry);
      assert.deepEqual(waitingOf(host.boxOf(key).stored), CARE, retry);
    }
  });

  it('a marker that cannot be cleared fails the wait instead of exempting a later one', async () => {
    // The second update of the record is the clear; a store that refuses it must fail the wait, not leave a marker.
    const { g } = fakeHost({ [key]: bareRecord() }, { [key]: 2 });
    await assert.rejects(runRecorded(engine.perform(op, ctxOf(g)), waitAnswer, new Map()));
  });
});

describe('perform: a wait after an abandoned restart hold', () => {
  const key = 'project-conductor/run/run-1';
  const op: Op = {
    op: 'wait',
    name: 'hold-1-1',
    channel: 'run-1/hold',
    timeout: '24 hours',
    waiting: { kind: 'hold' },
  };
  const CARE = { kind: 'care', pr: 9 };
  const waitAnswer = (e: Eff) => (e.tag === 'T3.wait' ? some({ ok: true }) : undefined);

  it('an abandoned restart hold is not carried over by a later wait', async () => {
    const { g, boxOf } = fakeHost({
      [key]: { ...bareRecord(), waiting: { kind: 'hold', wait: 'hold-restart-old' } },
    });
    let during: unknown;
    await runRecorded(
      engine.perform(op, ctxOf(g)),
      (e) => {
        if (e.tag === 'T3.wait') during = waitingOf(boxOf(key).stored);
        return waitAnswer(e);
      },
      new Map(),
    );
    assert.deepEqual(during, { kind: 'hold', wait: 'hold-1-1' });
    assert.equal(waitingOf(boxOf(key).stored), undefined);
  });

  it('an abandoned restart hold carries over only its own before mark', async () => {
    const abandoned = { kind: 'hold', wait: 'hold-restart-old', before: CARE };
    const { g, boxOf } = fakeHost({ [key]: { ...bareRecord(), waiting: abandoned } });
    let during: unknown;
    await runRecorded(
      engine.perform(op, ctxOf(g)),
      (e) => {
        if (e.tag === 'T3.wait') during = waitingOf(boxOf(key).stored);
        return waitAnswer(e);
      },
      new Map(),
    );
    assert.deepEqual(during, { kind: 'hold', wait: 'hold-1-1', before: CARE });
    assert.deepEqual(waitingOf(boxOf(key).stored), CARE);
  });
});

describe('perform: waits, steps and owned writes', () => {
  it('a wait sends exactly returns, channel and timeout; None is null, Some its value', () => {
    const { g, calls } = fakeHost();
    const op: Op = { op: 'wait', name: 'wait-1-1', channel: 'run-1/turn-1', timeout: '24 hours' };
    assert.equal(runSync(engine.perform(op, ctxOf(g)), answerOf(none)), null);
    assert.deepEqual(runSync(engine.perform(op, ctxOf(g)), answerOf(some({ a: 1 }))), { a: 1 });
    assert.equal(calls[0]?.tag, 'T3.wait');
    assert.equal(calls[0]?.args[0], 'wait-1-1');
    assert.deepEqual(Object.keys(calls[0]?.args[1]).sort(), ['channel', 'returns', 'timeout']);
    assert.equal(calls[0]?.args[1].returns, g.Schema.Unknown);
  });

  it('an ask sends title, choices and data; a withdrawn ask is null', () => {
    const { g, calls } = fakeHost();
    const op: Op = { op: 'ask', name: 'ask-1', title: 'q', choices: ['a'], data: { x: 1 } };
    assert.equal(runSync(engine.perform(op, ctxOf(g)), answerOf(none)), null);
    assert.deepEqual(calls[0]?.args, ['ask-1', { title: 'q', choices: ['a'], data: { x: 1 } }]);
  });

  it('a prWait sends the pull request and the until', () => {
    const { g, calls } = fakeHost();
    const op: Op = { op: 'prWait', name: 'checks-1', project: '/p', url: 'u', until: 'checks', timeout: '2 hours' };
    const standing = { state: 'open', checks: 'passing', url: 'u' };
    assert.deepEqual(runSync(engine.perform(op, ctxOf(g)), answerOf(some(standing))), standing);
    assert.deepEqual(calls[0]?.args, [
      'checks-1',
      { project: '/p', url: 'u' },
      { until: 'checks', timeout: '2 hours' },
    ]);
  });

  it('a step runs its promise in T3.step with Schema.Unknown, with a store and a run list', async () => {
    const { g, calls } = fakeHost();
    let io: { store: any; runs: any } | null = null;
    const op: Op = {
      op: 'step',
      name: 'look',
      run: async (given) => {
        io = given;
        await given.store.put('x', 1);
        return 42;
      },
    };
    runSync(engine.perform(op, ctxOf(g)), answerOf(42));
    const step = calls.find((c) => c.tag === 'T3.step');
    assert.deepEqual(step?.args.slice(0, 2), ['look', { returns: g.Schema.Unknown }]);
    const effect = step?.args[2] as Eff;
    assert.equal(effect.tag, 'Effect.gen');
    assert.equal(await runGen(effect), 42);
    assert.equal(typeof io!.store.get, 'function');
    assert.equal(typeof io!.runs, 'function');
    assert.deepEqual(await io!.runs({ workflow: 'w', statuses: [] }), []);
  });
});

describe('perform: the board operations', () => {
  it('a within takes one place at limit 1 and drives the body', () => {
    const { g, calls } = fakeHost();
    const body = function* body(): Generator<Op, unknown, unknown> {
      return yield { op: 'wait' as const, name: 'w', channel: 'c', timeout: '1 minute' };
    };
    const out = runSync(engine.perform({ op: 'within', pool: 'p', body }, ctxOf(g)), (e) =>
      e.tag === 'T3.within' ? runSync((e.args[2] as Eff).args[0](), () => some('v')) : undefined,
    );
    assert.equal(out, 'v');
    const call = calls.find((c) => c.tag === 'T3.within');
    assert.equal(call?.args[0], 'p');
    assert.deepEqual(call?.args[1], { limit: 1 });
  });

  it('a start is one step.try of T3.start by name', () => {
    const { g, calls } = fakeHost();
    const out = runSync(
      engine.perform(
        { op: 'start', name: 'start-1', workflow: 'w', payload: { a: 1 }, key: 'k', subject: 's' },
        ctxOf(g),
      ),
      (e) => (e.tag === 'T3.step.try' ? { outcome: 'done', value: { runId: 'run-1' } } : undefined),
    );
    assert.deepEqual(out, { runId: 'run-1' });
    const tried = calls.find((c) => c.tag === 'T3.step.try');
    assert.equal(tried?.args[0], 'start-1');
    assert.equal(tried?.args[2].tag, 'T3.start');
    assert.deepEqual(tried?.args[2].args, [{ name: 'w' }, { a: 1 }, { key: 'k', subject: 's' }]);
  });

  it('cancel and signal call their primitives', () => {
    const { g, calls } = fakeHost();
    const cancel = runSync(
      engine.perform({ op: 'cancel', name: 'cancel-1', runId: 'run-1', reason: 'why' }, ctxOf(g)),
      (e) => (e.tag === 'T3.step.try' ? { outcome: 'done', value: undefined } : undefined),
    );
    assert.equal(cancel, true);
    const signal = runSync(
      engine.perform({ op: 'signal', name: 'signal-1', workflow: 'w', channel: 'c', value: 1 }, ctxOf(g)),
      (e) => (e.tag === 'T3.step.try' ? { outcome: 'done', value: 'delivered' } : undefined),
    );
    assert.equal(signal, null);
    const tried = calls.filter((c) => c.tag === 'T3.step.try');
    assert.deepEqual(tried[0]?.args[2].args, ['run-1', 'why']);
    assert.deepEqual(tried[1]?.args[2].args, [{ workflow: 'w', channel: 'c' }, 1]);
  });

  it('skip calls T3.skip', () => {
    const { g, calls } = fakeHost();
    assert.equal(runSync(engine.perform({ op: 'skip', reason: 'not ours' }, ctxOf(g)), answerOf(undefined)), undefined);
    assert.deepEqual(calls[0], { tag: 'T3.skip', args: ['not ours'] });
  });

  it('a failed step.try becomes the failure value', () => {
    const { g } = fakeHost();
    const out = runSync(
      engine.perform({ op: 'cancel', name: 'cancel-1', runId: 'r', reason: 'why' }, ctxOf(g)),
      answerOf({ outcome: 'failed', reason: 'down' }),
    );
    assert.deepEqual(out, { failed: 'down' });
  });

  it('runs maps each status call and merges the rows', () => {
    const { g, calls } = fakeHost();
    const row = { id: 'run-1', key: 'k', title: 't', status: 'running', tags: ['x'], startedAt: 's' };
    runSync(
      engine.perform({ op: 'runs', name: 'runs-1', workflow: 'w', statuses: ['running', 'waiting'] }, ctxOf(g)),
      (e) => {
        if (e.tag !== 'T3.step.try') return undefined;
        return { outcome: 'done', value: [] };
      },
    );
    const effect = calls.find((c) => c.tag === 'T3.step.try')?.args[2] as Eff;
    assert.equal(effect.tag, 'Effect.gen');
    const rows = runSync((effect.args[0] as () => Generator<unknown, unknown, unknown>)(), (e) =>
      e.tag === 'T3.runs' ? [row] : undefined,
    );
    assert.deepEqual(rows, [{ id: 'run-1', key: 'k', title: 't', status: 'running', tags: ['x'], startedAt: 's' }]);
    assert.deepEqual(
      calls.filter((c) => c.tag === 'T3.runs').map((c) => c.args),
      [[{ workflow: 'w', status: 'running' }], [{ workflow: 'w', status: 'waiting' }]],
    );
  });
});

describe('perform: run list statuses', () => {
  it('runs with no status asks one unfiltered snapshot then once per known status', () => {
    const { g, calls } = fakeHost();
    runSync(engine.perform({ op: 'runs', name: 'runs-1', workflow: 'w', statuses: [] }, ctxOf(g)), (e) => {
      if (e.tag !== 'T3.step.try') return undefined;
      return { outcome: 'done', value: [] };
    });
    const effect = calls.find((c) => c.tag === 'T3.step.try')?.args[2] as Eff;
    runSync((effect.args[0] as () => Generator<unknown, unknown, unknown>)(), (e) =>
      e.tag === 'T3.runs' ? [] : undefined,
    );
    assert.deepEqual(
      calls.filter((c) => c.tag === 'T3.runs').map((c) => c.args[0]),
      [
        { workflow: 'w' },
        ...['running', 'waiting', 'paused', 'completed', 'stopped', 'skipped', 'cancelled'].map((status) => ({
          workflow: 'w',
          status,
        })),
      ],
    );
  });
});

describe('perform: a start without a run id', () => {
  it('becomes a failure value', () => {
    const { g } = fakeHost();
    const op: Op = { op: 'start', name: 'start-1', workflow: 'w', payload: {}, key: 'k', subject: 's' };
    const out = runSync(engine.perform(op, ctxOf(g)), (e) =>
      e.tag === 'T3.step.try' ? { outcome: 'done', value: {} } : undefined,
    );
    assert.deepEqual(out, { failed: 'start returned no run id' });
  });
});

describe('perform: steps and owned writes', () => {
  it('an owned write runs runOwned on the ledger entry inside one step', async () => {
    const { g, calls, boxOf } = fakeHost();
    const written: string[] = [];
    const op: Op = {
      op: 'owned',
      name: 'claim-facts',
      intent: 'facts',
      guard: async () => ({ kind: 'pass', item: null }),
      check: () => ({ action: 'write', detail: '' }),
      write: async () => {
        written.push('w');
      },
    };
    runSync(engine.perform(op, ctxOf(g)), answerOf(undefined));
    const step = calls.find((c) => c.tag === 'T3.step');
    assert.equal(step?.args[0], 'claim-facts');
    assert.deepEqual(await runGen(step?.args[2]), { action: 'write', detail: 'facts' });
    assert.deepEqual(written, ['w']);
    assert.deepEqual((boxOf(ledgerKey('run-1')).stored as { value: Ledger }).value.intents, ['facts']);
    assert.deepEqual(calls.find((c) => c.tag === 'T3.store.entry')?.args, [ledgerKey('run-1'), g.Schema.Unknown]);
  });

  it('name, sleep and stop call their primitives', () => {
    const { g, calls } = fakeHost();
    const ops: Op[] = [
      { op: 'name', title: 't', subject: 's', tags: ['x'] },
      { op: 'sleep', name: 'idle-sleep-1-1', duration: '1 minute' },
      { op: 'stop', reason: 'r' },
    ];
    for (const op of ops) runSync(engine.perform(op, ctxOf(g)), answerOf(undefined));
    assert.deepEqual(
      calls.map((c) => [c.tag, ...c.args]),
      [
        ['T3.title', 't'],
        ['T3.subject', 's'],
        ['T3.tags', ['x']],
        ['T3.sleep', 'idle-sleep-1-1', '1 minute'],
        ['T3.stop', 'r'],
      ],
    );
  });
});

describe('perform: the store io', () => {
  it('a failed store call becomes a failure value', async () => {
    const { g, calls } = fakeHost();
    g.T3.store.entry = (key: string) => {
      calls.push({ tag: 'T3.store.entry', args: [key] });
      return throwingEntry();
    };
    g.T3.store.entries = () => ({
      run: () => {
        throw new Error('store down');
      },
    });
    const callsOfIo = [
      (io: { store: any }) => io.store.get('k'),
      (io: { store: any }) => io.store.put('k', 1),
      (io: { store: any }) => io.store.delete('k'),
      (io: { store: any }) => io.store.update('k', () => 1),
      (io: { store: any }) => io.store.entries('k'),
    ];
    for (const [i, use] of callsOfIo.entries()) {
      const op: Op = { op: 'step', name: `store-${i}`, run: use };
      runSync(engine.perform(op, ctxOf(g)), answerOf(undefined));
      const effect = calls.find((c) => c.tag === 'T3.step' && c.args[0] === `store-${i}`)?.args[2] as Eff;
      assert.deepEqual(await runGen(effect), { failed: 'store down' });
    }
  });

  it('a store update returning undefined deletes the entry', async () => {
    const { g, calls, boxOf } = fakeHost({ k: 'x' });
    const op: Op = { op: 'step', name: 'store-1', run: async (io) => io.store.update('k', () => undefined) };
    runSync(engine.perform(op, ctxOf(g)), answerOf(undefined));
    const effect = calls.find((c) => c.tag === 'T3.step')?.args[2] as Eff;
    assert.equal(await runGen(effect), null);
    assert.deepEqual(boxOf('k').stored, none);
  });

  it('the ledger store reports a failed store call as an error', async () => {
    const failed = { failed: 'store down' };
    const store: Store = {
      get: async () => failed,
      put: async () => failed,
      delete: async () => failed,
      update: async () => failed,
      entries: async () => failed,
    };
    const ledger = engine.ledgerStore(store, 'k');
    await assert.rejects(ledger.read(), /store down/);
    await assert.rejects(
      ledger.update((l) => l),
      /store down/,
    );
    await assert.rejects(ledger.remove(), /store down/);
  });
});

describe('drive', () => {
  it('feeds each result back and returns the run end', () => {
    const { g } = fakeHost();
    const seen: unknown[] = [];
    function* run(): Generator<Op, RunEnd, unknown> {
      seen.push(yield { op: 'wait', name: 'w', channel: 'c', timeout: '1 minute' });
      return { outcome: 'stopped', reason: 'done' };
    }
    const end = runSync(engine.drive(run(), ctxOf(g)), answerOf(some('sig')));
    assert.deepEqual(seen, ['sig']);
    assert.deepEqual(end, { outcome: 'stopped', reason: 'done' });
  });
});

describe('promiseStore', () => {
  const stored: Ledger = { ...emptyLedger(), intents: ['facts'] };

  it('reads an absent entry as null', async () => {
    assert.equal(await engine.promiseStore(fakeEntry().entry, runEffect).read(), null);
  });

  it('hands the updater an empty ledger on an absent entry and returns its result', async () => {
    const { entry, box } = fakeEntry();
    const seen: Ledger[] = [];
    const out = await engine.promiseStore(entry, runEffect).update((l) => {
      seen.push(l);
      return stored;
    });
    assert.deepEqual(seen, [emptyLedger()]);
    assert.deepEqual(out, stored);
    assert.deepEqual(box.stored, some(stored));
  });

  it('hands the updater the decoded stored ledger', async () => {
    const seen: Ledger[] = [];
    const store = engine.promiseStore(fakeEntry(stored).entry, runEffect);
    assert.deepEqual(await store.read(), stored);
    await store.update((l) => {
      seen.push(l);
      return l;
    });
    assert.deepEqual(seen, [stored]);
  });

  it('throws on stored data that is not a ledger', async () => {
    const store = engine.promiseStore(fakeEntry({ facts: 1 }).entry, runEffect);
    await assert.rejects(store.read(), /not a conductor ledger/);
    await assert.rejects(
      store.update((l) => l),
      /not a conductor ledger/,
    );
  });

  it('throws when the store answers with something other than an Option', async () => {
    const entry = { get: { run: () => ({ value: 1 }) }, update: () => ({ run: () => 'x' }), delete: { run: () => {} } };
    const store = engine.promiseStore(entry, runEffect);
    await assert.rejects(store.read(), /the ledger store did not answer with an Option/);
    await assert.rejects(
      store.update((l) => l),
      /the ledger store did not answer with an Option/,
    );
  });

  it('removes the entry', async () => {
    const { entry, box } = fakeEntry(stored);
    await engine.promiseStore(entry, runEffect).remove();
    assert.deepEqual(box.stored, none);
  });
});
