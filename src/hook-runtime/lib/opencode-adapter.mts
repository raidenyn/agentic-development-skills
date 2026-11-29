// OpenCode 2.4.1 adapter (design D2 tool kinds, D3 event mapping, child lifecycle, superseded
// results and notice channels, D5 turn-end queue). A V2 plugin `{id, setup(ctx)}`: tool hooks
// `execute.before`/`execute.after`, session hooks `prompt`/`context`, and the event stream. Handlers
// are loaded once at setup and run in workers under the supervisor (runtime.mjs, supervisor.mjs).
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { capabilityNotice, HOST_CAPABILITIES } from './capabilities.mts';
import { readHarnessConfig } from '../../shared/lib/config.mts';
import {
  CALLBACK_MS,
  errText,
  eventDeadlines,
  HOST,
  isId,
  isObject,
  JOIN,
  LOOKUP_MS,
  STREAMED,
  toToolEvent,
  unique,
} from './opencode-event.mts';
import { createIdentity } from './opencode-identity.mts';
import { callBounded, createRecords, detached } from './opencode-records.mts';
import { createRuntime, failureNotice, loadHandlers, writeTrace } from './runtime.mts';
import { createState, markFile, markPath, supplyParent } from './opencode-state.mts';
import { showToplevel } from '../../shared/lib/state.mts';
import type { DispatchResult, EventPayload, HarnessEvent } from '../../shared/lib/handler.types.mts';
import type {
  Bounded,
  Gate,
  Host,
  HostObject,
  Out,
  PluginOptions,
  PluginRuntime,
  Received,
  Slot,
  SlotEntry,
  Who,
} from './opencode.types.mts';

export { eventDeadlines, HOST, toToolEvent } from './opencode-event.mts';
export type { PluginOptions } from './opencode.types.mts';
export const PLUGIN_ID = 'agent-harness-hook-runtime';
export const DISPOSE_MS = 1000;

function findRepoRoot(ctx: HostObject): string {
  const dir = [ctx?.location?.directory, ctx?.directory, ctx?.worktree].find(isId) ?? process.cwd();
  return showToplevel(dir) ?? dir;
}

async function defaultRuntime({ repoRoot, host }: { repoRoot: string; host: string }): Promise<PluginRuntime> {
  const { handlers, problems } = await loadHandlers(repoRoot);
  // Load problems are reported once per session.start, not on every event.
  return { ...createRuntime({ repoRoot, host, handlers }), problems };
}

export function createOpencodePlugin({
  runtimeFactory = defaultRuntime,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  capabilities = HOST_CAPABILITIES,
  now = Date.now,
}: PluginOptions = {}): { id: string; setup: (ctx: HostObject) => Promise<() => Promise<void>> } {
  return {
    id: PLUGIN_ID,
    setup: (ctx: HostObject) => setup(ctx, { runtimeFactory, setTimer, clearTimer, capabilities, now }),
  };
}

// The environment setup resolves once: the host's ctx, the repo and host folders, the runtime,
// the loaded handlers, the configuration deadlines and the injected clock.
async function createHost(
  ctx: HostObject,
  { runtimeFactory, setTimer, clearTimer, capabilities, now }: Required<PluginOptions>,
): Promise<Host> {
  const repoRoot = findRepoRoot(ctx);
  // The folder OpenCode set this instance up for (design D2), never `ctx.worktree`, which is the
  // checkout root. Without one this instance serves every session, as before.
  const hostDir = [ctx?.location?.directory, ctx?.directory].find(isId) ?? null;
  let runtime: PluginRuntime;
  try {
    runtime = await runtimeFactory({ repoRoot, host: HOST });
  } catch (err) {
    runtime = {
      handlers: [],
      problems: [failureNotice('hook-runtime', 'setup', errText(err))],
      dispatch: async () => ({ notices: [] }) as unknown as DispatchResult,
    };
  }
  const handlers = Array.isArray(runtime.handlers) ? runtime.handlers : [];
  const handlersLoadedAt = now();
  let deadlines: Record<string, unknown> = {};
  try {
    const d = (readHarnessConfig(repoRoot)['hook-runtime'] as HostObject)?.deadlines;
    if (isObject(d)) deadlines = d;
  } catch {}
  return {
    ctx,
    repoRoot,
    hostDir,
    runtime,
    handlers,
    handlersLoadedAt,
    capabilities,
    deadlines,
    setTimer,
    clearTimer,
    now,
  };
}

async function setup(ctx: HostObject, options: Required<PluginOptions>): Promise<() => Promise<void>> {
  const host = await createHost(ctx, options);
  const { repoRoot, runtime, handlers, handlersLoadedAt, capabilities, deadlines, now } = host;
  const state = createState();
  const {
    identityValues,
    identityGen,
    parents,
    lifecycle,
    generations,
    slots,
    started,
    pending,
    compacted,
    hooked,
    unwritten,
    markWrites,
    staleMarks,
    prefixes,
  } = state;
  const records = createRecords(host, state);
  const identity = createIdentity(host, state, records);
  // A native edit's relative path is relative to the session folder: the folder below the repo root.
  // Real paths, so a symlinked prefix cannot break the comparison; empty when it is the root or not
  // below it. A worktree-only host uses each session's record folder instead (looked up per call).
  const real = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  };
  const prefixOf = (folder: string): string => {
    let prefix = prefixes.get(folder);
    if (prefix === undefined) {
      const rel = relative(real(host.repoRoot), real(folder));
      prefix = rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? rel : '';
      prefixes.set(folder, prefix);
    }
    return prefix;
  };

  const background = (sid: string): number => {
    let n = 0;
    for (const [child, parent] of parents) if (parent === sid && lifecycle.get(child) === 'running') n++;
    return n;
  };

  function queueSystem(sid: string, ...texts: unknown[]): void {
    const list = pending.get(sid) ?? [];
    for (const t of unique(texts)) if (!list.includes(t)) list.push(t);
    if (list.length) pending.set(sid, list);
  }

  function flush(sid: string, input: HostObject): void {
    const list = pending.get(sid);
    pending.delete(sid);
    if (!list?.length) return;
    const items = list.map((text) => ({ type: 'text', text }));
    if (Array.isArray(input.system)) input.system.push(...items);
    else input.system = items;
  }

  // A synthetic message is a visible effect: `within` defers the host call by one microtask, so the
  // ownership check lives inside the callback, immediately before the call, and reports whether
  // anything was sent. Nothing is sent for a session another instance owns.
  async function sendSynthetic(
    sid: string,
    text: string,
    resume: boolean,
  ): Promise<{ r: Bounded<HostObject>; sent: boolean }> {
    let sent = false;
    const r = await records.within(() => {
      if (identity.foreignNow(sid)) return undefined;
      sent = true;
      return ctx.session.synthetic({ sessionID: sid, text, resume });
    }, CALLBACK_MS);
    return { r, sent };
  }

  // `received` is {receivedAt, hostCreatedAt?} for the trace line; receipt defaults to the start.
  // The trace is a visible effect like any other: a session that turned foreign while the handler
  // ran drops the dispatch silently (`null`), so every caller must return early on it. A dispose is
  // not a drop: a superseded turn end still has to release its result.
  async function run(
    sid: string,
    event: EventPayload,
    who: Who,
    startedAt: number = now(),
    received: Received = {},
  ): Promise<Out | null> {
    const { workDeadline, hostDeadline } = eventDeadlines(handlers, event, startedAt, deadlines);
    // The arms of this event: a dispatch-level crash after an arm still denies instead of failing open.
    const armed = new Map<string, string>();
    let out: Out;
    try {
      const merged = await runtime.dispatch(event, {
        sessionId: who.sessionId,
        agentId: who.agentId,
        workDeadline,
        hostDeadline,
        onArm: (handler, text) => {
          if (text === null) armed.delete(handler);
          else armed.set(handler, text);
        },
      });
      out = { ...merged, notices: Array.isArray(merged?.notices) ? merged.notices : [] };
    } catch (err) {
      const names = [...armed.keys()].sort();
      const text = names.map((name) => armed.get(name)).join(JOIN);
      out = text
        ? { notices: [], deny: `${text}${JOIN}hook-runtime failed on ${event.type}: ${errText(err)}` }
        : { notices: [failureNotice('hook-runtime', event.type, errText(err))] };
    }
    if (identity.foreignNow(sid)) return null;
    const trace: Record<string, unknown> = {
      event: event.type,
      processStart: performance.timeOrigin,
      receivedAt: received.receivedAt ?? startedAt,
      handlersLoadedAt,
      settledAt: now(),
      outcomes: out.outcomes ?? {},
    };
    if (typeof received.hostCreatedAt === 'number') trace.hostCreatedAt = received.hostCreatedAt;
    writeTrace(repoRoot, trace);
    return out;
  }

  // A mark write never throws into a hook: a deny must still reach the host even if the state
  // folder is unwritable. A successful write under the real identity removes the mark an earlier
  // provisional identity left behind, unless it is that same path: a correction that resolves to
  // (sid, 'main') again must keep the mark it just wrote. Every path and file operation stays inside
  // the guard.
  function writeMark(sid: string, who: Who): void {
    if (!compacted.has(sid)) return;
    try {
      writeFileSync(markFile(host, who), String(now()));
      const stale = staleMarks.get(sid);
      if (stale === undefined || stale === markPath(host, who)) return;
      rmSync(stale, { force: true });
      staleMarks.delete(sid);
    } catch {}
  }
  // An undecided mark stays in memory (`unwritten`) and is persisted by the first accepted path
  // (a hook, an event, an execution start, a turn end or `setMark`). Every caller shares one write
  // per session, so the mark is written exactly once no matter how many accepted paths arrive. The
  // identity lookup here is not bounded by a caller's allowance: a caller only races its own wait,
  // so a hook that runs out of its budget cannot lose the mark, and a later accepted path never
  // repeats the write. Nothing is written after a dispose, and a failed write never rejects.
  function persistDeferredMark(sid: string, deadline?: number): Promise<void> {
    let write = markWrites.get(sid);
    if (!write) {
      if (!unwritten.has(sid)) return Promise.resolve();
      write = (async () => {
        try {
          const who = await identity.identity(sid);
          if (state.disposed) return;
          // Another instance owns the session now: write nothing, and drop every mark it held.
          if (identity.foreignNow(sid)) {
            unwritten.delete(sid);
            compacted.delete(sid);
            staleMarks.delete(sid);
            return;
          }
          writeMark(sid, who);
          unwritten.delete(sid);
        } finally {
          markWrites.delete(sid);
        }
      })().catch(() => {});
      markWrites.set(sid, write);
    }
    return records.waitFor(write, deadline).then(() => undefined);
  }
  async function setMark(sid: string): Promise<void> {
    compacted.add(sid);
    const o = await identity.owns(sid, { retry: true });
    if (state.disposed) return;
    if (o === 'foreign') {
      compacted.delete(sid);
      unwritten.delete(sid);
      return;
    }
    if (o === 'undecided') {
      unwritten.add(sid);
      return;
    }
    // Own: persist through the one path, joining a deferred write that is already in flight.
    unwritten.add(sid);
    await persistDeferredMark(sid);
  }
  // `persistedOnly`: a mark set in this instance waits for the context hook. A mark left under an
  // earlier provisional identity is consumed and removed too, unless it is this same path. `gen` is
  // the identity generation the caller resolved: when the identity was corrected since, the mark is
  // left for the corrected identity's next accepted path instead of being consumed under the stale
  // one. A blocked mark store never throws and never skips a startup or a context flush: on any
  // error the in-memory answer stands.
  function takeMark(
    sid: string,
    who: Who,
    { persistedOnly = false, gen }: { persistedOnly?: boolean; gen?: number } = {},
  ): boolean {
    if (gen !== undefined && (identityGen.get(sid) ?? 0) !== gen) return false;
    if (persistedOnly && compacted.has(sid)) return false;
    const marked = compacted.delete(sid);
    try {
      const own = markPath(host, who);
      const stale = staleMarks.get(sid);
      let found = marked;
      if (existsSync(own)) {
        found = true;
        rmSync(own, { force: true });
      }
      if (stale !== undefined && stale !== own) {
        if (existsSync(stale)) {
          found = true;
          rmSync(stale, { force: true });
        }
        staleMarks.delete(sid);
      }
      return found;
    } catch {
      return marked;
    }
  }

  async function sessionStart(sid: string, who: Who, afterCompact: boolean): Promise<void> {
    const merged = await run(sid, { type: 'session.start', host: HOST, afterCompact }, who);
    if (!merged) return; // the session turned foreign during the dispatch: nothing is queued
    // A seed can land after `run`'s check and before this caller resumes: queue nothing for a
    // session another instance owns.
    if (identity.foreignNow(sid)) return;
    const problems = Array.isArray(runtime.problems) ? runtime.problems : [];
    queueSystem(sid, merged.context, merged.notices, problems, capabilityNotice(HOST, handlers, capabilities));
  }

  // session.start runs once per session id, from the first accepted path: a hook that passed the
  // gate, an event whose ownership answer was already `own`, or a retry read that answered `own`. A
  // caller passes the real identity it resolved so the startup context reaches that caller's first
  // context hook; when it does not, the full walk decides. A caller-local fallback identity never
  // reaches here: it may dispatch its own handler but must not start a session or touch the
  // compaction mark. A dispose during the identity wait suppresses the dispatch.
  function ensureStarted(sid: string, who?: Who, gen?: number): Promise<void> {
    let p = started.get(sid);
    if (!p) {
      p = (async () => {
        // Read the generation before the identity wait for the same reason as `begin`: a correction
        // during the wait makes the awaited identity stale, and a late read would hide it.
        const at = gen ?? identityGen.get(sid) ?? 0;
        const resolved = who ?? (await identity.identityWithin(sid));
        if (state.disposed || identity.foreignNow(sid)) return;
        // A caller's identity generation is passed through so a corrected identity does not consume
        // the mark here.
        await sessionStart(sid, resolved, takeMark(sid, resolved, { persistedOnly: true, gen: at }));
      })().catch(() => {});
      started.set(sid, p);
    }
    return p;
  }

  // The single ownership gate (design D3): decide, resolve the real identity, then start, then return
  // it. A hook is rejected only as `foreign`; an event must be `own`. `null` means nothing is
  // dispatched, including when any wait outlasted a dispose (disposal is final) or when the session
  // turned foreign while an await ran (a seed or another event decided it). A hook's allowance bounds
  // its ownership and identity lookups only, never a startup dispatch or an identity that is already
  // settled. When the identity is still in flight at the deadline the caller gets a local
  // `{sessionId, agentId: 'main'}` fallback to dispatch its own handler only: no session start and no
  // compaction mark read/write happens with it.
  async function begin(sid: string, from: 'hook' | 'event'): Promise<Gate | null> {
    const deadline = from === 'hook' ? now() + LOOKUP_MS : undefined;
    const o = from === 'hook' ? await identity.owns(sid, { deadline }) : await identity.owns(sid, { retry: true });
    if (state.disposed || identity.foreignNow(sid)) return null;
    if (from === 'hook' ? o === 'foreign' : o !== 'own') return null;
    // The generation is read when the wait starts, not when it ends: a correction that lands after
    // the walk returned a provisional identity but before this caller resumes bumps the counter, and
    // a later read would pair that stale identity with the fresh generation. A correction always
    // drops the cached identity, so an identity resolved after it is covered by the fresh generation.
    const gen = identityGen.get(sid) ?? 0;
    // A settled real identity is used even when the caller's remaining budget is zero.
    const settled = identityValues.get(sid);
    const known = settled ? { value: settled } : await records.waitFor(identity.identity(sid), deadline);
    if (state.disposed || identity.foreignNow(sid)) return null;
    if (!('value' in known)) return { who: { sessionId: sid, agentId: 'main' }, real: false };
    const who = known.value;
    await persistDeferredMark(sid, deadline);
    if (state.disposed || identity.foreignNow(sid)) return null;
    // A real identity lets this caller start the session. Await it so the first context hook carries
    // the startup text; only the lookups above are bounded by the allowance.
    await ensureStarted(sid, who, gen);
    if (state.disposed || identity.foreignNow(sid)) return null;
    return { who, real: true, gen };
  }

  // Detached turn ends: one in flight per session, a FIFO behind it, every entry runs.
  function enqueueTurnEnd(sid: string, received: Received): void {
    let slot = slots.get(sid);
    if (!slot) {
      slot = { busy: false, queue: [] };
      slots.set(sid, slot);
    }
    slot.queue.push({ generation: generations.get(sid) ?? 0, received });
    if (!slot.busy) detached(drain(sid, slot));
  }

  async function drain(sid: string, slot: Slot): Promise<void> {
    slot.busy = true;
    try {
      while (slot.queue.length && !state.disposed) {
        const entry = slot.queue.shift() as SlotEntry;
        try {
          await turnEnd(sid, entry, slot);
        } catch {}
      }
    } finally {
      slot.busy = false;
    }
  }

  async function turnEnd(sid: string, entry: SlotEntry, slot: Slot): Promise<void> {
    const gate = await begin(sid, 'event');
    if (!gate || state.disposed) return;
    // A session that turned foreign while `begin` awaited must not dispatch its turn end: no trace
    // line, no state write, no synthetic message.
    if (identity.foreignNow(sid)) return;
    const who = gate.who;
    const event: EventPayload = { type: 'turn.end', host: HOST, background: background(sid) };
    // The run owns the post-dispatch ownership check: the session can also turn foreign while the
    // handler runs, and then its result is dropped with no trace line and no delivery at all.
    const merged = await run(sid, event, who, now(), entry.received); // the budget starts at dequeue
    if (!merged) return;
    // A newer session.execution.started supersedes this result: not delivered as a block, its
    // release is called, and its stale text may still be shown as a notice.
    const superseded = state.disposed || (generations.get(sid) ?? 0) !== entry.generation;
    if (superseded) {
      // A session that turned foreign after `run`'s check sends its stale notice to nobody: drop it
      // without release (accepted).
      if (identity.foreignNow(sid)) return;
      // The newest superseded result is shown as a notice: only with no later turn end queued.
      const stale = typeof merged.stale === 'string' ? merged.stale : '';
      if (!state.disposed && slot.queue.length === 0 && stale) {
        const { sent } = await sendSynthetic(sid, stale, false);
        if (!sent) return; // foreign at the host call: drop without release, as for a block
      }
      await callBounded(merged.release, records.within);
      return;
    }
    const text = unique([merged.block, merged.context, merged.notices]).join(JOIN);
    if (!text) return;
    let resume = typeof merged.block === 'string';
    // The root's background is checked again just before delivery.
    if (resume && event.background === 0 && background(sid) > 0) resume = false;
    // Ownership is checked again immediately before the delivery, and once more inside the deferred
    // host call itself: a seed can land after `run`'s check and before the caller resumes.
    if (identity.foreignNow(sid)) return;
    const { r, sent } = await sendSynthetic(sid, text, resume);
    if (!sent) return; // the session turned foreign at the host call: no ack and no release
    if ('value' in r && resume) {
      await callBounded(merged.ack, records.within);
      // A release-only block has no ack: settle discards its worker callback without releasing it.
      await callBounded(merged.settle, records.within);
    } else if ('error' in r || !resume) await callBounded(merged.release, records.within); // a timeout leaves the charge
  }

  async function compact(sid: string): Promise<void> {
    const gate = await begin(sid, 'event');
    if (!gate || state.disposed) return;
    if (identity.foreignNow(sid)) return;
    const merged = await run(sid, { type: 'compact', host: HOST }, gate.who);
    if (!merged || state.disposed) return;
    // A seed can land after `run`'s check and before this caller resumes: queue nothing then.
    if (identity.foreignNow(sid)) return;
    queueSystem(sid, merged.notices);
  }

  // Applied in arrival order, synchronously, before any await.
  function onEvent(ev: HostObject): void {
    const type = ev?.type;
    const data = ev?.data;
    const sid = data?.sessionID;
    if (!isId(sid)) return;
    if (type === 'session.created') {
      // A parent supplied by the stream wins over a miss-derived provisional identity, so the next
      // walk uses it; an already known parent is kept as before.
      supplyParent(host, state, sid, data.parentID);
      records.seed(sid, data);
    }
    switch (type) {
      case 'session.execution.started':
        generations.set(sid, (generations.get(sid) ?? 0) + 1);
        lifecycle.set(sid, 'running');
        break;
      case 'session.execution.succeeded':
        lifecycle.set(sid, 'idle');
        enqueueTurnEnd(sid, {
          receivedAt: now(),
          hostCreatedAt: typeof ev.created === 'number' ? ev.created : undefined,
        });
        break;
      case 'session.execution.failed':
      case 'session.execution.interrupted':
        lifecycle.set(sid, 'idle');
        break;
      case 'session.compaction.started':
        detached(compact(sid));
        break;
      case 'session.compaction.ended':
        detached(setMark(sid));
        break;
      default:
    }
    // Only the dispatching events own the session. `session.execution.started` retries a miss and is
    // the only retry point here; a turn end or compaction starts a session only when rule 0 or a
    // cached decision already answers `own`. Streamed events and `session.created` never start one,
    // so they never start a session record lookup.
    if (type === 'session.execution.started') {
      detached(
        identity.owns(sid, { retry: true }).then(async (o) => {
          if (o !== 'own' || state.disposed) return;
          await persistDeferredMark(sid);
          if (!state.disposed) await ensureStarted(sid);
        }),
      );
    } else if (
      typeof type === 'string' &&
      type !== 'session.created' &&
      !STREAMED.test(type) &&
      identity.knownOwn(sid)
    ) {
      detached(ensureStarted(sid));
    }
  }

  // A subagent launch result marks the child running only if none of its own events was seen.
  function noteLaunch(input: HostObject): void {
    if (input.tool !== 'subagent' || input.status !== 'completed') return;
    const meta = input.result?.metadata;
    if (!isId(meta?.sessionID) || meta.status !== 'running') return;
    if (isId(input.sessionID)) supplyParent(host, state, meta.sessionID, input.sessionID);
    if (!lifecycle.has(meta.sessionID)) lifecycle.set(meta.sessionID, 'running');
  }

  // Native paths are relative to the session's folder: the instance's own folder, or (on a
  // worktree-only host) the folder from the session's record, also via a known parent. `patch`
  // metadata keeps resolving against the repo root inside `toToolEvent`.
  const toolEvent = (type: HarnessEvent, input: HostObject, sid: string): EventPayload => {
    const folder = records.sessionFolder(sid);
    return toToolEvent(type, input, repoRoot, folder ? prefixOf(folder) : '', folder ?? repoRoot);
  };

  const register = async (target: HostObject, name: string, fn: (input: HostObject) => Promise<void>) => {
    try {
      await target.hook(name, fn);
    } catch {}
  };

  await register(ctx.tool, 'execute.before', async (input) => {
    let deny: string | undefined;
    const sid = input?.sessionID;
    try {
      if (!isObject(input) || !isId(input.sessionID)) return;
      hooked.add(input.sessionID);
      if (state.disposed) return;
      const gate = await begin(input.sessionID, 'hook');
      if (!gate) return;
      const merged = await run(input.sessionID, toolEvent('tool.before', input, input.sessionID), gate.who);
      if (!merged) return; // foreign since the handler ran: no deny, no notice
      // A seed can land after `run`'s check and before this caller resumes.
      if (identity.foreignNow(input.sessionID)) return;
      queueSystem(input.sessionID, merged.notices);
      // A dispose during the call does not open an armed tool.before: the deny still reaches the host.
      if (typeof merged.deny === 'string') deny = merged.deny;
    } catch {}
    // The deny itself is a visible effect: check ownership once more immediately before throwing.
    if (deny !== undefined && !identity.foreignNow(sid)) throw new Error(deny);
  });

  await register(ctx.tool, 'execute.after', async (input) => {
    try {
      if (!isObject(input) || !isId(input.sessionID)) return;
      hooked.add(input.sessionID);
      noteLaunch(input);
      if (state.disposed) return;
      const gate = await begin(input.sessionID, 'hook');
      if (!gate) return;
      const merged = await run(input.sessionID, toolEvent('tool.after', input, input.sessionID), gate.who);
      if (!merged || state.disposed) return; // foreign since the handler ran: nothing is appended or queued
      // A seed can land after `run`'s check and before this caller resumes: nothing is appended.
      if (identity.foreignNow(input.sessionID)) return;
      if (input.status === 'completed' && isObject(input.result)) {
        if (!Array.isArray(input.result.content)) input.result.content = [];
        for (const text of unique([merged.context, merged.notices])) input.result.content.push({ type: 'text', text });
      } else {
        // A failed call's content cannot be appended: notices go to `system` at the next context
        // call, and context is reported as not delivered.
        const lost =
          typeof merged.context === 'string'
            ? `hook-runtime: the context from tool.after of the failed ${input.tool} call was not delivered.`
            : null;
        queueSystem(input.sessionID, merged.notices, lost);
      }
    } catch {}
  });

  await register(ctx.session, 'prompt', async (input) => {
    try {
      if (!isId(input?.sessionID)) return;
      hooked.add(input.sessionID);
      if (state.disposed) return;
      const gate = await begin(input.sessionID, 'hook');
      if (!gate) return;
      const text = input.prompt?.text ?? input.prompt;
      const merged = await run(
        input.sessionID,
        { type: 'prompt', host: HOST, prompt: typeof text === 'string' ? text : '' },
        gate.who,
      );
      if (!merged) return; // foreign since the handler ran: no text is queued
      // A seed can land after `run`'s check and before this caller resumes.
      if (identity.foreignNow(input.sessionID)) return;
      queueSystem(input.sessionID, merged.context, merged.notices);
    } catch {}
  });

  await register(ctx.session, 'context', async (input) => {
    try {
      if (!isObject(input) || !isId(input.sessionID)) return;
      const sid = input.sessionID;
      hooked.add(sid);
      if (state.disposed) return;
      const gate = await begin(sid, 'hook');
      if (!gate) return;
      // A caller-local fallback identity never touches the mark: the next call with a real identity
      // delivers the compaction exactly once. The identity generation stops this call from consuming
      // the mark under an identity that was corrected after the gate resolved it.
      if (gate.real && takeMark(sid, gate.who, { gen: gate.gen })) await sessionStart(sid, gate.who, true);
      // Pending text belongs to the session's owner: a seed that made it foreign drops it instead.
      if (identity.foreignNow(sid)) return;
      flush(sid, input);
    } catch {}
  });

  const controller = new AbortController();
  detached(
    (async () => {
      for await (const ev of ctx.event.subscribe({ signal: controller.signal })) {
        if (state.disposed) break;
        try {
          onEvent(ev);
        } catch {}
      }
    })(),
  );

  // Stops dispatching and returns within 1 s. The supervisor keeps killing the running events'
  // process groups in the background and releases their gate locks only once the groups are gone.
  return async function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    controller.abort();
    const closing = Promise.allSettled(handlers.map((h: HostObject) => Promise.resolve().then(() => h.close?.())));
    await records.within(() => closing, DISPOSE_MS);
  };
}
