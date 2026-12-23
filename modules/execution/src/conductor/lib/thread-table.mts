import { checksOf, failedCheck } from './care.mts';
import type { CareRead, Need, ThreadFacts, ThreadShow, ThreadVerdict } from './conductor.types.mts';

/** Whether the thread runs no turn, waits for no answer and has no background work. */
export function isIdle(thread: ThreadShow): boolean {
  return thread.activeRunId === null && thread.pendingBackgroundTasks === 0 && thread.pendingRequestCount === 0;
}

/** Whether code can see that the agent should arm auto-merge: everything passed and nobody asked GitHub to merge. */
function armable(pull: CareRead): boolean {
  return pull.covered && !pull.draft && !pull.autoMerge && pull.mergeable === 'MERGEABLE';
}

/** The need that holds only once every required check that counts has passed, or null. */
function needAfterChecks(pull: CareRead): Need | null {
  if (pull.draft) return { key: 'draft', text: `${pull.url} is a draft and its required checks passed` };
  if (!pull.covered) {
    return { key: 'uncovered', text: `no Head review line covers the head ${pull.head} of ${pull.url}` };
  }
  return null;
}

/** What an open pull request needs of its agent, the first that holds; null while it only waits. */
export function needOf(pull: CareRead): Need | null {
  const failed = failedCheck(pull);
  if (failed !== null) {
    return {
      key: `check:${failed.name}`,
      text: `the required check ${failed.name} of ${pull.url} failed: ${failed.link}`,
    };
  }
  if (pull.mergeable === 'CONFLICTING') return { key: 'conflict', text: `${pull.url} conflicts with its base branch` };
  const passed = checksOf(pull) === 'passed';
  const next = passed ? needAfterChecks(pull) : null;
  if (next !== null) return next;
  const remark = pull.remarks[0];
  if (remark !== undefined) return { key: `remark:${remark.key}`, text: `a comment has no answer yet: ${remark.url}` };
  if (!passed || !armable(pull)) return null;
  return { key: 'arm', text: `${pull.url} is reviewed and its checks passed, and auto-merge is off` };
}

/** The rows about the thread itself, which come before every row about the work; null when none holds. */
function threadRow(facts: ThreadFacts): ThreadVerdict | null {
  const { thread } = facts;
  if (facts.id.startsWith('workflow:')) return { row: 'gone', detail: 'a hidden thread of an earlier version' };
  if (thread.kind === 'missing') return { row: 'gone', detail: 'the thread is missing' };
  if (thread.kind === 'archived') return { row: 'gone', detail: 'the thread is archived' };
  if (thread.kind === 'unknown') return { row: 'unknown', detail: thread.detail };
  if (facts.foreign !== null) return { row: 'foreign', detail: facts.foreign };
  if (facts.pull === 'unknown') return { row: 'unknown', detail: 'the pull request cannot be read' };
  if (facts.plan === 'unknown') return { row: 'unknown', detail: 'the plan cannot be read' };
  return isIdle(thread.thread) ? null : { row: 'busy' };
}

function switchDue(facts: ThreadFacts): boolean {
  if (facts.item !== null || facts.runPhase !== 'plan') return false;
  if (facts.applySent) return true;
  return facts.pull === 'none' && typeof facts.plan === 'object' && facts.plan.ok;
}

/** The one row of the thread table that holds for an item. Time plays no part: it only decides the row's action. */
export function judgeThread(facts: ThreadFacts): ThreadVerdict {
  const first = threadRow(facts);
  if (first !== null) return first;
  if (switchDue(facts)) return { row: 'switch' };
  const pull = facts.item === null && typeof facts.pull === 'object' ? facts.pull : null;
  const need = pull === null ? null : needOf(pull);
  if (need !== null) return { row: 'needs', need };
  if (facts.thread.kind === 'live' && facts.thread.thread.newestTurn === 'failed') return { row: 'failed' };
  if (pull !== null) return { row: 'waits' };
  return facts.open ? { row: 'open', need: facts.open } : { row: 'quiet' };
}
