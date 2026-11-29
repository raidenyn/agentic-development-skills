// OpenCode 2.4.1 adapter (design D2 tool kinds, D3 event mapping, child lifecycle, superseded
// results and notice channels, D5 turn-end queue). A V2 plugin `{id, setup(ctx)}`: tool hooks
// `execute.before`/`execute.after`, session hooks `prompt`/`context`, and the event stream. Handlers
// are loaded once at setup and run in workers under the supervisor (runtime.mjs, supervisor.mjs).
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { HOST_CAPABILITIES } from './capabilities.mts';
import { readHarnessConfig } from '../../shared/lib/config.mts';
import { errText, HOST, isId, isObject, STREAMED, toToolEvent, unique } from './opencode-event.mts';
import { createIdentity } from './opencode-identity.mts';
import { createMarks } from './opencode-marks.mts';
import { createDispatch } from './opencode-dispatch.mts';
import { createRecords, detached } from './opencode-records.mts';
import { createRuntime, failureNotice, loadHandlers } from './runtime.mts';
import { createState, supplyParent } from './opencode-state.mts';
import { showToplevel } from '../../shared/lib/state.mts';
import type { DispatchResult, EventPayload, HarnessEvent } from '../../shared/lib/handler.types.mts';
import type { Host, HostObject, PluginOptions, PluginRuntime } from './opencode.types.mts';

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
  const { handlers, now } = host;
  const state = createState();
  const { lifecycle, generations, hooked, prefixes } = state;
  const records = createRecords(host, state);
  const identity = createIdentity(host, state, records);
  const marks = createMarks(host, state, records, identity);
  const dispatch = createDispatch(host, state, records, identity, marks);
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
        dispatch.enqueueTurnEnd(sid, {
          receivedAt: now(),
          hostCreatedAt: typeof ev.created === 'number' ? ev.created : undefined,
        });
        break;
      case 'session.execution.failed':
      case 'session.execution.interrupted':
        lifecycle.set(sid, 'idle');
        break;
      case 'session.compaction.started':
        detached(dispatch.compact(sid));
        break;
      case 'session.compaction.ended':
        detached(marks.setMark(sid));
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
          await marks.persistDeferredMark(sid);
          if (!state.disposed) await dispatch.ensureStarted(sid);
        }),
      );
    } else if (
      typeof type === 'string' &&
      type !== 'session.created' &&
      !STREAMED.test(type) &&
      identity.knownOwn(sid)
    ) {
      detached(dispatch.ensureStarted(sid));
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
    return toToolEvent(type, input, host.repoRoot, folder ? prefixOf(folder) : '', folder ?? host.repoRoot);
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
      const gate = await dispatch.begin(input.sessionID, 'hook');
      if (!gate) return;
      const merged = await dispatch.run(input.sessionID, toolEvent('tool.before', input, input.sessionID), gate.who);
      if (!merged) return; // foreign since the handler ran: no deny, no notice
      // A seed can land after `run`'s check and before this caller resumes.
      if (identity.foreignNow(input.sessionID)) return;
      dispatch.queueSystem(input.sessionID, merged.notices);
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
      const gate = await dispatch.begin(input.sessionID, 'hook');
      if (!gate) return;
      const merged = await dispatch.run(input.sessionID, toolEvent('tool.after', input, input.sessionID), gate.who);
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
        dispatch.queueSystem(input.sessionID, merged.notices, lost);
      }
    } catch {}
  });

  await register(ctx.session, 'prompt', async (input) => {
    try {
      if (!isId(input?.sessionID)) return;
      hooked.add(input.sessionID);
      if (state.disposed) return;
      const gate = await dispatch.begin(input.sessionID, 'hook');
      if (!gate) return;
      const text = input.prompt?.text ?? input.prompt;
      const merged = await dispatch.run(
        input.sessionID,
        { type: 'prompt', host: HOST, prompt: typeof text === 'string' ? text : '' },
        gate.who,
      );
      if (!merged) return; // foreign since the handler ran: no text is queued
      // A seed can land after `run`'s check and before this caller resumes.
      if (identity.foreignNow(input.sessionID)) return;
      dispatch.queueSystem(input.sessionID, merged.context, merged.notices);
    } catch {}
  });

  await register(ctx.session, 'context', async (input) => {
    try {
      if (!isObject(input) || !isId(input.sessionID)) return;
      const sid = input.sessionID;
      hooked.add(sid);
      if (state.disposed) return;
      const gate = await dispatch.begin(sid, 'hook');
      if (!gate) return;
      // A caller-local fallback identity never touches the mark: the next call with a real identity
      // delivers the compaction exactly once. The identity generation stops this call from consuming
      // the mark under an identity that was corrected after the gate resolved it.
      if (gate.real && marks.takeMark(sid, gate.who, { gen: gate.gen }))
        await dispatch.sessionStart(sid, gate.who, true);
      // Pending text belongs to the session's owner: a seed that made it foreign drops it instead.
      if (identity.foreignNow(sid)) return;
      dispatch.flush(sid, input);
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
