// A fake OpenCode 2.7.0 server and plugin ctx (see fixtures/spike/opencode-plugin.mjs): one session
// table and one event stream fanned out to every registered subscriber, and a ctx per plugin
// instance. Hooks and recorded calls stay per ctx, because the host routes hooks to the instance of
// the session's folder, while one server can serve several instances.
/* eslint-disable @typescript-eslint/no-explicit-any */
// The host object is deliberately `any`: it stands in for a third-party API at the boundary.
export type HostObject = any;

export interface FakeServerOptions {
  sessions?: Record<string, unknown>;
  synthetic?: (args: any) => unknown | Promise<unknown>;
}

export interface CtxCalls {
  synthetic: any[];
  get: string[];
  settled: string[];
}

export interface FakeCtx {
  ctx: HostObject;
  hooks: Record<string, (input: any) => unknown>;
  calls: CtxCalls;
}

export interface FakeServerCalls {
  get: string[];
  settled: string[];
}

export interface FakeServer {
  ctx(
    dir: string | null,
    opts?: { get?: (sessionID: string, dir: string | null) => Promise<unknown>; worktree?: string },
  ): FakeCtx;
  // `created` overrides the event's creation time; `null` omits it, for a host event without one.
  emit(type: string, sessionID: string, data?: Record<string, unknown>, created?: number | null): void;
  applied(): boolean;
  sessions: Record<string, unknown>;
  calls: FakeServerCalls;
}

interface Subscriber {
  push(evt: Record<string, unknown>): void;
  idle(): boolean;
}

// A get override replaces the table lookup for this ctx, but its calls are still recorded and
// settle whether it resolves or rejects.
function fakeLookup(
  sessions: Record<string, unknown>,
  dir: string | null,
  get: ((sessionID: string, dir: string | null) => Promise<unknown>) | undefined,
  calls: CtxCalls,
  log: FakeServerCalls,
): (args: { sessionID: string }) => Promise<unknown> {
  return async ({ sessionID }): Promise<unknown> => {
    calls.get.push(sessionID);
    log.get.push(sessionID);
    try {
      if (get) return await get(sessionID, dir);
      if (!Object.hasOwn(sessions, sessionID)) {
        const err = new Error(`session ${sessionID} not found`);
        err.name = 'Session.NotFoundError';
        throw err;
      }
      return sessions[sessionID];
    } finally {
      calls.settled.push(sessionID);
      log.settled.push(sessionID);
    }
  };
}

// One subscriber's stream of events from the shared server. It registers synchronously, before the
// generator body runs, so an emit right after setup reaches this instance.
function fakeSubscription(
  subscribers: Set<Subscriber>,
  signal?: AbortSignal,
): AsyncIterableIterator<Record<string, unknown>> {
  const queue: Record<string, unknown>[] = [];
  let wake: (() => void) | null = null;
  const wakeUp = (): void => {
    const r = wake;
    wake = null;
    r?.();
  };
  const subscriber: Subscriber = {
    push: (evt) => {
      queue.push(evt);
      wakeUp();
    },
    // Waiting for the next event with none queued: the consumer has taken every event.
    idle: () => queue.length === 0 && wake !== null,
  };
  const remove = (): void => {
    subscribers.delete(subscriber);
    wakeUp();
  };
  subscribers.add(subscriber);
  signal?.addEventListener('abort', remove, { once: true });
  return (async function* stream(): AsyncIterableIterator<Record<string, unknown>> {
    try {
      while (!signal?.aborted) {
        if (queue.length) {
          yield queue.shift() as Record<string, unknown>;
          continue;
        }
        await new Promise<void>((r) => {
          wake = r;
        });
        wake = null;
      }
    } finally {
      signal?.removeEventListener('abort', remove);
      subscribers.delete(subscriber);
    }
  })();
}

export function fakeOpencodeServer({ sessions = {}, synthetic }: FakeServerOptions = {}): FakeServer {
  const log = { get: [], settled: [] } as { get: string[]; settled: string[] };
  const subscribers = new Set<Subscriber>();
  let evtCounter = 0;

  // Events go only to subscribers registered now: no buffering and no replay for a later one.
  const emit = (
    type: string,
    sessionID: string,
    data?: Record<string, unknown>,
    created?: number | null,
    envelope?: Record<string, unknown>,
  ): void => {
    const evt: Record<string, unknown> = { id: `evt_${++evtCounter}`, type, data: { sessionID, ...data }, ...envelope };
    if (created !== null) evt.created = created ?? Date.now();
    for (const subscriber of subscribers) subscriber.push(evt);
  };

  const ctx = (
    dir: string | null,
    { get, worktree }: { get?: (sessionID: string, dir: string | null) => Promise<unknown>; worktree?: string } = {},
  ): FakeCtx => {
    const hooks: Record<string, (input: any) => unknown> = {};
    const calls: CtxCalls = { synthetic: [], get: [], settled: [] };
    const lookup = fakeLookup(sessions, dir, get, calls, log);
    const host: HostObject = {
      tool: {
        hook: async (name: string, fn: (input: any) => unknown): Promise<void> => {
          hooks[name] = fn;
        },
      },
      session: {
        hook: async (name: string, fn: (input: any) => unknown): Promise<void> => {
          hooks[`session.${name}`] = fn;
        },
        get: lookup,
        synthetic: async (args: any): Promise<Record<string, never>> => {
          if (synthetic) await synthetic(args);
          calls.synthetic.push(args);
          return {};
        },
      },
      event: {
        subscribe: ({ signal }: { signal?: AbortSignal } = {}): AsyncIterableIterator<Record<string, unknown>> =>
          fakeSubscription(subscribers, signal),
      },
    };
    if (typeof dir === 'string') host.location = { directory: dir };
    if (typeof worktree === 'string') host.worktree = worktree;
    return { ctx: host, hooks, calls };
  };

  // True once every subscriber waits for its next event: a plugin that handles each event
  // synchronously in its `for await` loop has then applied them all.
  const applied = (): boolean => subscribers.size > 0 && [...subscribers].every((s) => s.idle());

  return { ctx, emit, applied, sessions, calls: log };
}

/**
 * A fake ctx that buffers emits until its first subscriber registers, then flushes them in order.
 * Unlike the shared server, this legacy one-ctx wrapper has always replayed them.
 */
export function fakeOpencodeCtx(
  dir: string | null,
  { sessions = {}, synthetic }: FakeServerOptions = {},
): FakeCtx & { emit(type: string, sessionID: string, data?: Record<string, unknown>, created?: number | null): void } {
  const server = fakeOpencodeServer({ sessions, synthetic });
  const f = server.ctx(dir);
  const buffered: [string, string, Record<string, unknown> | undefined, number | null | undefined][] = [];
  let subscribed = false;
  const emit = (type: string, sessionID: string, data?: Record<string, unknown>, created?: number | null): void => {
    if (subscribed) {
      server.emit(type, sessionID, data, created);
      return;
    }
    buffered.push([type, sessionID, data, created]);
  };
  const subscribe = f.ctx.event.subscribe;
  f.ctx.event.subscribe = (opts: { signal?: AbortSignal } = {}): unknown => {
    const stream = subscribe(opts);
    if (!subscribed) {
      subscribed = true;
      for (const args of buffered.splice(0)) server.emit(...args);
    }
    return stream;
  };
  return { ...f, emit };
}
