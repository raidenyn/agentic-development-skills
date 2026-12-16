import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CareCheck, CareItem, CareRead, CareState, CareWrite, FreshCare } from './conductor.types.mts';
import { careItems, checksOf, decideCare, newCareState, seedTried, writeCondition } from './care.mts';

const HEAD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BASE_TIP = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const CHECK_LINK = 'https://github.com/o/r/pull/3/checks';
const CHECK_TIME = '2026-12-15T09:00:00Z';
const TURN_END = '2026-12-15T10:00:00Z';
const COMMENT_URL = 'https://github.com/o/r/pull/3#issuecomment-1';
const REVIEW_URL = 'https://github.com/o/r/pull/3#pullrequestreview-2';
const INLINE_URL = 'https://github.com/o/r/pull/3#discussion_r3';

const check = (name: string, bucket: string, over: Partial<CareCheck> = {}): CareCheck => ({
  name,
  bucket,
  link: `${CHECK_LINK}/${name}`,
  completedAt: bucket === 'pending' ? null : CHECK_TIME,
  ...over,
});

function read(over: Partial<CareRead> = {}): CareRead {
  return {
    state: 'open',
    number: 3,
    url: 'https://github.com/o/r/pull/3',
    head: HEAD,
    baseTip: BASE_TIP,
    behindBy: 0,
    draft: false,
    mergeable: 'MERGEABLE',
    mergeState: 'CLEAN',
    review: 'APPROVED',
    autoMerge: true,
    covered: true,
    reviewerAsked: true,
    required: ['test'],
    checks: [check('test', 'pass')],
    remarks: [],
    ...over,
  };
}

const wait = (short = false, notify: CareItem[] = []) => ({ kind: 'wait', short, notify });
const checkItem = (name: string, completedAt: string | null = CHECK_TIME): CareItem => ({
  kind: 'check',
  key: `check@${HEAD}/${name}/${completedAt}`,
  text: `${name} ${CHECK_LINK}/${name}`,
});
const conflictItem = (): CareItem => ({
  kind: 'conflict',
  key: `conflict@${HEAD}/${BASE_TIP}`,
  text: `${HEAD} ${BASE_TIP}`,
});
const draftItem = (): CareItem => ({ kind: 'draft', key: `draft@${HEAD}`, text: HEAD });
const unreviewedItem = (): CareItem => ({ kind: 'unreviewed', key: `unreviewed@${HEAD}`, text: HEAD });
const remarkItem = (key: string, url: string): CareItem => ({ kind: 'comment', key, text: url });

// ---- the ready baseline and the care decision table ----

test('ready read waits with no short wait or notice', () => {
  assert.deepEqual(decideCare(read(), newCareState()), wait());
});

test('merged and closed end the run', () => {
  const s = newCareState();
  assert.deepEqual(decideCare({ state: 'merged' }, s), { kind: 'merged' });
  assert.deepEqual(decideCare({ state: 'closed' }, s), { kind: 'closed' });
});

test('auto-merge on with an uncovered head turns auto-merge off', () => {
  assert.deepEqual(decideCare(read({ autoMerge: true, covered: false }), newCareState()), { kind: 'auto-off' });
});

test('one turn gets every unhandled case at once', () => {
  const failed = check('test', 'fail', { completedAt: CHECK_TIME });
  const r = read({
    checks: [failed],
    remarks: [
      { key: 'comment/1', url: COMMENT_URL },
      { key: 'inline/3', url: INLINE_URL },
    ],
  });
  const action = decideCare(r, newCareState());
  assert.deepEqual(action, {
    kind: 'turn',
    cases: [checkItem('test'), remarkItem('comment/1', COMMENT_URL), remarkItem('inline/3', INLINE_URL)],
  });
});

test('pending required check waits on the engine', () => {
  const r = read({ checks: [check('test', 'pending')] });
  assert.deepEqual(decideCare(r, newCareState()), { kind: 'checks', wait: 'engine' });
});

test('a required check with no result is pending, waits short, and gives no draft turn', () => {
  const r = read({ draft: true, required: ['test'], checks: [] });
  const s = newCareState();
  assert.equal(checksOf(r, s), 'pending');
  assert.deepEqual(careItems(r, s), []);
  assert.deepEqual(decideCare(r, s), { kind: 'checks', wait: 'short' });
});

test('a failed check and a pending one together give a turn', () => {
  const r = read({
    required: ['a', 'b'],
    checks: [check('a', 'fail'), check('b', 'pending')],
  });
  const s = newCareState();
  assert.equal(checksOf(r, s), 'failed');
  assert.deepEqual(decideCare(r, s), { kind: 'turn', cases: [checkItem('a')] });
});

test('a handled failed check beside a pending check still waits for checks', () => {
  const r = read({
    required: ['a', 'b'],
    checks: [check('a', 'fail'), check('b', 'pending')],
  });
  const s = newCareState();
  s.handled[`check@${HEAD}/a/${CHECK_TIME}`] = 1;
  assert.deepEqual(decideCare(r, s), { kind: 'checks', wait: 'engine' });
  const instant = newCareState();
  instant.handled[`check@${HEAD}/a/${CHECK_TIME}`] = 1;
  instant.instantWait.push(HEAD);
  assert.deepEqual(decideCare(r, instant), { kind: 'checks', wait: 'short' });
  instant.shortWaits[HEAD] = 5;
  assert.deepEqual(decideCare(r, instant), { kind: 'checks', wait: 'long' });
});

test('a handled failed check beside an unreported required check waits short with no notice or reviewer', () => {
  const r = read({
    reviewerAsked: false,
    required: ['a', 'b'],
    checks: [check('a', 'fail')],
  });
  const s = newCareState();
  s.handled[`check@${HEAD}/a/${CHECK_TIME}`] = 1;
  assert.deepEqual(decideCare(r, s), { kind: 'checks', wait: 'short' });
});

test('a checks wait is short after an instant wait and long after five short waits', () => {
  const pending = read({ checks: [check('test', 'pending')] });
  const instant = newCareState();
  instant.instantWait.push(HEAD);
  assert.deepEqual(decideCare(pending, instant), { kind: 'checks', wait: 'short' });
  const four = newCareState();
  four.instantWait.push(HEAD);
  four.shortWaits[HEAD] = 4;
  assert.deepEqual(decideCare(pending, four), { kind: 'checks', wait: 'short' });
  const five = newCareState();
  five.instantWait.push(HEAD);
  five.shortWaits[HEAD] = 5;
  assert.deepEqual(decideCare(pending, five), { kind: 'checks', wait: 'long' });
  const missing = read({ required: ['test'], checks: [] });
  const short = newCareState();
  short.shortWaits[HEAD] = 4;
  assert.deepEqual(decideCare(missing, short), { kind: 'checks', wait: 'short' });
  short.shortWaits[HEAD] = 5;
  assert.deepEqual(decideCare(missing, short), { kind: 'checks', wait: 'long' });
});

test('behind and otherwise ready updates once for the head and base tip', () => {
  const r = read({ behindBy: 1 });
  const s = newCareState();
  assert.deepEqual(decideCare(r, s), { kind: 'update' });
  s.updateTried.push(`${HEAD}/${BASE_TIP}`);
  assert.deepEqual(decideCare(r, s), wait());
});

test('behind without an approval gives no update', () => {
  const action = decideCare(read({ behindBy: 1, review: 'REVIEW_REQUIRED' }), newCareState());
  assert.deepEqual(action, wait());
});

test('a BLOCKED merge state gives no update', () => {
  const action = decideCare(read({ behindBy: 1, mergeState: 'BLOCKED' }), newCareState());
  assert.deepEqual(action, wait());
});

test('auto-merge off on a covered, untried head arms', () => {
  assert.deepEqual(decideCare(read({ autoMerge: false }), newCareState()), { kind: 'arm' });
});

test('mergeable UNKNOWN waits short and does not arm', () => {
  const action = decideCare(read({ autoMerge: false, mergeable: 'UNKNOWN' }), newCareState());
  assert.deepEqual(action, wait(true));
});

test('no reviewer asked and not tried requests the owner', () => {
  assert.deepEqual(decideCare(read({ reviewerAsked: false }), newCareState()), { kind: 'reviewer' });
});

test('the reviewer request is not repeated once tried', () => {
  const s = newCareState();
  s.reviewerTried = true;
  assert.deepEqual(decideCare(read({ reviewerAsked: false }), s), wait());
});

// ---- tried heads and scenarios ----

test('seedTried adds a covered head once and leaves an uncovered head out', () => {
  const s = newCareState();
  seedTried(read({ covered: true }), s, HEAD);
  seedTried(read({ covered: true }), s, HEAD);
  assert.deepEqual(s.armTried, [HEAD]);
  const other = newCareState();
  seedTried(read({ covered: false }), other, HEAD);
  assert.deepEqual(other.armTried, []);
});

test('implement head not covered is not seeded as tried and arms after the review turns', () => {
  const s = newCareState();
  const uncovered = read({ autoMerge: false, covered: false });
  seedTried(uncovered, s, HEAD);
  assert.deepEqual(s.armTried, []);
  assert.deepEqual(decideCare(uncovered, s), { kind: 'turn', cases: [unreviewedItem()] });
  s.handled[`unreviewed@${HEAD}`] = 1;
  assert.deepEqual(decideCare(uncovered, s), { kind: 'turn', cases: [unreviewedItem()] });
  s.handled[`unreviewed@${HEAD}`] = 2;
  assert.deepEqual(decideCare(uncovered, s), wait(false, [unreviewedItem()]));
  const reviewed = read({ autoMerge: false, covered: true });
  assert.deepEqual(decideCare(reviewed, s), { kind: 'arm' });
});

test('a covered head of the implement done is already tried for arming', () => {
  const s = newCareState();
  const first = read({ autoMerge: false, covered: true });
  seedTried(first, s, HEAD);
  assert.deepEqual(decideCare(first, s), wait());
});

test('a head a care turn took out of the tried set arms again', () => {
  const s = newCareState();
  s.armTried.push(HEAD);
  s.armTried = s.armTried.filter((head) => head !== HEAD);
  assert.deepEqual(decideCare(read({ autoMerge: false }), s), { kind: 'arm' });
});

test('the owner turning auto-merge off leaves the tried head unarmed', () => {
  const s = newCareState();
  s.armTried.push(HEAD);
  assert.deepEqual(decideCare(read({ autoMerge: false }), s), wait());
});

test('a handled conflict blocks update and arming and gives one notice', () => {
  const key = `conflict@${HEAD}/${BASE_TIP}`;
  const s = newCareState();
  s.handled[key] = 1;
  assert.deepEqual(decideCare(read({ behindBy: 1, mergeable: 'CONFLICTING' }), s), wait(false, [conflictItem()]));
  assert.deepEqual(decideCare(read({ autoMerge: false, mergeable: 'CONFLICTING' }), s), wait(false, [conflictItem()]));
  s.notified.push(key);
  assert.deepEqual(decideCare(read({ mergeable: 'CONFLICTING' }), s), wait());
  assert.deepEqual(s.notified, [key]);
});

test('a handled comment blocks neither the update nor arming', () => {
  const r = read({ behindBy: 1, remarks: [{ key: 'comment/1', url: COMMENT_URL }] });
  const s = newCareState();
  s.handled['comment/1'] = 1;
  assert.deepEqual(decideCare(r, s), { kind: 'update' });
  const arming = read({ autoMerge: false, remarks: [{ key: 'comment/1', url: COMMENT_URL }] });
  assert.deepEqual(decideCare(arming, s), { kind: 'arm' });
});

test('a draft case is given twice and then only notified', () => {
  const key = `draft@${HEAD}`;
  const r = read({ draft: true });
  const s = newCareState();
  assert.deepEqual(decideCare(r, s), { kind: 'turn', cases: [draftItem()] });
  s.handled[key] = 1;
  assert.deepEqual(decideCare(r, s), { kind: 'turn', cases: [draftItem()] });
  s.handled[key] = 2;
  assert.deepEqual(decideCare(r, s), wait(false, [draftItem()]));
  s.notified.push(key);
  assert.deepEqual(decideCare(r, s), wait());
});

test('a rerun failure on the same head gives a new check turn', () => {
  const later = '2026-12-15T11:00:00Z';
  const first = read({ checks: [check('test', 'fail', { completedAt: CHECK_TIME })] });
  const s = newCareState();
  s.handled[`check@${HEAD}/test/${CHECK_TIME}`] = 1;
  assert.deepEqual(decideCare(first, s), wait(false, [checkItem('test')]));
  s.notified.push(`check@${HEAD}/test/${CHECK_TIME}`);
  assert.deepEqual(decideCare(first, s), wait());
  const rerun = read({ checks: [check('test', 'fail', { completedAt: later })] });
  assert.deepEqual(decideCare(rerun, s), { kind: 'turn', cases: [checkItem('test', later)] });
});

// ---- cases and checks ----

test('every remark is a comment case whose text holds only its link', () => {
  const r = read({
    remarks: [
      { key: 'comment/1', url: COMMENT_URL },
      { key: 'review/2', url: REVIEW_URL },
      { key: 'inline/3', url: INLINE_URL },
    ],
  });
  const items = careItems(r, newCareState());
  assert.deepEqual(items, [
    remarkItem('comment/1', COMMENT_URL),
    remarkItem('review/2', REVIEW_URL),
    remarkItem('inline/3', INLINE_URL),
  ]);
  for (const item of items) assert.equal(item.kind, 'comment');
});

test('no remark from the read gives no comment case', () => {
  const s = newCareState();
  assert.deepEqual(careItems(read({ remarks: [] }), s), []);
  assert.deepEqual(decideCare(read({ remarks: [] }), s), wait());
});

test('head review failure on an uncovered head turns for the uncovered head only', () => {
  const r = read({
    autoMerge: false,
    covered: false,
    required: ['head-review', 'test'],
    checks: [check('head-review', 'fail'), check('test', 'pass')],
  });
  const s = newCareState();
  assert.equal(checksOf(r, s), 'passed');
  assert.deepEqual(careItems(r, s), [unreviewedItem()]);
  assert.deepEqual(decideCare(r, s), { kind: 'turn', cases: [unreviewedItem()] });
});

test('head review failure on a covered head is a failed check with no prior turn end', () => {
  const r = read({
    covered: true,
    required: ['head-review'],
    checks: [check('head-review', 'fail')],
  });
  const s = newCareState();
  assert.equal(checksOf(r, s), 'failed');
  assert.deepEqual(decideCare(r, s), { kind: 'turn', cases: [checkItem('head-review')] });
});

test('head review failure before the last turn ended is pending for five checks waits', () => {
  const failed = check('head-review', 'fail', { completedAt: CHECK_TIME });
  const r = read({ covered: true, required: ['head-review'], checks: [failed] });
  const s = newCareState();
  s.lastTurnEnded = TURN_END;
  assert.equal(checksOf(r, s), 'pending');
  assert.deepEqual(careItems(r, s), []);
  assert.deepEqual(decideCare(r, s), { kind: 'checks', wait: 'short' });
  s.shortWaits[HEAD] = 4;
  assert.equal(checksOf(r, s), 'pending');
  s.shortWaits[HEAD] = 5;
  assert.equal(checksOf(r, s), 'failed');
  assert.deepEqual(decideCare(r, s), { kind: 'turn', cases: [checkItem('head-review')] });
});

test('a head review failure that ended after the last turn is already failed', () => {
  const failed = check('head-review', 'fail', { completedAt: TURN_END });
  const r = read({ covered: true, required: ['head-review'], checks: [failed] });
  const s = newCareState();
  s.lastTurnEnded = CHECK_TIME;
  assert.equal(checksOf(r, s), 'failed');
});

test('a cancelled required check is a failed check', () => {
  const r = read({ required: ['test'], checks: [check('test', 'cancel')] });
  const s = newCareState();
  assert.equal(checksOf(r, s), 'failed');
  assert.deepEqual(decideCare(r, s), { kind: 'turn', cases: [checkItem('test')] });
});

test('a base that requires nothing is passed', () => {
  const r = read({ required: [], checks: [] });
  const s = newCareState();
  assert.equal(checksOf(r, s), 'passed');
  assert.deepEqual(careItems(r, s), []);
  assert.deepEqual(decideCare(r, s), wait());
});

test('passing and skipping required checks are passed', () => {
  const r = read({
    required: ['a', 'b'],
    checks: [check('a', 'pass'), check('b', 'skipping')],
  });
  assert.equal(checksOf(r, newCareState()), 'passed');
});

test('draft and unreviewed cases need passed checks, no conflict and their own draft state', () => {
  const s = newCareState();
  assert.deepEqual(careItems(read({ draft: true }), s), [draftItem()]);
  assert.deepEqual(careItems(read({ covered: false }), s), [unreviewedItem()]);
  assert.deepEqual(careItems(read({ draft: true, covered: false }), s), [draftItem()]);
  assert.deepEqual(careItems(read({ draft: true, checks: [check('test', 'pending')] }), s), []);
  assert.deepEqual(careItems(read({ covered: false, required: ['test'], checks: [] }), s), []);
  assert.deepEqual(careItems(read({ draft: true, mergeable: 'CONFLICTING' }), s), [conflictItem()]);
  assert.deepEqual(careItems(read({ covered: false, mergeable: 'CONFLICTING' }), s), [conflictItem()]);
});

test('careItems keeps handled state cases open and closes a handled comment', () => {
  const s = newCareState();
  s.handled[`conflict@${HEAD}/${BASE_TIP}`] = 1;
  s.handled['comment/1'] = 1;
  const r = read({
    mergeable: 'CONFLICTING',
    remarks: [{ key: 'comment/1', url: COMMENT_URL }],
  });
  assert.deepEqual(careItems(r, s), [conflictItem()]);
});

test('decideCare changes no part of the state it reads', () => {
  const s = newCareState();
  s.handled[`conflict@${HEAD}/${BASE_TIP}`] = 1;
  s.notified = [];
  const before = structuredClone(s) as CareState;
  decideCare(read({ mergeable: 'CONFLICTING' }), s);
  assert.deepEqual(s, before);
});

// ---- the fresh read before a care write ----

const fresh = (over: Partial<FreshCare> = {}): FreshCare => ({
  state: 'OPEN',
  head: HEAD,
  draft: false,
  mergeable: 'MERGEABLE',
  autoMerge: false,
  behindBy: null,
  review: 'APPROVED',
  mergeState: 'CLEAN',
  ...over,
});

const holds = (write: CareWrite, over: Partial<FreshCare> = {}, readOver: Partial<CareRead> = {}): boolean =>
  writeCondition(write, read(readOver), fresh(over));

test('a care write holds only while its head is still the round head and the pull request is open', () => {
  for (const write of ['update', 'arm', 'auto-off', 'reviewer'] as const) {
    assert.equal(holds(write, { head: 'b'.repeat(40), behindBy: 1, autoMerge: true }, { autoMerge: true }), false);
    assert.equal(holds(write, { state: 'MERGED', behindBy: 1, autoMerge: true }, { autoMerge: true }), false);
  }
});

test('an update holds only when the branch is still behind and the pull request is still mergeable', () => {
  assert.equal(holds('update', { behindBy: 1 }), true);
  assert.equal(holds('update', { behindBy: 0 }), false);
  assert.equal(holds('update', { behindBy: null }), false);
  assert.equal(holds('update', { behindBy: 1, draft: true }), false);
  assert.equal(holds('update', { behindBy: 1, mergeable: 'CONFLICTING' }), false);
});

test('an update holds only while the review decision and merge state still match', () => {
  assert.equal(holds('update', { behindBy: 1, review: 'CHANGES_REQUESTED' }), false);
  assert.equal(holds('update', { behindBy: 1, mergeState: 'BLOCKED' }), false);
  assert.equal(holds('update', { behindBy: 1, review: 'APPROVED', mergeState: 'CLEAN' }), true);
});

test('an arm holds only while auto-merge is off and the pull request is mergeable', () => {
  assert.equal(holds('arm'), true);
  assert.equal(holds('arm', { autoMerge: true }), false);
  assert.equal(holds('arm', { draft: true }), false);
  assert.equal(holds('arm', { mergeable: 'UNKNOWN' }), false);
});

test('turning auto-merge off holds only while auto-merge is on; a reviewer is asked on any open pull request', () => {
  assert.equal(holds('auto-off', { autoMerge: true }), true);
  assert.equal(holds('auto-off', { autoMerge: false }), false);
  assert.equal(holds('reviewer'), true);
  assert.equal(holds('reviewer', { reviewerAsked: true }), false);
});
