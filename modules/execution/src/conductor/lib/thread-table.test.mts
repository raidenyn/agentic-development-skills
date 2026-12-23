import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isIdle, judgeThread, needOf } from './thread-table.mts';
import type { CareRead, ThreadFacts, ThreadShow } from './conductor.types.mts';

const show = (over: Partial<ThreadShow> = {}): ThreadShow => ({
  id: 'mcp:1',
  title: 'o/r#7 attempt 1',
  branch: 'feat/7',
  archived: false,
  settled: false,
  status: 'completed',
  worktreePath: '/w/7',
  projectId: 'p1',
  providerInstanceId: 'claudeAgent',
  model: 'm',
  activeRunId: null,
  lastActivityAt: '2026-12-22T08:00:00Z',
  newestTurn: 'done',
  pendingBackgroundTasks: 0,
  pendingRequestCount: 0,
  pullRequests: [],
  messages: [],
  ...over,
});

const pull = (over: Partial<CareRead> = {}): CareRead => ({
  state: 'open',
  number: 3,
  url: 'https://github.com/o/r/pull/3',
  head: 'h1',
  baseTip: 'b1',
  behindBy: 0,
  draft: false,
  mergeable: 'MERGEABLE',
  mergeState: 'CLEAN',
  review: 'APPROVED',
  autoMerge: true,
  covered: true,
  reviewerAsked: true,
  required: ['ci'],
  checks: [check('ci', 'pass')],
  remarks: [],
  ...over,
});

function check(name: string, bucket: string) {
  return { name, bucket, link: `https://ci/${name}`, completedAt: null };
}

const PLAN = { ok: true, head: 'h1', change: 'greet', folder: 'openspec/changes/greet/' } as const;
const facts = (over: Partial<ThreadFacts> = {}): ThreadFacts => ({
  item: null,
  runPhase: 'care',
  id: 'mcp:1',
  thread: { kind: 'live', thread: show() },
  pull: pull(),
  applySent: false,
  foreign: null,
  ...over,
});
const live = (over: Partial<ThreadShow>): ThreadFacts['thread'] => ({ kind: 'live', thread: show(over) });
const row = (over: Partial<ThreadFacts>): string => judgeThread(facts(over)).row;
const FAILED = [check('ci', 'fail')];

test('gone: a missing, an archived and a hidden thread', () => {
  assert.equal(row({ thread: { kind: 'missing' } }), 'gone');
  assert.equal(row({ thread: { kind: 'archived', thread: show({ archived: true }) } }), 'gone');
  assert.equal(row({ id: 'workflow:1' }), 'gone');
  assert.equal(row({ id: 'workflow:1', thread: { kind: 'unknown', detail: 'down' } }), 'gone');
});

test('unknown: a thread, a pull request or a plan that cannot be read, with its detail', () => {
  assert.deepEqual(judgeThread(facts({ thread: { kind: 'unknown', detail: 'down' } })), {
    row: 'unknown',
    detail: 'down',
  });
  assert.equal(row({ pull: 'unknown' }), 'unknown');
  assert.equal(row({ runPhase: 'plan', pull: 'none', plan: 'unknown' }), 'unknown');
});

test('foreign: a live thread that is not the item’s own, whatever else holds', () => {
  const wrong = facts({ foreign: 'it is titled o/r#9 attempt 1', thread: live({ activeRunId: 'r' }) });
  assert.deepEqual(judgeThread(wrong), { row: 'foreign', detail: 'it is titled o/r#9 attempt 1' });
});

test('busy: a running turn, a waiting question or background work, before every need', () => {
  for (const over of [{ activeRunId: 'r' }, { pendingRequestCount: 1 }, { pendingBackgroundTasks: 1 }]) {
    assert.equal(isIdle(show(over)), false);
    assert.equal(row({ thread: live(over), pull: pull({ checks: FAILED }) }), 'busy');
  }
  assert.equal(isIdle(show()), true);
});

test('switch: a task in plan with a complete plan and no pull request', () => {
  const planned = { runPhase: 'plan', pull: 'none', plan: PLAN } as const;
  assert.equal(row(planned), 'switch');
  assert.equal(row({ ...planned, runPhase: 'implement' }), 'quiet');
  assert.equal(row({ ...planned, plan: { ok: false, head: 'h1', reason: 'no plan.md' } }), 'quiet');
  assert.equal(row({ ...planned, item: 'planning', pull: undefined }), 'quiet');
  assert.equal(row({ ...planned, pull: pull({ draft: true, checks: [] }) }), 'waits');
});

test('switch: an apply instruction already sent, also with an archived change or a pull request', () => {
  const archived = { ok: false, head: 'h1', reason: 'the change folder is archived already' } as const;
  assert.equal(row({ runPhase: 'plan', applySent: true, pull: 'none', plan: archived }), 'switch');
  assert.equal(row({ runPhase: 'plan', applySent: true }), 'switch');
});

test('needs wins over failed, and failed over waits', () => {
  const failedTurn = live({ newestTurn: 'failed', status: 'failed' });
  assert.equal(row({ thread: failedTurn, pull: pull({ checks: FAILED }) }), 'needs');
  assert.equal(row({ thread: failedTurn }), 'failed');
  assert.equal(row({}), 'waits');
  const verdict = judgeThread(facts({ pull: pull({ checks: FAILED }) }));
  assert.equal('need' in verdict && verdict.need.key, 'check:ci');
});

test('a stopped turn is no failure', () => {
  assert.equal(row({ pull: 'none', thread: live({ newestTurn: 'stopped' }) }), 'quiet');
});

test('quiet: nothing else holds, however short the time', () => {
  assert.equal(row({ pull: 'none' }), 'quiet');
  assert.equal(row({ item: 'close', runPhase: 'plan', pull: undefined }), 'quiet');
});

test('needOf names the first need in order', () => {
  const all = {
    checks: FAILED,
    mergeable: 'CONFLICTING',
    draft: true,
    covered: false,
    remarks: [{ key: 'comment/4', url: 'u4' }],
    autoMerge: false,
  } as const;
  const key = (over: Partial<CareRead>): string | undefined => needOf(pull(over))?.key;
  const passed = [check('ci', 'pass')];
  assert.equal(key({ ...all, remarks: [...all.remarks] }), 'check:ci');
  assert.equal(key({ checks: [check('ci', 'cancel')] }), 'check:ci');
  assert.equal(key({ ...all, checks: passed, remarks: [...all.remarks] }), 'conflict');
  assert.equal(key({ ...all, checks: passed, mergeable: 'MERGEABLE', remarks: [...all.remarks] }), 'draft');
  assert.equal(key({ covered: false, remarks: [...all.remarks], autoMerge: false }), 'uncovered');
  assert.equal(key({ remarks: [...all.remarks], autoMerge: false }), 'remark:comment/4');
  assert.equal(key({ autoMerge: false }), 'arm');
});

test('needOf: a failed head-review of an uncovered head is the review, not a failed check', () => {
  const checks = [check('ci', 'pass'), check('head-review', 'fail')];
  const required = ['ci', 'head-review'];
  assert.equal(needOf(pull({ covered: false, checks, required }))?.key, 'uncovered');
  assert.equal(needOf(pull({ checks, required }))?.key, 'check:head-review');
});

test('needOf gives nothing while the pull request only waits', () => {
  assert.equal(needOf(pull({ review: 'REVIEW_REQUIRED', mergeState: 'BLOCKED' })), null);
  assert.equal(needOf(pull({ checks: [check('ci', 'pending')], covered: false, autoMerge: false })), null);
  assert.equal(needOf(pull({ checks: [], autoMerge: false })), null);
  assert.equal(needOf(pull({ mergeable: 'UNKNOWN', autoMerge: false })), null);
  assert.equal(needOf(pull({ draft: true, checks: [check('ci', 'pending')] })), null);
});

test('a need’s text names what to look at', () => {
  assert.match(needOf(pull({ checks: FAILED }))!.text, /ci.*https:\/\/ci\/ci/);
  assert.match(needOf(pull({ remarks: [{ key: 'inline/9', url: 'https://github.com/x' }] }))!.text, /github\.com\/x/);
});

test('open: open work of a thread without an open pull request, also of an item run', () => {
  const need = { key: 'phase:c1', text: 't' };
  assert.deepEqual(judgeThread(facts({ pull: 'none', open: need })), { row: 'open', need });
  assert.deepEqual(judgeThread(facts({ item: 'planning', pull: undefined, open: need })), { row: 'open', need });
  assert.equal(row({ pull: 'none', open: null }), 'quiet');
});

test('open: a failed turn, a waiting pull request and a due switch come first', () => {
  const open = { key: 'phase:c1', text: 't' };
  assert.equal(row({ pull: 'none', open, thread: live({ newestTurn: 'failed' }) }), 'failed');
  assert.equal(row({ open }), 'waits');
  assert.equal(row({ pull: 'none', open, runPhase: 'plan', plan: PLAN }), 'switch');
});
