// The OpenCode adapter's child bookkeeping for the `launch`, `backgroundIds` and `finishedIds` event
// fields (deny-parallel-writable-subagents design D3). A child settles from its
// session.execution.succeeded until its own turn-end dispatch finishes without a block; a finished
// child's id is withheld while it runs or settles, then delivered on every root event up to and
// including the root's next turn end. Plain synchronous functions of the shared state.
import { isId, isObject } from './opencode-event.mts';
import type { EventPayload } from '../../shared/lib/handler.types.mts';
import type { Finished, HostObject, State } from './opencode.types.mts';

// The most ids queued per root; a 33rd drops the oldest (the guard's session lists use the same cap).
const FINISHED_CAP = 32;

const SUBAGENT_TOOLS = new Set(['subagent', 'task']);

export const isSubagentTool = (name: unknown): boolean => typeof name === 'string' && SUBAGENT_TOOLS.has(name);

// Running or settling: the child has not finished for the new fields.
export function isActive(state: State, child: string): boolean {
  return state.lifecycle.get(child) === 'running' || state.settling.has(child);
}

// Queues `child` for delivery on the root `root`'s events, withheld while it is still active.
export function queueFinished(state: State, root: string, child: string): void {
  let ids = state.pendingFinished.get(root);
  if (!ids) {
    ids = new Map<string, Finished>();
    state.pendingFinished.set(root, ids);
  }
  ids.set(child, isActive(state, child) ? 'withheld' : 'delivering');
  while (ids.size > FINISHED_CAP) ids.delete(ids.keys().next().value!);
}

// The child id a `<background-result>` inbox item names, or null for any other item.
function noticeChild(data: HostObject): string | null {
  const item = data?.item;
  if (!isObject(item) || item.type !== 'synthetic') return null;
  const meta = item.payload?.metadata;
  if (!isObject(meta) || meta.source !== 'subagent' || !isId(meta.childID)) return null;
  return meta.childID;
}

// session.inbox.enqueued: the notice reaches the root's inbox, never the prompt hook (spike.md).
// A notice on a session known to have a parent is not a root's and is ignored.
export function noteNotice(state: State, sid: string, data: HostObject): void {
  const child = noticeChild(data);
  if (!child || isId(state.parents.get(sid))) return;
  queueFinished(state, sid, child);
}

// The child settled (or failed): its withheld ids are delivered from now on.
export function settle(state: State, child: string): void {
  state.settling.delete(child);
  for (const ids of state.pendingFinished.values()) if (ids.get(child) === 'withheld') ids.set(child, 'delivering');
}

// The child runs again: an id being delivered is dropped, a withheld one waits for the next settle.
export function restart(state: State, child: string): void {
  state.settling.delete(child);
  for (const [root, ids] of state.pendingFinished) {
    if (ids.get(child) === 'delivering') ids.delete(child);
    if (!ids.size) state.pendingFinished.delete(root);
  }
}

function drop(state: State, root: string, children: readonly string[]): void {
  const ids = state.pendingFinished.get(root);
  if (!ids) return;
  for (const child of children) ids.delete(child);
  if (!ids.size) state.pendingFinished.delete(root);
}

// The child session a root subagent-tool call continues, from its input.
function continued(event: EventPayload): string | null {
  if (event.type !== 'tool.before' || !isSubagentTool(event.tool?.name)) return null;
  const sid = event.tool?.input?.sessionID;
  return isId(sid) ? sid : null;
}

// Attaches the root's delivering ids to its event; returns them for `afterRootEvent`.
export function attachFinished(state: State, root: string, event: EventPayload): string[] {
  const ids = state.pendingFinished.get(root);
  const delivering = ids ? [...ids].filter(([, s]) => s === 'delivering').map(([child]) => child) : [];
  if (delivering.length) event.finishedIds = delivering;
  return delivering;
}

// After a root event's dispatch: a turn end was the last event for the ids it carried, and a call
// that continues a child was the last one for that child's id.
export function afterRootEvent(state: State, root: string, event: EventPayload, carried: readonly string[]): void {
  if (event.type === 'turn.end') drop(state, root, carried);
  const child = continued(event);
  if (child) drop(state, root, [child]);
}

// tool.after of a subagent-tool call: whether the child runs on, and its session id. A result built
// while the child settles queues the id itself, so it is delivered once the child settles.
export function launchFields(state: State, input: HostObject, sid: string, event: EventPayload): void {
  if (!isSubagentTool(input?.tool)) return;
  const child = input.result?.metadata?.sessionID;
  if (input.status !== 'completed' || !isId(child)) {
    event.launch = { background: false };
    return;
  }
  event.launch = { background: isActive(state, child), id: child };
  if (state.settling.has(child) && state.lifecycle.get(child) !== 'running') queueFinished(state, sid, child);
}
