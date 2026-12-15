import type { ItemRead, RunInfo, ThreadShow } from './conductor.types.mts';

/** The fixed idle limit of "Stuck threads": a thread with no activity for this long is dead. */
export const STUCK_MS = 60 * 60 * 1000;
/** The run phases Stuck judges: a plan or implement item may be restarted, a care item may not. */
const STUCK_PHASES = ['plan', 'implement'];
const BLOCKED = 'blocked';

/** Whether the item carries the label `blocked`, whatever its case. */
function blocked(read: ItemRead): boolean {
  return read.item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/** Whether the item is in a phase Stuck may judge. */
function judgedPhase(read: ItemRead): boolean {
  return STUCK_PHASES.includes(read.item.runPhase?.name ?? '');
}

/**
 * Whether the thread is busy in a way that is never stuck: a turn running, a request waiting for an answer, or
 * background work the thread still holds.
 */
function busy(thread: ThreadShow): boolean {
  if (thread.activeRunId !== null || thread.status === 'running') return true;
  return thread.pendingRequestCount > 0 || thread.pendingBackgroundTasks > 0;
}

/** When a run started and ended, as milliseconds; a stamp that cannot be read is no time at all. */
function times(run: RunInfo): number[] {
  return [run.startedAt, run.endedAt ?? ''].flatMap((stamp) => {
    const at = Date.parse(stamp);
    return Number.isFinite(at) ? [at] : [];
  });
}

/**
 * The thread's newest activity: the newest time of the item's runs. The thread's own `updatedAt` is never read, and a
 * thread no run of the item accounts for has no time to judge.
 */
export function newestActivity(runs: readonly RunInfo[]): number | null {
  const all = runs.flatMap(times);
  return all.length === 0 ? null : Math.max(...all);
}

/**
 * "Stuck threads" for one item: `dead` for a thread confirmed missing or archived, or one that is idle past the fixed
 * 60 minute limit; `ok` for a thread that runs, waits on a request or background work, or that belongs to an item Stuck
 * does not judge; and `unknown` for a failed or missing read, which decides nothing.
 *
 * A thread whose own status is `stopped` counts as a newest turn that ended stopped, which is dead at once. The item's
 * `blocked` label is an exemption, and so is Run phase `care`; the restart's own `blocked` is handled by the caller,
 * which never routes a restart's own label here.
 */
export function judgeStuck(read: ItemRead, now: Date): 'ok' | 'dead' | 'unknown' {
  const thread = read.thread;
  if (thread === null || thread === 'unknown') return 'unknown';
  if (thread === 'missing' || thread === 'archived') return 'dead';
  if (busy(thread)) return 'ok';
  if (!judgedPhase(read) || blocked(read)) return 'ok';
  if (thread.status === 'stopped') return 'dead';
  const newest = newestActivity(read.runs);
  return newest === null ? 'unknown' : now.getTime() - newest > STUCK_MS ? 'dead' : 'ok';
}
