import type { ItemRead, ThreadShow } from './conductor.types.mts';

/** The fixed idle limit of "Stuck threads": a thread with no activity for this long is dead. */
export const STUCK_MS = 60 * 60 * 1000;
/** The run phases Stuck judges: a plan or implement item may be restarted, a care item may not. */
const STUCK_PHASES = ['plan', 'implement'];
const BLOCKED = 'blocked';
/** The first line of the agent's restart comment and of its completion comment. */
const RESTART_HEAD = 'Run restarted by the conductor.';
const RESTART_DONE = 'Run restart complete.';

function lines(body: string): string[] {
  return body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\r$/, ''));
}

/** Whether the item carries the label `blocked`, whatever its case. */
function blocked(read: ItemRead): boolean {
  return read.item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/** Whether the item is in a phase Stuck may judge. */
function judgedPhase(read: ItemRead): boolean {
  return STUCK_PHASES.includes(read.item.runPhase?.name ?? '');
}

/** The agent's comment whose first two lines are `head` and `Attempt: <attempt>`, when the issue holds one. */
function commentFor(comments: ItemRead['comments'], head: string, attempt: number) {
  return (comments ?? []).find(
    (c) => (lines(c.body)[0] ?? '') === head && (lines(c.body)[1] ?? '').trim() === `Attempt: ${attempt}`,
  );
}

/** Whether step 14's decision is recorded: by a restart run's record, or by the tick's entry for the comment. */
function decided(read: ItemRead, commentId: number, attempt: number): boolean {
  const byRun = read.records.some(
    (entry) => entry.record.isRestart && entry.record.attempt === attempt && entry.record.labelDecision !== undefined,
  );
  return byRun || read.restartDecisions.some((decision) => decision.comment === commentId);
}

/** Whether another account added or removed `blocked` after the restart comment; unreadable events are no evidence. */
function foreignEvent(read: ItemRead, since: string): boolean {
  return (read.labelEvents ?? []).some(
    (event) => event.label.toLowerCase() === BLOCKED && event.actor !== read.agent && event.createdAt > since,
  );
}

/**
 * Whether the `blocked` the item carries is the restart's own, by the same evidence as the classifier's row 3: the
 * agent's restart comment for the board's Attempt or the one after it, without a completion comment, or with one while
 * the label is still set and step 14's decision is not recorded; and no other account touched `blocked` after it.
 */
export function restartLabelOwned(read: ItemRead): boolean {
  if (read.comments === null || read.labelEvents === null) return false;
  const current = Math.trunc(read.item.attempt?.number ?? 1);
  for (const attempt of [current, current + 1]) {
    const restart = commentFor(read.comments, RESTART_HEAD, attempt);
    if (restart === undefined) continue;
    const done = commentFor(read.comments, RESTART_DONE, attempt);
    const unfinished = done === undefined || (blocked(read) && !decided(read, restart.id, attempt));
    if (unfinished && !foreignEvent(read, restart.createdAt)) return true;
  }
  return false;
}

/**
 * Whether the thread is busy in a way that is never stuck: a turn running, a request waiting for an answer, or
 * background work the thread still holds.
 */
export function threadBusy(thread: ThreadShow): boolean {
  if (thread.activeRunId !== null || thread.status === 'running') return true;
  return thread.pendingRequestCount > 0 || thread.pendingBackgroundTasks > 0;
}

/** The thread's newest activity, in milliseconds, or null when it reports none this tool can read. */
function activityOf(thread: ThreadShow): number | null {
  const at = Date.parse(thread.lastActivityAt ?? '');
  return Number.isFinite(at) ? at : null;
}

/**
 * "Stuck threads" for one item: `dead` for a thread confirmed missing or archived, one whose newest turn failed, or one
 * idle past the fixed 60 minute limit; `ok` for a thread that runs, waits on a request or background work, or that
 * belongs to an item Stuck does not judge; and `unknown` for a failed or missing read, which decides nothing.
 *
 * The thread's newest activity is the newest of its own activity items and its turns' times, never the workflow run's
 * age and never the thread's `updatedAt`, so a claim with no run at all is judged like any other. A `blocked` label is
 * an exemption only while it is not the restart's own.
 */
export function judgeStuck(read: ItemRead, now: Date): 'ok' | 'dead' | 'unknown' {
  const thread = read.thread;
  if (thread === null || thread === 'unknown') return 'unknown';
  if (thread === 'missing' || thread === 'archived') return 'dead';
  if (threadBusy(thread)) return 'ok';
  if (!judgedPhase(read) || (blocked(read) && !restartLabelOwned(read))) return 'ok';
  if (thread.newestTurn === 'failed') return 'dead';
  const at = activityOf(thread);
  return at === null ? 'unknown' : now.getTime() - at > STUCK_MS ? 'dead' : 'ok';
}
