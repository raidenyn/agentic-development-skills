import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CareCheck, CareRead, CareWrite, FreshCare } from './conductor.types.mts';
import { checksOf, failedCheck, writeCondition } from './care.mts';

const HEAD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BASE_TIP = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const CHECK_LINK = 'https://github.com/o/r/pull/3/checks';
const CHECK_TIME = '2026-12-15T09:00:00Z';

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

const checked = (required: string[], checks: CareCheck[], covered = true) =>
  checksOf(read({ required, checks, covered }));

test('passing and skipping required checks are passed; a pending or missing one is pending; a failed one wins', () => {
  assert.equal(checked(['a', 'b'], [check('a', 'pass'), check('b', 'skipping')]), 'passed');
  assert.equal(checked(['a', 'b'], [check('a', 'pass'), check('b', 'pending')]), 'pending');
  assert.equal(checked(['a', 'b'], [check('a', 'pass')]), 'pending');
  for (const bucket of ['fail', 'cancel']) {
    assert.equal(checked(['a', 'b'], [check('a', 'pending'), check('b', bucket)]), 'failed', bucket);
  }
});

test('the head review check counts only on a covered head', () => {
  const failed = [check('test', 'pass'), check('head-review', 'fail')];
  assert.equal(checked(['test', 'head-review'], failed), 'failed');
  assert.equal(checked(['test', 'head-review'], failed, false), 'passed');
  assert.equal(checked(['test', 'head-review'], [check('test', 'pass')]), 'pending');
  assert.equal(checked(['test', 'head-review'], [check('test', 'pass')], false), 'passed');
  assert.equal(failedCheck(read({ checks: failed }))?.name, 'head-review');
  assert.equal(failedCheck(read({ checks: failed, covered: false })), null);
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
