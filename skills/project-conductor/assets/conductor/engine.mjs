// Generated from modules/execution/src/conductor/engine.mts by scripts/build.mts. Do not edit.
import { keeperResultSchema, smokeResultSchema } from './lib/result.mjs';
import { RUN_STATUSES } from './lib/store.mjs';

/** The host globals; read only inside functions the engine calls. */
export function host() {
  return globalThis;
}

export function ctx(runId) {
  return { runId, g: host() };
}

/** Sets `key` on `o` unless `value` is undefined. */
function put(o, key, value) {
  if (value !== undefined) o[key] = value;
}

/** A store Option (T3 0.1.15: `{_tag: 'Some', value}` or `{_tag: 'None'}`) as `{value}` or null; throws on another shape. */
function fromOption(o) {
  if (o?._tag === 'None') return null;
  if (o?._tag === 'Some') return { value: o.value };
  throw new Error('the store did not answer with an Option');
}

/** An error as the store's failure value. */
function storeFailure(error) {
  return { failed: error instanceof Error ? error.message : String(error) };
}

/** The workflow store over one effect context: Option values in, JSON values out, a failure as `{ failed }`. */
function promiseKeyStore(g, run) {
  const { T3, Schema } = g;
  const entry = (key) => T3.store.entry(key, Schema.Unknown);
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
        const found = fromOption(await run(entry(key).update((prev) => fn(fromOption(prev)?.value ?? null))));
        return found === null ? null : found.value;
      } catch (error) {
        return storeFailure(error);
      }
    },
    async entries(prefix) {
      try {
        const rows = await run(T3.store.entries(prefix, Schema.Unknown));
        if (!Array.isArray(rows)) return [];
        return rows.map((row) => ({ key: String(row.key), value: row.value }));
      } catch (error) {
        return storeFailure(error);
      }
    },
  };
}

/** One `runs` answer as a `RunInfo`; `id` covers both the engine's and the command line's name. */
function runInfo(row) {
  const info = {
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
function mergeRuns(pages) {
  const byId = new Map();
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
function runFilter(q, status) {
  const filter = { workflow: q.workflow };
  if (status !== undefined) filter.status = status;
  if (q.tag !== undefined) filter.tag = q.tag;
  if (q.keyPrefix !== undefined) filter.keyPrefix = q.keyPrefix;
  return filter;
}

/**
 * The statuses a query asks for: the given ones, or one unfiltered snapshot beside every known status, so a run moving
 * between statuses is still seen and an old unfinished run cannot drop out of the 500 newest.
 */
function queryStatuses(q) {
  return q.statuses.length === 0 ? [undefined, ...RUN_STATUSES] : q.statuses;
}

/** The promise run list over one effect context: one call per status, merged. */
function promiseRuns(g, run) {
  return async (q) => {
    const pages = await Promise.all(queryStatuses(q).map((status) => run(g.T3.runs(runFilter(q, status)))));
    return mergeRuns(pages);
  };
}

/** Runs `use` with the step's context: a store and a run list, both bound to this run. */
function withIo(g, use) {
  const { Effect } = g;
  return Effect.gen(function* () {
    const context = yield* Effect.context();
    const run = Effect.runPromiseWith(context);
    return yield* Effect.tryPromise(() => use({ store: promiseKeyStore(g, run), runs: promiseRuns(g, run) }));
  });
}

function* nameOp(op, { g }) {
  yield* g.T3.title(op.title);
  yield* g.T3.subject(op.subject);
  yield* g.T3.tags(op.tags);
  return undefined;
}

function* stepOp(op, { g }) {
  return yield* g.T3.step(op.name, { returns: g.Schema.Unknown }, withIo(g, op.run));
}

/** `step.try`'s answer as the helper's: the value, or the failure as data. */
function tried(result) {
  return result?.outcome === 'failed'
    ? { failed: String(result.reason ?? 'the step failed') }
    : { value: result?.value };
}

function* withinOp(op, c) {
  const body = c.g.Effect.gen(() => drive(op.body(), c));
  return yield* c.g.T3.within(op.pool, { limit: 1 }, body);
}

function* startOp(op, { g }) {
  // `start` takes a definition; a bare name starts the newest registered version.
  const start = g.T3.start({ name: op.workflow }, op.payload, { key: op.key, subject: op.subject });
  const r = tried(yield* g.T3.step.try(op.name, { returns: g.Schema.Unknown }, start));
  if ('failed' in r) return r;
  const value = r.value;
  if (typeof value?.runId !== 'string' || value.runId === '') return { failed: 'start returned no run id' };
  return { runId: value.runId };
}

function* skipOp(op, { g }) {
  return yield* g.T3.skip(op.reason);
}

/** The `returns` schema of each kind of agent turn: the turn's answer, validated by the engine. */
const RETURNS = {
  keeper: keeperResultSchema,
  smoke: smokeResultSchema,
};

/** `agent.try`'s options: a turn in a thread sends only the thread; a new one its project, model, workspace and title. */
function agentOptions(op, g) {
  const returns = RETURNS[op.kind](g.Schema);
  const o = { brief: op.brief, returns, timeout: op.timeout };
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
function agentOutcome(r) {
  const out = { outcome: r.outcome };
  put(out, 'value', r.value);
  put(out, 'reason', r.reason);
  put(out, 'thread', r.thread);
  const id = r.thread?.threadId;
  if (typeof id === 'string') out.threadId = id;
  return out;
}

function* agentOp(op, { g }) {
  const r = yield* g.T3.agent.try(op.name, agentOptions(op, g));
  return agentOutcome(r);
}

function* sleepOp(op, { g }) {
  yield* g.T3.sleep(op.name, op.duration);
  return undefined;
}

function* stopOp(op, { g }) {
  return yield* g.T3.stop(op.reason);
}

const PERFORM = {
  name: nameOp,
  step: stepOp,
  agent: agentOp,
  sleep: sleepOp,
  stop: stopOp,
  skip: skipOp,
  within: withinOp,
  start: startOp,
};

/** Exported for its test only: one operation as the matching primitive's effect. */
export function perform(op, c) {
  return PERFORM[op.op](op, c);
}

/** Runs the run's generator: each operation through its primitive, its result fed back. */
export function* drive(gen, c) {
  let last;
  for (;;) {
    const { value, done } = gen.next(last);
    if (done) return value;
    last = yield* perform(value, c);
  }
}
