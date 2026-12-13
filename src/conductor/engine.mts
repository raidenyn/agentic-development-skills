import { runOwned } from './lib/claim.mts';
import type {
  AgentOutcome,
  Deps,
  EngineCtx,
  EngineEnd,
  EngineGlobals,
  Ledger,
  LedgerStore,
  Op,
  RunEnd,
} from './lib/conductor.types.mts';
import { decodeLedger, emptyLedger, ledgerKey, onEndAction, releaseOnCancel } from './lib/ledger.mts';
import { switchResultSchema, taskResultSchema } from './lib/result.mts';

/** The host globals; read only inside functions the engine calls. */
export function host(): EngineGlobals {
  return globalThis as unknown as EngineGlobals;
}

export function ctx(runId: string): EngineCtx {
  return { runId, g: host() };
}

/** Sets `key` on `o` unless `value` is undefined. */
function put(o: Record<string, unknown>, key: string, value: unknown): void {
  if (value !== undefined) o[key] = value;
}

/** A store Option (T3 0.1.15: `{_tag: 'Some', value}` or `{_tag: 'None'}`) as `{value}` or null; throws on another shape. */
function fromOption(o: any): { value: unknown } | null {
  if (o?._tag === 'None') return null;
  if (o?._tag === 'Some') return { value: o.value };
  throw new Error('the ledger store did not answer with an Option');
}

/** The run's ledger in its store entry; `run` runs an engine effect as a promise. */
export function promiseStore(entry: any, run: (effect: any) => Promise<any>): LedgerStore {
  const ledgerOf = (o: unknown): Ledger => {
    const found = fromOption(o);
    return found === null ? emptyLedger() : decodeLedger(found.value);
  };
  return {
    async read() {
      const found = fromOption(await run(entry.get));
      return found === null ? null : decodeLedger(found.value);
    },
    async update(f) {
      const stored = fromOption(await run(entry.update((prev: unknown) => f(ledgerOf(prev)))));
      if (stored === null) throw new Error('the ledger update stored nothing');
      return stored.value as Ledger;
    },
    async remove() {
      await run(entry.delete);
    },
  };
}

/** An effect that opens the run's ledger entry, bridges it to promises with the effect's context and runs `use`. */
function withStore<T>(g: EngineGlobals, runId: string, use: (store: LedgerStore) => Promise<T>): unknown {
  const { T3, Effect, Schema } = g;
  return Effect.gen(function* () {
    const context = yield* Effect.context();
    const store = promiseStore(T3.store.entry(ledgerKey(runId), Schema.Unknown), Effect.runPromiseWith(context));
    return yield* Effect.tryPromise(() => use(store));
  });
}

/** A primitive's Option as its value, or null for None. */
function orNull(g: EngineGlobals, o: any): unknown {
  return g.Option.isNone(o) ? null : o.value;
}

function* nameOp(op: Extract<Op, { op: 'name' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  yield* g.T3.title(op.title);
  yield* g.T3.subject(op.subject);
  yield* g.T3.tags(op.tags);
  return undefined;
}

function* stepOp(op: Extract<Op, { op: 'step' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  return yield* g.T3.step(
    op.name,
    { returns: g.Schema.Unknown },
    g.Effect.tryPromise(() => op.run()),
  );
}

function* ownedOp(op: Extract<Op, { op: 'owned' }>, { g, runId }: EngineCtx): Generator<unknown, unknown, unknown> {
  const effect = withStore(g, runId, (store) => runOwned(store, op.guard, op.check, op.intent, op.write, op.record));
  return yield* g.T3.step(op.name, { returns: g.Schema.Unknown }, effect);
}

/** `agent.try`'s options: a turn in a thread sends only the thread; a new one its project, model, workspace and title. */
function agentOptions(op: Extract<Op, { op: 'agent' }>, g: EngineGlobals): Record<string, unknown> {
  const returns = op.kind === 'task' ? taskResultSchema(g.Schema) : switchResultSchema(g.Schema);
  const o: Record<string, unknown> = { brief: op.brief, returns, timeout: op.timeout };
  if (op.thread !== undefined) {
    o.thread = op.thread;
    return o;
  }
  put(o, 'project', op.project);
  put(o, 'model', op.model);
  put(o, 'workspace', op.workspace);
  put(o, 'title', op.title);
  return o;
}

/** `agent.try`'s result as an outcome; `threadId` is the handle's `threadId`, omitted without one. */
function agentOutcome(r: any): AgentOutcome<unknown> {
  const out: Record<string, unknown> = { outcome: r.outcome };
  put(out, 'value', r.value);
  put(out, 'reason', r.reason);
  put(out, 'thread', r.thread);
  const id = r.thread?.threadId;
  if (typeof id === 'string') out.threadId = id;
  return out as unknown as AgentOutcome<unknown>;
}

function* agentOp(op: Extract<Op, { op: 'agent' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  const r = yield* g.T3.agent.try(op.name, agentOptions(op, g));
  return agentOutcome(r);
}

function* askOp(op: Extract<Op, { op: 'ask' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  const o: Record<string, unknown> = { title: op.title, choices: op.choices };
  put(o, 'data', op.data);
  const answer = yield* g.T3.ask(op.name, o);
  return orNull(g, answer);
}

function* waitOp(op: Extract<Op, { op: 'wait' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  const signal = yield* g.T3.wait(op.name, { returns: g.Schema.Unknown, channel: op.channel, timeout: op.timeout });
  return orNull(g, signal);
}

function* prWaitOp(op: Extract<Op, { op: 'prWait' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  const pr = { project: op.project, url: op.url };
  const standing = yield* g.T3.pullRequests.wait(op.name, pr, { until: op.until, timeout: op.timeout });
  return orNull(g, standing);
}

function* sleepOp(op: Extract<Op, { op: 'sleep' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  yield* g.T3.sleep(op.name, op.duration);
  return undefined;
}

function* stopOp(op: Extract<Op, { op: 'stop' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  return yield* g.T3.stop(op.reason);
}

const PERFORM: { [K in Op['op']]: (op: Extract<Op, { op: K }>, c: EngineCtx) => Generator<unknown, unknown, unknown> } =
  {
    name: nameOp,
    step: stepOp,
    owned: ownedOp,
    agent: agentOp,
    ask: askOp,
    wait: waitOp,
    prWait: prWaitOp,
    sleep: sleepOp,
    stop: stopOp,
  };

/** Exported for its test only: one operation as the matching primitive's effect. */
export function perform(op: Op, c: EngineCtx): Generator<unknown, unknown, unknown> {
  return (PERFORM[op.op] as (op: Op, c: EngineCtx) => Generator<unknown, unknown, unknown>)(op, c);
}

/** Runs the run's generator: each operation through its primitive, its result fed back. */
export function* drive(gen: Generator<Op, RunEnd, unknown>, c: EngineCtx): Generator<unknown, RunEnd, unknown> {
  let last: unknown;
  for (;;) {
    const { value, done } = gen.next(last);
    if (done) return value;
    last = yield* perform(value, c);
  }
}

async function settleLedger(outcome: EngineEnd['outcome'], deps: Deps, store: LedgerStore): Promise<void> {
  const action = onEndAction(outcome);
  if (action === 'delete') await store.remove();
  else if (action === 'release') await releaseOnCancel(deps, store);
}

/** `onEnd`'s effect: a cancelled run releases its claim, a completed, stopped or skipped one deletes the ledger, any other end keeps it. */
export function endRun(end: EngineEnd, deps: Deps, g: EngineGlobals): unknown {
  return withStore(g, end.id, (store) => settleLedger(end.outcome, deps, store));
}
