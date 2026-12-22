import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { RunEnd, EngineCtx, EngineGlobals, Op } from './lib/conductor.types.mts';
import { keeperResultSchema } from './lib/result.mts';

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

const GLOBALS = ['T3', 'Effect', 'Schema'] as const;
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
      sleep: rec('T3.sleep'),
      stop: rec('T3.stop'),
      skip: rec('T3.skip'),
      within: rec('T3.within'),
      start: rec('T3.start'),
      runs: rec('T3.runs'),
      title: rec('T3.title'),
      subject: rec('T3.subject'),
      tags: rec('T3.tags'),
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
      Struct: (fields: unknown) => ({ struct: fields }),
      optional: (inner: unknown) => ({ optional: inner }),
      Literals: (values: unknown) => ({ literals: values }),
      Array: (inner: unknown) => ({ array: inner }),
    },
  };
  return { g: g as unknown as EngineGlobals, calls, boxOf };
}

/** Runs a generator of stub effects, answering each with `answer`. */
function runSync(gen: Generator<unknown, unknown, unknown>, answer: (e: Eff) => unknown): unknown {
  let r = gen.next();
  while (!r.done) r = gen.next(answer(r.value as Eff));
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

describe('switch definition', () => {
  it('the switch definition is version 1 with the request as payload and neither triggers nor onEnd', (t) => {
    const { g } = fakeHost();
    withGlobals(t, g);
    const o = conductor.switchDefinition.options() as Record<string, any>;
    assert.equal(o.version, 1);
    assert.deepEqual(Object.keys(o.payload.struct), ['board', 'repo', 'issue', 'attempt', 'head']);
    assert.equal('triggers' in o, false);
    assert.equal('onEnd' in o, false);
  });
});

describe('definition', () => {
  it('imports without touching a host global, and lists every workflow', () => {
    assert.deepEqual(touched, []);
    assert.deepEqual(
      conductor.definitions.map((d) => d.name),
      ['project-conductor-task', 'project-conductor-switch', 'project-conductor-tick', 'project-conductor-smoke'],
    );
  });

  it('options gives version 4, the payload of a first attempt and no onEnd', (t) => {
    const { g } = fakeHost();
    withGlobals(t, g);
    const o = taskOf().options() as { version: number; payload: any };
    assert.equal(o.version, 4);
    assert.equal('onEnd' in o, false);
    assert.deepEqual(Object.keys(o.payload.struct), [
      'board',
      'repo',
      'issue',
      'attempt',
      'ready',
      'project',
      'admittedBy',
    ]);
  });

  it('the smoke definition is version 2 with a board payload and neither triggers nor onEnd', (t) => {
    const { g } = fakeHost();
    withGlobals(t, g);
    const o = smokeOf().options() as Record<string, any>;
    assert.equal(o.version, 2);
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

  it('body runs the start run, which names itself first', (t) => {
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
    assert.equal((first.value as Eff).tag, 'T3.title');
    assert.deepEqual((first.value as Eff).args, ['o/r#7 attempt 1']);
  });
});

describe('the tick definition', () => {
  it('registers the timer and the github webhook, the fixed key and an unknown payload', (t) => {
    const { g, calls } = fakeHost();
    withGlobals(t, g);
    const o = tickOf().options() as { version: number; payload: unknown; triggers: Eff[] };
    assert.equal(tickOf().name, 'project-conductor-tick');
    assert.equal(o.version, 3);
    assert.equal('onEnd' in o, false);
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

describe('perform: agent', () => {
  const threadOp: Op = {
    op: 'agent',
    name: 'turn-2',
    kind: 'keeper',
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
      returns: keeperResultSchema(g.Schema),
      timeout: '12 hours',
      thread: { threadId: 't1' },
    });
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

describe('perform: steps', () => {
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
      return yield { op: 'sleep' as const, name: 'w', duration: '1 minute' };
    };
    const out = runSync(engine.perform({ op: 'within', pool: 'p', body }, ctxOf(g)), (e) =>
      e.tag === 'T3.within' ? runSync((e.args[2] as Eff).args[0](), () => 'slept') : undefined,
    );
    assert.equal(out, undefined);
    assert.deepEqual(calls.find((c) => c.tag === 'T3.sleep')?.args, ['w', '1 minute']);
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

  it('skip calls T3.skip', () => {
    const { g, calls } = fakeHost();
    assert.equal(runSync(engine.perform({ op: 'skip', reason: 'not ours' }, ctxOf(g)), answerOf(undefined)), undefined);
    assert.deepEqual(calls[0], { tag: 'T3.skip', args: ['not ours'] });
  });

  it('a failed step.try becomes the failure value', () => {
    const { g } = fakeHost();
    const op: Op = { op: 'start', name: 'start-1', workflow: 'w', payload: {}, key: 'k', subject: 's' };
    const out = runSync(engine.perform(op, ctxOf(g)), answerOf({ outcome: 'failed', reason: 'down' }));
    assert.deepEqual(out, { failed: 'down' });
  });
});

/** The run list a step sees, over a host whose `T3.runs` answers `rows`; `asked` holds each filter it was given. */
async function listed(rows: unknown[], query: { statuses: string[]; tag?: string; keyPrefix?: string }) {
  const { g, calls } = fakeHost();
  const asked: unknown[] = [];
  g.T3.runs = (filter: unknown) => {
    asked.push(filter);
    return { run: () => rows };
  };
  let answer: unknown;
  const run = async (io: { runs: (q: any) => Promise<unknown> }) => {
    answer = await io.runs({ workflow: 'w', ...query });
    return answer;
  };
  runSync(engine.perform({ op: 'step', name: 'list', run }, ctxOf(g)), answerOf(undefined));
  await runGen(calls.find((c) => c.tag === 'T3.step')?.args[2] as Eff);
  return { answer, asked };
}

describe('the run list of a step', () => {
  it('asks once per status and holds each run once', async () => {
    const row = { id: 'run-1', key: 'k', title: 't', status: 'running', tags: ['x'], startedAt: 's' };
    const { answer, asked } = await listed([row], { statuses: ['running', 'waiting'], tag: 'b', keyPrefix: 'p' });
    assert.deepEqual(answer, [row]);
    assert.deepEqual(
      asked,
      ['running', 'waiting'].map((status) => ({ workflow: 'w', status, tag: 'b', keyPrefix: 'p' })),
    );
  });

  it('with no status asks one unfiltered snapshot, then once per known status', async () => {
    const { asked } = await listed([], { statuses: [] });
    const known = ['running', 'waiting', 'paused', 'completed', 'stopped', 'skipped', 'cancelled'];
    assert.deepEqual(asked, [{ workflow: 'w' }, ...known.map((status) => ({ workflow: 'w', status }))]);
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
});

describe('drive', () => {
  it('feeds each result back and returns the run end', () => {
    const { g } = fakeHost();
    const seen: unknown[] = [];
    function* run(): Generator<Op, RunEnd, unknown> {
      seen.push(yield { op: 'step', name: 's', run: async () => 1 });
      return { outcome: 'stopped', reason: 'done' };
    }
    const end = runSync(engine.drive(run(), ctxOf(g)), answerOf('sig'));
    assert.deepEqual(seen, ['sig']);
    assert.deepEqual(end, { outcome: 'stopped', reason: 'done' });
  });
});
