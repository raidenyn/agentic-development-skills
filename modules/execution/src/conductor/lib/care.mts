import type { CareCheck, CareRead, CareState, CareWrite, FreshCare } from './conductor.types.mts';

const HEAD_REVIEW = 'head-review';
const MAX_SHORT_WAITS = 5;
const NOT_READY_MERGE_STATES = new Set(['BLOCKED', 'DIRTY', 'DRAFT']);

/** A fresh care state, as a run's first care round starts with. */
export function newCareState(): CareState {
  return {
    handled: {},
    armTried: [],
    updateTried: [],
    reviewerTried: false,
    notified: [],
    shortWaits: {},
    instantWait: [],
    earlyChecks: null,
    lastTurnEnded: null,
  };
}

// The required names that count for the checks: `head-review` only on a covered head.
function requiredNames(read: CareRead): string[] {
  return read.required.filter((name) => name !== HEAD_REVIEW || read.covered);
}

// A failed `head-review` that completed before the last care turn ended stays pending for five short waits.
function headReviewPending(check: CareCheck, read: CareRead, s: CareState): boolean {
  if (check.name !== HEAD_REVIEW || !read.covered) return false;
  if (check.completedAt === null || s.lastTurnEnded === null) return false;
  const completed = Date.parse(check.completedAt);
  const ended = Date.parse(s.lastTurnEnded);
  if (!(completed < ended)) return false;
  return (s.shortWaits[read.head] ?? 0) < MAX_SHORT_WAITS;
}

function resultStatus(check: CareCheck, read: CareRead, s: CareState): 'failed' | 'pending' | 'passed' {
  if (check.bucket === 'fail' || check.bucket === 'cancel') {
    return headReviewPending(check, read, s) ? 'pending' : 'failed';
  }
  return check.bucket === 'pass' || check.bucket === 'skipping' ? 'passed' : 'pending';
}

// The check results that count: `gh pr checks --required` lists required checks; `head-review` is left out uncovered.
function countedChecks(read: CareRead): CareCheck[] {
  return read.checks.filter((check) => check.name !== HEAD_REVIEW || read.covered);
}

/** How the required checks stand: a required name with no result is pending, and a failed check wins over a pending one. */
export function checksOf(read: CareRead, s: CareState): 'failed' | 'pending' | 'passed' {
  let pending = false;
  for (const check of countedChecks(read)) {
    const status = resultStatus(check, read, s);
    if (status === 'failed') return 'failed';
    if (status === 'pending') pending = true;
  }
  for (const name of requiredNames(read)) {
    if (!read.checks.some((check) => check.name === name)) pending = true;
  }
  return pending ? 'pending' : 'passed';
}

function failedChecks(read: CareRead, s: CareState): CareCheck[] {
  return countedChecks(read).filter((check) => resultStatus(check, read, s) === 'failed');
}

/** The first required check that failed or was cancelled, or null. */
export function failedCheck(read: CareRead): CareCheck | null {
  return failedChecks(read, newCareState())[0] ?? null;
}

function reviewReady(review: string): boolean {
  return review === 'APPROVED' || review === '';
}

/** Whether GitHub would merge it but for the checks and the base: no draft, mergeable, not blocked, no review missing. */
export function mergeReady(read: CareRead): boolean {
  if (read.draft || read.mergeable !== 'MERGEABLE' || !reviewReady(read.review)) return false;
  return !NOT_READY_MERGE_STATES.has(read.mergeState);
}

/** Whether a care write's own condition still holds on the fresh read: same head, open, and the write's own fields. */
export function writeCondition(write: CareWrite, read: CareRead, fresh: FreshCare): boolean {
  if (fresh.state !== 'OPEN' || fresh.head !== read.head) return false;
  switch (write) {
    case 'update':
      return (
        fresh.behindBy !== null &&
        fresh.behindBy > 0 &&
        !fresh.draft &&
        fresh.mergeable === 'MERGEABLE' &&
        fresh.review === read.review &&
        fresh.mergeState === read.mergeState
      );
    case 'arm':
      return !fresh.autoMerge && !fresh.draft && fresh.mergeable === 'MERGEABLE';
    case 'auto-off':
      return fresh.autoMerge;
    case 'reviewer':
      return fresh.reviewerAsked !== true;
  }
}
