import { runOwned } from './lib/claim.mts';
import type {
  AgentOutcome,
  Deps,
  EngineCtx,
  EngineEnd,
  EngineGlobals,
  Io,
  Ledger,
  LedgerStore,
  Op,
  RunInfo,
  RunsQuery,
  RunsReader,
  SchemaApi,
  Store,
  Waiting,
} from './lib/conductor.types.mts';
import { decodeLedger, emptyLedger, ledgerKey, onEndAction, releaseOnCancel } from './lib/ledger.mts';
import { recordKey, stateWriter, writeEnd } from './lib/run-record.mts';
import { keeperResultSchema, switchResultSchema, taskResultSchema } from './lib/result.mts';
import { RUN_STATUSES } from './lib/store.mts';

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

/** An error as the store's failure value. */
function storeFailure(error: unknown): { failed: string } {
  return { failed: error instanceof Error ? error.message : String(error) };
}

/** The workflow store over one effect context: Option values in, JSON values out, a failure as `{ failed }`. */
function promiseKeyStore(g: EngineGlobals, run: (effect: any) => Promise<any>): Store {
  const { T3, Schema } = g;
  const entry = (key: string) => T3.store.entry(key, Schema.Unknown);
  return {
    async get(key) {
      try {
        const found = fromOption(await run(entry(key).get));
        return found === null ? null : found.value;
      } catch (error) {
        return storeFailure(error);
      }
    },
    async put(key, value) {
      try {
        await run(entry(key).update(() => value));
        return null;
      } catch (error) {
        return storeFailure(error);
      }
    },
    async delete(key) {
      try {
        await run(entry(key).delete);
        return null;
      } catch (error) {
        return storeFailure(error);
      }
    },
    async update(key, fn) {
      try {
        const found = fromOption(await run(entry(key).update((prev: unknown) => fn(fromOption(prev)?.value ?? null))));
        return found === null ? null : found.value;
      } catch (error) {
        return storeFailure(error);
      }
    },
    async entries(prefix) {
      try {
        const rows = await run(T3.store.entries(prefix, Schema.Unknown));
        if (!Array.isArray(rows)) return [];
        return rows.map((row: any) => ({ key: String(row.key), value: row.value }));
      } catch (error) {
        return storeFailure(error);
      }
    },
  };
}

/** One `runs` answer as a `RunInfo`; `id` covers both the engine's and the command line's name. */
function runInfo(row: any): RunInfo {
  const info: RunInfo = {
    id: String(row.id ?? row.runId),
    key: String(row.key ?? ''),
    title: String(row.title ?? ''),
    status: String(row.status),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    startedAt: String(row.startedAt ?? ''),
  };
  if (typeof row.detail === 'string') info.detail = row.detail;
  if (typeof row.endedAt === 'string') info.endedAt = row.endedAt;
  return info;
}

/** The pages of a run list, each row once by id. */
function mergeRuns(pages: unknown[]): RunInfo[] {
  const byId = new Map<string, RunInfo>();
  for (const page of pages) {
    if (!Array.isArray(page)) continue;
    for (const row of page) {
      const info = runInfo(row);
      byId.set(info.id, info);
    }
  }
  return [...byId.values()];
}

/** One `T3.runs` filter; the primitive takes one status at a time, and no status asks for the newest runs overall. */
function runFilter(q: RunsQuery, status: string | undefined): Record<string, unknown> {
  const filter: Record<string, unknown> = { workflow: q.workflow };
  if (status !== undefined) filter.status = status;
  if (q.tag !== undefined) filter.tag = q.tag;
  if (q.keyPrefix !== undefined) filter.keyPrefix = q.keyPrefix;
  return filter;
}

/**
 * The statuses a query asks for: the given ones, or one unfiltered snapshot beside every known status, so a run moving
 * between statuses is still seen and an old unfinished run cannot drop out of the 500 newest.
 */
function queryStatuses(q: RunsQuery): (string | undefined)[] {
  return q.statuses.length === 0 ? [undefined, ...RUN_STATUSES] : q.statuses;
}

/** The promise run list over one effect context: one call per status, merged. */
function promiseRuns(g: EngineGlobals, run: (effect: any) => Promise<any>): RunsReader {
  return async (q) => {
    const pages = await Promise.all(queryStatuses(q).map((status) => run(g.T3.runs(runFilter(q, status)))));
    return mergeRuns(pages);
  };
}

/** Runs `use` with the step's context: a store and a run list, both bound to this run. */
function withIo<T>(g: EngineGlobals, use: (io: Io) => Promise<T>): unknown {
  const { Effect } = g;
  return Effect.gen(function* () {
    const context = yield* Effect.context();
    const run = Effect.runPromiseWith(context);
    return yield* Effect.tryPromise(() => use({ store: promiseKeyStore(g, run), runs: promiseRuns(g, run) }));
  });
}

/** A store answer that is a failure throws, for a caller with no failure variant (the ledger). */
function stored(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && 'failed' in value) {
    throw new Error(String((value as { failed: unknown }).failed));
  }
  return value;
}

/** The run's ledger over a JSON store, under `key`. */
export function ledgerStore(store: Store, key: string): LedgerStore {
  return {
    async read() {
      const value = stored(await store.get(key));
      return value === null ? null : decodeLedger(value);
    },
    async update(f) {
      return decodeLedger(
        stored(await store.update(key, (prev) => f(prev === null ? emptyLedger() : decodeLedger(prev)))),
      );
    },
    async remove() {
      stored(await store.delete(key));
    },
  };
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
  return yield* g.T3.step(op.name, { returns: g.Schema.Unknown }, withIo(g, op.run));
}

function* ownedOp(op: Extract<Op, { op: 'owned' }>, { g, runId }: EngineCtx): Generator<unknown, unknown, unknown> {
  const effect = withIo(g, (io) => {
    const state = stateWriter(io.store, runId, op.runRecord);
    return runOwned(
      ledgerStore(io.store, ledgerKey(runId)),
      op.guard,
      op.check,
      op.intent,
      op.write,
      op.record,
      state,
      io,
    );
  });
  return yield* g.T3.step(op.name, { returns: g.Schema.Unknown }, effect);
}

/** `step.try`'s answer as the helper's: the value, or the failure as data. */
function tried(result: any): { failed: string } | { value: unknown } {
  return result?.outcome === 'failed'
    ? { failed: String(result.reason ?? 'the step failed') }
    : { value: result?.value };
}

function* withinOp(op: Extract<Op, { op: 'within' }>, c: EngineCtx): Generator<unknown, unknown, unknown> {
  const body = c.g.Effect.gen(() => drive(op.body(), c));
  return yield* c.g.T3.within(op.pool, { limit: 1 }, body);
}

function* startOp(op: Extract<Op, { op: 'start' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  // `start` takes a definition; a bare name starts the newest registered version.
  const start = g.T3.start({ name: op.workflow }, op.payload, { key: op.key, subject: op.subject });
  const r = tried(yield* g.T3.step.try(op.name, { returns: g.Schema.Unknown }, start));
  if ('failed' in r) return r;
  const value = r.value as { runId?: unknown } | undefined;
  if (typeof value?.runId !== 'string' || value.runId === '') return { failed: 'start returned no run id' };
  return { runId: value.runId };
}

/** The `runs` effect: one call per status, merged into the fields `RunInfo` keeps. */
function runsEffect(g: EngineGlobals, op: Extract<Op, { op: 'runs' }>): unknown {
  return g.Effect.gen(function* () {
    const pages: unknown[] = [];
    for (const status of queryStatuses(op)) pages.push(yield* g.T3.runs(runFilter(op, status)));
    return mergeRuns(pages);
  });
}

function* runsOp(op: Extract<Op, { op: 'runs' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  const r = tried(yield* g.T3.step.try(op.name, { returns: g.Schema.Unknown }, runsEffect(g, op)));
  return 'failed' in r ? r : (r.value as RunInfo[]);
}

function* cancelOp(op: Extract<Op, { op: 'cancel' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  const cancel = g.T3.cancel(op.runId, op.reason);
  const r = tried(yield* g.T3.step.try(op.name, { returns: g.Schema.Unknown }, cancel));
  return 'failed' in r ? r : true;
}

function* signalOp(op: Extract<Op, { op: 'signal' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  const signal = g.T3.signal({ workflow: op.workflow, channel: op.channel }, op.value);
  const r = tried(yield* g.T3.step.try(op.name, { returns: g.Schema.Unknown }, signal));
  return 'failed' in r ? r : null;
}

function* skipOp(op: Extract<Op, { op: 'skip' }>, { g }: EngineCtx): Generator<unknown, unknown, unknown> {
  return yield* g.T3.skip(op.reason);
}

/** The `returns` schema of each kind of agent turn: the turn's answer, validated by the engine. */
const RETURNS: Record<Extract<Op, { op: 'agent' }>['kind'], (S: SchemaApi) => unknown> = {
  task: taskResultSchema,
  switch: switchResultSchema,
  keeper: keeperResultSchema,
};

/** `agent.try`'s options: a turn in a thread sends only the thread; a new one its project, model, workspace and title. */
function agentOptions(op: Extract<Op, { op: 'agent' }>, g: EngineGlobals): Record<string, unknown> {
  const returns = RETURNS[op.kind](g.Schema);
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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A store answer that is a failure throws, since a wait's mark must land. */
function storedDone(value: unknown): void {
  if (isObject(value) && typeof value.failed === 'string') throw new Error(value.failed);
}

/**
 * The mark a new mark replaces: none when there is no mark, this mark's own `before` on a retry, an abandoned
 * restart hold's own `before` so the stale hold is not carried over, otherwise the current mark.
 */
function replacedMark(prior: unknown, name: string): unknown {
  if (!isObject(prior)) return prior;
  if (prior.wait === name) return prior.before;
  if (typeof prior.wait === 'string' && prior.wait.startsWith('hold-restart-')) return prior.before;
  return prior;
}

/** The record with its new mark: this wait, the mark it replaced, or that mark's own `before` on a retry. */
function nextMark(prev: Record<string, unknown>, name: string, waiting: Waiting): Record<string, unknown> {
  const before = replacedMark(prev.waiting, name);
  const mark: Record<string, unknown> = { ...waiting, wait: name };
  if (isObject(before)) mark.before = before;
  return { ...prev, waiting: mark };
}

/** The record after unmarking `name`: its replaced mark is put back, or none; another wait's mark is left alone. */
function afterUnmark(prev: Record<string, unknown>, name: string): Record<string, unknown> {
  const prior = prev.waiting;
  if (!isObject(prior) || prior.wait !== name) return prev;
  const next: Record<string, unknown> = { ...prev };
  if (isObject(prior.before)) next.waiting = prior.before;
  else delete next.waiting;
  return next;
}

/** Marks the record in one atomic update, or fails when the record is missing or the store refuses. */
async function recordMark(io: Io, runId: string, name: string, waiting: Waiting): Promise<null> {
  const written = await io.store.update(recordKey(runId), (prev) => {
    if (!isObject(prev)) throw new Error(`the run record ${runId} is missing`);
    return nextMark(prev, name, waiting);
  });
  storedDone(written);
  return null;
}

/** Unmarks the record in one atomic update, or fails when the record is missing or the store refuses. */
async function recordUnmark(io: Io, runId: string, name: string): Promise<null> {
  const written = await io.store.update(recordKey(runId), (prev) => {
    if (!isObject(prev)) throw new Error(`the run record ${runId} is missing`);
    return afterUnmark(prev, name);
  });
  storedDone(written);
  return null;
}

/**
 * Marks the run's record with the wait it is in, or clears it, in its own recorded step (`<wait name>-mark` or
 * `<wait name>-unmark`). The write is required: a wait without a marker, and a marker a failed clear could leave
 * behind, both lie to the tick, so a failed write throws and the engine retries. A replay returns the recorded result
 * and writes nothing.
 */
function* markWaiting(
  g: EngineGlobals,
  runId: string,
  name: string,
  waiting: Waiting,
  step: 'mark' | 'unmark',
): Generator<unknown, void, unknown> {
  const use = (io: Io): Promise<null> =>
    step === 'mark' ? recordMark(io, runId, name, waiting) : recordUnmark(io, runId, name);
  yield* g.T3.step(`${name}-${step}`, { returns: g.Schema.Unknown }, withIo(g, use));
}

function* waitOp(op: Extract<Op, { op: 'wait' }>, { g, runId }: EngineCtx): Generator<unknown, unknown, unknown> {
  if (op.waiting !== undefined) yield* markWaiting(g, runId, op.name, op.waiting, 'mark');
  const signal = yield* g.T3.wait(op.name, { returns: g.Schema.Unknown, channel: op.channel, timeout: op.timeout });
  if (op.waiting !== undefined) yield* markWaiting(g, runId, op.name, op.waiting, 'unmark');
  return orNull(g, signal);
}

function* prWaitOp(op: Extract<Op, { op: 'prWait' }>, { g, runId }: EngineCtx): Generator<unknown, unknown, unknown> {
  if (op.waiting !== undefined) yield* markWaiting(g, runId, op.name, op.waiting, 'mark');
  const pr = { project: op.project, url: op.url };
  const standing = yield* g.T3.pullRequests.wait(op.name, pr, { until: op.until, timeout: op.timeout });
  if (op.waiting !== undefined) yield* markWaiting(g, runId, op.name, op.waiting, 'unmark');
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
    skip: skipOp,
    within: withinOp,
    start: startOp,
    runs: runsOp,
    cancel: cancelOp,
    signal: signalOp,
  };

/** Exported for its test only: one operation as the matching primitive's effect. */
export function perform(op: Op, c: EngineCtx): Generator<unknown, unknown, unknown> {
  return (PERFORM[op.op] as (op: Op, c: EngineCtx) => Generator<unknown, unknown, unknown>)(op, c);
}

/** Runs the run's generator: each operation through its primitive, its result fed back. */
export function* drive<T>(gen: Generator<Op, T, unknown>, c: EngineCtx): Generator<unknown, T, unknown> {
  let last: unknown;
  for (;;) {
    const { value, done } = gen.next(last);
    if (done) return value;
    last = yield* perform(value, c);
  }
}

/** The asynchronous onEnd callback, independent of the run's (or a tick's) lock. */
export async function finishRun(end: EngineEnd, deps: Deps, records: Store): Promise<void> {
  await writeEnd(records, end.id, end.outcome);
  const store = ledgerStore(records, ledgerKey(end.id));
  const action = onEndAction(end.outcome);
  if (action === 'delete') await store.remove();
  else if (action === 'release') await releaseOnCancel(deps, store, records, end.id, end.reason);
}

/** `onEnd`'s effect: the run's record takes the end before the ledger goes; a record that does not take it keeps the ledger. */
export function endRun(end: EngineEnd, deps: Deps, g: EngineGlobals): unknown {
  return withIo(g, (io) => finishRun(end, deps, io.store));
}
