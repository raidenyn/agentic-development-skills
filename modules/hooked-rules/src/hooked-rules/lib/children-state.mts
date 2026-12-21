// The writable-child guard (spec "writable-child guard"; design D4–D6c, D8): records allowed child
// starts in the session file, denies a second writer or a review while a writer runs, and closes the
// entries when the host reports a child ended. Only a `writer` or `review` start and an event that
// can close an entry take the session lock; every other call returns before any file is read. Any
// failure of the guard itself allows the call: it is silent on the close paths and gives the
// fail-open notice only at the `tool.after` of a call that has or is owed an entry.
import { classifyChild, isChildTool, shellChildRole } from './children.mts';
import {
  addEntry,
  childTurnEnd,
  closeWhere,
  dropExpired,
  endedBefore,
  isText,
  knownWithId,
  markWaiting,
  noticeEnd,
  patchEntry,
  removeEntry,
  rootTurnEnd,
  textList,
} from './children-close.mts';
import { readSession, sessionDir } from './session.mts';
import type { EventPayload, HandlerResult } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { ChildStart } from './children.types.mts';
import type { Clock, GuardCtx, GuardEnv } from './children-state.types.mts';
import type { ChildEntry, SessionOperation, SessionState } from './session.types.mts';

export { MAX_CHILD_AGE_MS } from './children-close.mts';

const AMPERSAND =
  "hooked-rules: a child started with a trailing & cannot be tracked; run it in the foreground or with the host's background option (run_in_background on Claude Code).";
const NOT_RECORDED = 'the start was not recorded';
const NO_LAUNCH = 'the launch result had no launch field';
const NOT_UPDATED = 'the session file could not be updated';
const SEARCH_LINE = ' A search (an Explore agent) may still start.';

type Start = ChildStart & { target?: string };
type Recorded = { role: 'writer' | 'review'; tool: string; target?: string };

const agentOf = (ctx: GuardCtx) => ctx.agentId ?? 'main';
const isRoot = (ctx: GuardCtx) => agentOf(ctx) === 'main';
const expired = (ctx: GuardCtx) => ctx.signal.aborted || Date.now() >= ctx.deadline;
const sessionOf = (ctx: GuardCtx) => sessionDir({ repoRoot: ctx.repoRoot, host: ctx.host, sessionId: ctx.sessionId });
const notice = (reason: string): HandlerResult => ({
  context: `hooked-rules: the writable-child guard could not run (${reason}); start one writable child at a time by hand.`,
});
const pad = (n: number) => String(n).padStart(2, '0');

// The session lock, as every handler path takes it.
function locked<T>(env: GuardEnv, ctx: GuardCtx, op: SessionOperation<T>): Promise<T | null> {
  return env.useSession(sessionOf(ctx), op, { live: () => !expired(ctx), lock: ctx.lock });
}

// A close operation: it writes only when the state changed, and a lost lock writes nothing.
function closing(change: (state: SessionState) => SessionState): SessionOperation<null> {
  return (state, isLocked) => {
    if (!isLocked) return null;
    const next = change(state);
    return next === state ? null : { state: next, value: null };
  };
}

// The open entries at the unlocked peek, or null when the session cannot be read.
function peek(ctx: GuardCtx): SessionState | null {
  try {
    return readSession(sessionOf(ctx)).state;
  } catch {
    return null;
  }
}

const hasChildren = (state: SessionState | null) => (state?.children ?? []).length > 0;

/** An age as whole minutes and seconds (`4m12s`), or hours and minutes from one hour (`1h05m`). */
export function formatAge(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m${pad(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h${pad(Math.floor((seconds % 3600) / 60))}m`;
}

/** The deny text naming the open entry that causes the denial of a `role` start. */
export function denyText(entry: ChildEntry, role: 'writer' | 'review', now: number): string {
  const date = new Date(entry.startedAt);
  const started = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const another = role === 'writer' ? 'writable child' : 'review';
  const text = `hooked-rules: ${entry.role} ${entry.tool} started ${started} (${formatAge(now - entry.startedAt)} ago) is still running in this session; wait until it finishes before starting another ${another}.`;
  return role === 'writer' ? `${text}${SEARCH_LINE}` : text;
}

/**
 * Apply the root event's `finishedIds` (rule 4, with the cascade) and `waitingIds` (waiting agents).
 * The file is peeked unlocked and locked only with open entries; `compact` is skipped, since a
 * repeated delivery reaches a later event. Every failure is silent.
 */
export async function applyFinished(env: GuardEnv, event: EventPayload, ctx: GuardCtx): Promise<void> {
  if (event.type === 'compact' || !isRoot(ctx)) return;
  const finished = textList(event.finishedIds);
  const waiting = textList(event.waitingIds);
  if (finished.length === 0 && waiting.length === 0) return;
  try {
    if (!hasChildren(peek(ctx))) return;
    await locked(
      env,
      ctx,
      closing((state) => finished.reduce(noticeEnd, markWaiting(state, waiting))),
    );
  } catch {}
}

// --- tool.before ---

// The known children are read, unlocked, only for a continuation tool's call.
function isContinuationCall(event: EventPayload): boolean {
  const tool = event.tool;
  if (tool === undefined || tool.kind !== 'other') return false;
  if (event.host === 'claude-code') return tool.name === 'SendMessage';
  return isChildTool(event) && isText(tool.input?.sessionID);
}

// The call's child start, classified from the event and, for a continuation, the session's `known`.
function classify(event: EventPayload, ctx: GuardCtx, state: SessionState | null = null): Start | null {
  const known = isContinuationCall(event) ? ((state ?? peek(ctx))?.known ?? []) : [];
  try {
    return classifyChild(event, ctx.repoRoot, known);
  } catch {
    return null;
  }
}

// The oldest entry counting against a start: all of them from the root, else the context's own; a
// review counts only writers against it.
function blocker(children: ChildEntry[], role: 'writer' | 'review', ctx: GuardCtx): ChildEntry | undefined {
  const counting = children.filter(
    (entry) => (isRoot(ctx) || entry.starter === agentOf(ctx)) && (role === 'writer' || entry.role === 'writer'),
  );
  return counting.reduce<ChildEntry | undefined>(
    (oldest, entry) => (oldest === undefined || entry.startedAt < oldest.startedAt ? entry : oldest),
    undefined,
  );
}

function newEntry(start: Recorded, event: EventPayload, ctx: GuardCtx, callId: string, now: number): ChildEntry {
  const entry: ChildEntry = { callId, role: start.role, tool: start.tool, starter: agentOf(ctx), startedAt: now };
  if (event.tool?.kind === 'shell') entry.shell = true;
  if (start.target !== undefined) Object.assign(entry, { background: true, id: start.target, continued: true });
  return entry;
}

// The locked start: expired entries are dropped, a continuation of a running child is no start, and
// the start is denied or recorded. The state is always returned, so a lost lock rejects.
function startOp(
  start: Recorded,
  event: EventPayload,
  ctx: GuardCtx,
  callId: string,
  clock: Clock,
): SessionOperation<string | null> {
  return (state) => {
    const now = clock();
    const fresh = dropExpired(state, now);
    const children = fresh.children ?? [];
    if (start.target !== undefined && children.some((entry) => entry.id === start.target)) {
      return { state: fresh, value: null };
    }
    const cause = blocker(children, start.role, ctx);
    if (cause !== undefined) return { state: fresh, value: denyText(cause, start.role, now) };
    return { state: addEntry(fresh, newEntry(start, event, ctx, callId, now)), value: null };
  };
}

/**
 * At `tool.before`: apply `finishedIds`, then deny a `writer` start while a counting writer or review
 * is open, a `review` while a counting writer is open, and every child backgrounded with a lone `&`;
 * record an allowed start under the lock before it is allowed. Any failure allows the call (null).
 */
export async function childBefore(
  env: GuardEnv,
  event: EventPayload,
  ctx: GuardCtx,
  now: Clock = Date.now,
): Promise<HandlerResult | null> {
  await applyFinished(env, event, ctx);
  if (event.type !== 'tool.before') return null;
  const start = classify(event, ctx);
  if (start === null || start.role === 'search') return null;
  if (start.ampersand) return { deny: AMPERSAND };
  const callId = event.tool?.callId;
  if (!isText(callId)) return null;
  const recorded: Recorded = { role: start.role, tool: start.tool, target: start.target };
  try {
    const deny = await locked(env, ctx, startOp(recorded, event, ctx, callId, now));
    return typeof deny === 'string' ? { deny } : null;
  } catch {
    return null;
  }
}

// --- tool.after ---

// A Claude Code `TaskStop`'s task id (`shell_id` is its deprecated alias).
function stoppedTask(event: EventPayload): string | null {
  const tool = event.tool;
  if (event.host !== 'claude-code' || tool?.kind !== 'other' || tool.name !== 'TaskStop') return null;
  const id = tool.input?.task_id ?? tool.input?.shell_id;
  return isText(id) ? id : null;
}

// Whether the call could own an entry: a subagent-tool call, a continuation call or a shell call with a
// child segment, found from the command text alone.
function mayOwnEntry(event: EventPayload): boolean {
  const tool = event.tool;
  if (tool === undefined) return false;
  if (tool.kind === 'shell') return typeof event.command === 'string' && shellChildRole(event.command) !== null;
  return isChildTool(event) || isContinuationCall(event);
}

// Whether the host's result was owed a `launch` key: a subagent-tool call or a backgrounded `Bash`.
const launchOwed = (event: EventPayload) => isChildTool(event) || event.tool?.input?.run_in_background === true;

// The locked launch result: rule 1 closes, a background launch records `background` and `id` (closing
// at once when that id already ended), and a result with no `launch` keeps the entry with a notice.
function launchOp(event: EventPayload, callId: string): SessionOperation<{ result: HandlerResult | null }> {
  return (state) => {
    const entry = (state.children ?? []).find((child) => child.callId === callId);
    if (entry === undefined || entry.continued === true) return { state, value: { result: null } };
    const next = launchState(state, entry, event);
    return { state: next.state, value: { result: next.notice } };
  };
}

function launchState(
  state: SessionState,
  entry: ChildEntry,
  event: EventPayload,
): { state: SessionState; notice: HandlerResult | null } {
  const launch = event.launch;
  if (launch === undefined && launchOwed(event)) {
    return { state: patchEntry(state, entry.callId, { background: true }), notice: notice(NO_LAUNCH) };
  }
  const id = isText(launch?.id) ? launch.id : undefined;
  const known = id === undefined ? state : knownWithId(state, entry, id);
  const own = (child: ChildEntry) => child.callId === entry.callId;
  if (launch?.background !== true) return { state: closeWhere(known, own, true), notice: null };
  const next = patchEntry(known, entry.callId, { background: true, ...(id === undefined ? {} : { id }) });
  if (id !== undefined && endedBefore(next, id, entry.starter))
    return { state: closeWhere(next, own, true), notice: null };
  return { state: next, notice: null };
}

// No entry with the call id: the notice only for a successful call that, classified again, is a start
// the guard would have recorded (a continuation only when its target has no open entry).
function unrecorded(event: EventPayload, ctx: GuardCtx, state: SessionState | null): HandlerResult | null {
  if (event.ok !== true) return null;
  const start = classify(event, ctx, state);
  if (start === null || start.role === 'search' || start.ampersand) return null;
  const target = start.target;
  if (target !== undefined && (state?.children ?? []).some((entry) => entry.id === target)) return null;
  return notice(NOT_RECORDED);
}

// Rule 4b: the task-stop tool closes that id's entry whatever its result; silent on failure.
async function taskStopped(env: GuardEnv, ctx: GuardCtx, id: string): Promise<null> {
  try {
    if (hasChildren(peek(ctx)))
      await locked(
        env,
        ctx,
        closing((state) => noticeEnd(state, id)),
      );
  } catch {}
  return null;
}

// The call's own entry at its `tool.after`. A result that could not be written (a lost lock, an
// expired call) gives the notice; an unreadable session gives it for a successful start.
async function ownResult(env: GuardEnv, event: EventPayload, ctx: GuardCtx): Promise<HandlerResult | null> {
  const callId = event.tool?.callId;
  const state = peek(ctx);
  if (state === null) return unreadable(event, ctx);
  const entry = isText(callId) ? state.children?.find((child) => child.callId === callId) : undefined;
  if (entry === undefined || !isText(callId)) return unrecorded(event, ctx, state);
  if (entry.continued === true) return null;
  try {
    const value = await locked(env, ctx, launchOp(event, callId));
    return value === null ? notice(NOT_UPDATED) : value.result;
  } catch {
    return notice(NOT_UPDATED);
  }
}

function unreadable(event: EventPayload, ctx: GuardCtx): HandlerResult | null {
  if (event.ok !== true) return null;
  const start = classify(event, ctx, null);
  return start === null || start.role === 'search' ? null : notice(NOT_UPDATED);
}

/**
 * At `tool.after`: apply `finishedIds`, then close or update the call's own entry by call id, close a
 * `TaskStop`'s task, or give the fail-open notice for a start that was owed an entry and has none.
 */
export async function childAfter(
  env: GuardEnv,
  event: EventPayload,
  ctx: GuardCtx,
  _now: Clock = Date.now,
): Promise<HandlerResult | null> {
  await applyFinished(env, event, ctx);
  if (event.type !== 'tool.after') return null;
  const task = stoppedTask(event);
  if (task !== null) return taskStopped(env, ctx, task);
  if (!mayOwnEntry(event)) return null;
  return ownResult(env, event, ctx);
}

// --- turn.end, session.start, prompt ---

// The close a `turn.end` or a Claude Code root `session.start` makes, or null for none.
function closeChange(event: EventPayload, ctx: GuardCtx, now: Clock): ((state: SessionState) => SessionState) | null {
  if (event.type === 'turn.end') {
    if (!isRoot(ctx)) return (state) => childTurnEnd(state, agentOf(ctx));
    const ids = Array.isArray(event.backgroundIds) ? textList(event.backgroundIds) : undefined;
    const limit = ctx.receivedAt ?? now();
    return (state) => rootTurnEnd(state, ids, limit);
  }
  if (event.type === 'session.start' && event.host === 'claude-code' && event.afterCompact !== true && isRoot(ctx)) {
    return (state) => ((state.children ?? []).length === 0 ? state : { ...state, children: [] });
  }
  return null;
}

/**
 * At `turn.end`, `session.start` and `prompt`: apply `finishedIds` and `waitingIds`, then the turn-end
 * close rules (2, 3, 3a, 3b) or, for a Claude Code root session start not after a compaction, drop
 * every entry. Peeks first and locks only with open entries; always null, silent on failure.
 */
export async function childClose(
  env: GuardEnv,
  event: EventPayload,
  ctx: GuardCtx,
  now: Clock = Date.now,
): Promise<HandlerResult | null> {
  await applyFinished(env, event, ctx);
  try {
    const change = closeChange(event, ctx, now);
    if (change !== null && hasChildren(peek(ctx))) await locked(env, ctx, closing(change));
  } catch {}
  return null;
}

/** Remove the entry a gate denied after the guard recorded it; failures are ignored. */
export async function childUndo(env: GuardEnv, ctx: GuardCtx, callId: string): Promise<void> {
  try {
    await locked(
      env,
      ctx,
      closing((state) => removeEntry(state, callId)),
    );
  } catch {}
}
