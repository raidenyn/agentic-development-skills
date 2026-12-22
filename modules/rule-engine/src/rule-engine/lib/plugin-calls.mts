// How the engine calls the plug-ins' guards (design D4). A hook that throws counts as no answer and
// does not stop the other plug-ins; `undo`, `denied` and `close` failures are dropped.
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { Guard, PluginContext } from '../../../api/lib/plugin.types.mts';

export interface GuardCall {
  tool: string;
  guard: Guard<any>;
  ctx: PluginContext<any>;
}

async function quietly(run: (() => Promise<unknown>) | undefined): Promise<void> {
  try {
    await run?.();
  } catch {}
}

async function answer<T>(run: (() => Promise<T>) | undefined): Promise<T | null> {
  try {
    return (await run?.()) ?? null;
  } catch {
    return null;
  }
}

type Hook = (ctx: PluginContext<any>, event: EventPayload) => Promise<any>;

const hook = (call: GuardCall, name: keyof Guard<any>, event: EventPayload) => {
  const method = call.guard[name] as Hook | undefined;
  return method === undefined ? undefined : () => method.call(call.guard, call.ctx, event);
};

/** The first deny in tool order, after `undo` for the plug-ins before it and `denied` for those after. */
export async function guardBefore(calls: GuardCall[], event: EventPayload): Promise<{ deny: string } | null> {
  for (let i = 0; i < calls.length; i++) {
    const deny = await answer<{ deny: string } | null>(hook(calls[i]!, 'before', event));
    if (deny === null) continue;
    for (const earlier of calls.slice(0, i)) await quietly(hook(earlier, 'undo', event));
    for (const later of calls.slice(i + 1)) await quietly(hook(later, 'denied', event));
    return deny;
  }
  return null;
}

/** Every guard's `after`, whatever the call's outcome; the notices joined with one blank line. */
export async function guardAfter(calls: GuardCall[], event: EventPayload): Promise<{ context: string } | null> {
  const notices: string[] = [];
  for (const call of calls) {
    const found = await answer<{ context: string } | null>(hook(call, 'after', event));
    if (found !== null) notices.push(found.context);
  }
  return notices.length === 0 ? null : { context: notices.join('\n\n') };
}

export async function guardClose(calls: GuardCall[], event: EventPayload): Promise<void> {
  for (const call of calls) await quietly(hook(call, 'close', event));
}

export async function guardUndo(calls: GuardCall[], event: EventPayload): Promise<void> {
  for (const call of calls) await quietly(hook(call, 'undo', event));
}
