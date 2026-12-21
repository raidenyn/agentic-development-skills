// Generated from modules/execution/src/conductor/lib/care.mts by scripts/build.mts. Do not edit.
const HEAD_REVIEW = 'head-review';
const MAX_SHORT_WAITS = 5;
const HANDLED_AT = {
  check: 1,
  conflict: 1,
  comment: 1,
  draft: 2,
  unreviewed: 2,
};
const NOT_READY_MERGE_STATES = new Set(['BLOCKED', 'DIRTY', 'DRAFT']);

/** A fresh care state, as a run's first care round starts with. */
export function newCareState() {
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

/** The first care round: the implement done's head counts as tried for arming only when it is covered. */
export function seedTried(read, s, head) {
  if (!read.covered || s.armTried.includes(head)) return;
  s.armTried.push(head);
}

// The required names that count for the checks: `head-review` only on a covered head.
function requiredNames(read) {
  return read.required.filter((name) => name !== HEAD_REVIEW || read.covered);
}

// A failed `head-review` that completed before the last care turn ended stays pending for five short waits.
function headReviewPending(check, read, s) {
  if (check.name !== HEAD_REVIEW || !read.covered) return false;
  if (check.completedAt === null || s.lastTurnEnded === null) return false;
  const completed = Date.parse(check.completedAt);
  const ended = Date.parse(s.lastTurnEnded);
  if (!(completed < ended)) return false;
  return (s.shortWaits[read.head] ?? 0) < MAX_SHORT_WAITS;
}

function resultStatus(check, read, s) {
  if (check.bucket === 'fail' || check.bucket === 'cancel') {
    return headReviewPending(check, read, s) ? 'pending' : 'failed';
  }
  return check.bucket === 'pass' || check.bucket === 'skipping' ? 'passed' : 'pending';
}

// The check results that count: `gh pr checks --required` lists required checks; `head-review` is left out uncovered.
function countedChecks(read) {
  return read.checks.filter((check) => check.name !== HEAD_REVIEW || read.covered);
}

/** How the required checks stand: a required name with no result is pending, and a failed check wins over a pending one. */
export function checksOf(read, s) {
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

function failedChecks(read, s) {
  return countedChecks(read).filter((check) => resultStatus(check, read, s) === 'failed');
}

const oneLine = (...parts) => parts.filter((part) => part !== null && part.length > 0).join(' ');

function checkItem(read, check) {
  return {
    kind: 'check',
    key: `check@${read.head}/${check.name}/${check.completedAt ?? ''}`,
    text: oneLine(check.name, check.link),
  };
}

function conflictItem(read) {
  return {
    kind: 'conflict',
    key: `conflict@${read.head}/${read.baseTip}`,
    text: oneLine(read.head, read.baseTip),
  };
}

function remarkItem(remark) {
  return { kind: 'comment', key: remark.key, text: remark.url };
}

function draftItem(read) {
  return { kind: 'draft', key: `draft@${read.head}`, text: read.head };
}

function unreviewedItem(read) {
  return { kind: 'unreviewed', key: `unreviewed@${read.head}`, text: read.head };
}

function isHandled(key, kind, s) {
  return (s.handled[key] ?? 0) >= HANDLED_AT[kind];
}

function uniqueByKey(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.key)) return false;
    seen.add(item.key);
    return true;
  });
}

/** Every open case of the read, handled or not: a state case stays open while its condition holds, a handled comment closes. */
export function careItems(read, s) {
  const passed = checksOf(read, s) === 'passed';
  const items = failedChecks(read, s).map((check) => checkItem(read, check));
  if (read.mergeable === 'CONFLICTING') items.push(conflictItem(read));
  for (const remark of read.remarks) {
    if (!isHandled(remark.key, 'comment', s)) items.push(remarkItem(remark));
  }
  if (read.draft && passed && read.mergeable !== 'CONFLICTING') items.push(draftItem(read));
  if (!read.covered && !read.draft && passed && read.mergeable !== 'CONFLICTING') items.push(unreviewedItem(read));
  return uniqueByKey(items);
}

function reportedPending(read) {
  return countedChecks(read).some((check) => check.bucket === 'pending');
}

function checksWait(read, s) {
  if (reportedPending(read) && !s.instantWait.includes(read.head)) return 'engine';
  return (s.shortWaits[read.head] ?? 0) < MAX_SHORT_WAITS ? 'short' : 'long';
}

function reviewReady(review) {
  return review === 'APPROVED' || review === '';
}

function mergeReady(read) {
  if (read.draft || read.mergeable !== 'MERGEABLE' || !reviewReady(read.review)) return false;
  return !NOT_READY_MERGE_STATES.has(read.mergeState);
}

// "Otherwise ready": no draft, mergeable, checks passed, approved or no review decision, merge state clear, covered, no case.
function otherwiseReady(read, s, open) {
  if (!read.covered || open.length > 0) return false;
  return mergeReady(read) && checksOf(read, s) === 'passed';
}

function armReady(read, s, open) {
  if (read.draft || read.mergeable !== 'MERGEABLE') return false;
  return checksOf(read, s) === 'passed' && open.length === 0;
}

function autoOffRow(read, _s, _open) {
  return read.autoMerge && !read.covered ? { kind: 'auto-off' } : null;
}

function turnRow(_read, s, open) {
  const cases = open.filter((item) => !isHandled(item.key, item.kind, s));
  return cases.length > 0 ? { kind: 'turn', cases } : null;
}

// Any required check pending or unreported: a handled failure must not hide a pending check from row 4.
export function unresolvedChecks(read, s) {
  if (countedChecks(read).some((check) => resultStatus(check, read, s) === 'pending')) return true;
  return requiredNames(read).some((name) => !read.checks.some((check) => check.name === name));
}

function checksRow(read, s, _open) {
  return unresolvedChecks(read, s) ? { kind: 'checks', wait: checksWait(read, s) } : null;
}

function updateRow(read, s, open) {
  if (read.behindBy <= 0 || !otherwiseReady(read, s, open)) return null;
  const tried = `${read.head}/${read.baseTip}`;
  return s.updateTried.includes(tried) ? null : { kind: 'update' };
}

function armRow(read, s, open) {
  if (read.autoMerge || !read.covered || s.armTried.includes(read.head)) return null;
  return armReady(read, s, open) ? { kind: 'arm' } : null;
}

function reviewerRow(read, s, _open) {
  return !read.reviewerAsked && !s.reviewerTried ? { kind: 'reviewer' } : null;
}

// The care decision table after row 1: each row answers null when its condition does not hold.
const ROWS = [autoOffRow, turnRow, checksRow, updateRow, armRow, reviewerRow];

function notifyItems(open, s) {
  const notified = new Set(s.notified);
  const handled = open.filter((item) => isHandled(item.key, item.kind, s) && !notified.has(item.key));
  return uniqueByKey(handled);
}

function waitAction(read, s, open) {
  return { kind: 'wait', short: read.mergeable === 'UNKNOWN', notify: notifyItems(open, s) };
}

/** The one action a care round takes: the first row of the care decision table that holds. */
export function decideCare(read, s) {
  if (read.state === 'merged') return { kind: 'merged' };
  if (read.state === 'closed') return { kind: 'closed' };
  const open = careItems(read, s);
  for (const row of ROWS) {
    const action = row(read, s, open);
    if (action !== null) return action;
  }
  return waitAction(read, s, open);
}

/** Whether a care write's own condition still holds on the fresh read: same head, open, and the write's own fields. */
export function writeCondition(write, read, fresh) {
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
