// A plug-in context with its session slot in memory, so a plug-in's unit tests need no private code of
// the engine. Updates are queued; with `lost`, `fn` runs with `owned` false and then rejects when it
// returned a state and resolves null when it did not, as the engine's slot does under a lost lock.
import type {
  PluginContext,
  SessionPart,
  SessionSlot,
} from '../../modules/hooked-rules/src/hooked-rules/lib/plugin.types.mts';
import type { Clock } from '../../modules/hooked-rules/src/hooked-rules/lib/clock.types.mts';

export const SESSION_LOST = 'the session lock could not be won in time';

export function pluginContext<S>(
  options: {
    part: SessionPart<S>;
    state?: S;
    clock?: Clock;
    stops?: { on: string[]; listed: string[] };
    lost?: boolean;
  } & Partial<PluginContext<S>>,
): { ctx: PluginContext<S>; state(): S; writes(): number } {
  const { part, state: initial, stops = { on: [], listed: [] }, lost = false, clock, ...rest } = options;
  const real: Clock = clock ?? { now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout };
  let state = initial ?? part.empty();
  let writes = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const session: SessionSlot<S> = {
    read: () => state,
    update(fn, updateOptions) {
      const run = queue.then(() => {
        const result = fn(state, !lost);
        if (result === null) return null;
        if (lost) throw new Error(SESSION_LOST);
        if (result.state === state) return result.value;
        if (updateOptions?.live?.() === false) return null;
        state = result.state;
        writes += 1;
        return result.value;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
  const ctx: PluginContext<S> = {
    repoRoot: '/repo',
    host: 'claude-code',
    agentId: 'main',
    deadline: real.now() + 60_000,
    signal: new AbortController().signal,
    clock: real,
    live: () => !ctx.signal.aborted && real.now() < ctx.deadline,
    stopOn: (name) => stops.on.includes(name),
    stopListed: (name) => stops.on.includes(name) && stops.listed.includes(name),
    session,
    ...rest,
  };
  return { ctx, state: () => state, writes: () => writes };
}
