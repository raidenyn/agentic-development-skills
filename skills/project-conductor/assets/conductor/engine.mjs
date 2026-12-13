// Generated from src/conductor/engine.mts by scripts/build.mts. Do not edit.
import { runOwned } from './lib/claim.mjs';
import { decodeLedger, emptyLedger, ledgerKey, onEndAction, releaseOnCancel } from './lib/ledger.mjs';
import { switchResultSchema, taskResultSchema } from './lib/result.mjs';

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
  throw new Error('the ledger store did not answer with an Option');
}

/** The run's ledger in its store entry; `run` runs an engine effect as a promise. */
export function promiseStore(entry, run) {
  const ledgerOf = (o) => {
    const found = fromOption(o);
    return found === null ? emptyLedger() : decodeLedger(found.value);
  };
  return {
    async read() {
      const found = fromOption(await run(entry.get));
      return found === null ? null : decodeLedger(found.value);
    },
    async update(f) {
      const stored = fromOption(await run(entry.update((prev) => f(ledgerOf(prev)))));
      if (stored === null) throw new Error('the ledger update stored nothing');
      return stored.value;
    },
    async remove() {
      await run(entry.delete);
    },
  };
}

/** An effect that opens the run's ledger entry, bridges it to promises with the effect's context and runs `use`. */
function withStore(g, runId, use) {
  const { T3, Effect, Schema } = g;
  return Effect.gen(function* () {
    const context = yield* Effect.context();
    const store = promiseStore(T3.store.entry(ledgerKey(runId), Schema.Unknown), Effect.runPromiseWith(context));
    return yield* Effect.tryPromise(() => use(store));
  });
}

/** A primitive's Option as its value, or null for None. */
function orNull(g, o) {
  return g.Option.isNone(o) ? null : o.value;
}

function* nameOp(op, { g }) {
  yield* g.T3.title(op.title);
  yield* g.T3.subject(op.subject);
  yield* g.T3.tags(op.tags);
  return undefined;
}

function* stepOp(op, { g }) {
  return yield* g.T3.step(
    op.name,
    { returns: g.Schema.Unknown },
    g.Effect.tryPromise(() => op.run()),
  );
}

function* ownedOp(op, { g, runId }) {
  const effect = withStore(g, runId, (store) => runOwned(store, op.guard, op.check, op.intent, op.write, op.record));
  return yield* g.T3.step(op.name, { returns: g.Schema.Unknown }, effect);
}

/** `agent.try`'s options: a turn in a thread sends only the thread; a new one its project, model, workspace and title. */
function agentOptions(op, g) {
  const returns = op.kind === 'task' ? taskResultSchema(g.Schema) : switchResultSchema(g.Schema);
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

function* askOp(op, { g }) {
  const o = { title: op.title, choices: op.choices };
  put(o, 'data', op.data);
  const answer = yield* g.T3.ask(op.name, o);
  return orNull(g, answer);
}

function* waitOp(op, { g }) {
  const signal = yield* g.T3.wait(op.name, { returns: g.Schema.Unknown, channel: op.channel, timeout: op.timeout });
  return orNull(g, signal);
}

function* prWaitOp(op, { g }) {
  const pr = { project: op.project, url: op.url };
  const standing = yield* g.T3.pullRequests.wait(op.name, pr, { until: op.until, timeout: op.timeout });
  return orNull(g, standing);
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
  owned: ownedOp,
  agent: agentOp,
  ask: askOp,
  wait: waitOp,
  prWait: prWaitOp,
  sleep: sleepOp,
  stop: stopOp,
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

async function settleLedger(outcome, deps, store) {
  const action = onEndAction(outcome);
  if (action === 'delete') await store.remove();
  else if (action === 'release') await releaseOnCancel(deps, store);
}

/** `onEnd`'s effect: a cancelled run releases its claim, a completed, stopped or skipped one deletes the ledger, any other end keeps it. */
export function endRun(end, deps, g) {
  return withStore(g, end.id, (store) => settleLedger(end.outcome, deps, store));
}
