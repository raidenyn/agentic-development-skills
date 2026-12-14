import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { FakePr } from '../../tests/support/conductor/fake-github.mts';
import {
  addHook,
  BRANCH,
  type Driven,
  driveWorld,
  HEAD,
  implementDone,
  planDone,
  type RunWorld,
  type Script,
  switchOk,
  switchWorld,
  THREAD,
} from '../../tests/support/conductor/fake-driver.mts';
import { fakeClock } from '../../tests/support/conductor/fakes.mts';
import type { AgentOutcome, AskAnswer, CareCase, Op, Standing } from './lib/conductor.types.mts';

const CLAIM = ['look', 'claim-facts', 'claim-assign', 'claim-status', 'claim-attempt', 'claim-phase', 'claim-branch'];
const PLAN = [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'check-1'];
const SWITCHED = [...PLAN, 'guard-switch-1', 'switch-1', 'confirm-1', 'phase-implement'];
const APPLIED = [...SWITCHED, 'guard-2-1', 'turn-2'];
const CARED = [...APPLIED, 'check-2', 'phase-care'];
const PR_URL = 'https://github.com/o/r/pull/9';
const OTHER_HEAD = 'b'.repeat(40);
const MERGED_AT = '2026-12-13T09:00:00Z';
const REVIEWED = `Summary\n\nHead review: Claude Opus, clean, head ${HEAD}\n`;
/** The five claim writes, the Run thread write and the phase-implement write. */
const WRITES_AT_PHASE_IMPLEMENT = 7;
const CARE = 'the pull request needs a care turn, which this run does not give';
const GO_ON: AskAnswer = { choice: 'go on waiting' };
const STOP: AskAnswer = { choice: 'stop' };
const OPEN: Standing = { state: 'open', checks: 'passing', url: PR_URL };
const MERGED: Standing = { state: 'merged', checks: 'passing', url: PR_URL };
const CLOSED: Standing = { state: 'closed', checks: 'passing', url: PR_URL };
const FAILING_CHECKS = JSON.parse(
  readFileSync(new URL('../../tests/support/fixtures/conductor/gh-pr-checks-fail.json', import.meta.url), 'utf8'),
).stdout;

/** The plan turn, `switch-1` and the apply turn's `done`; `more` adds the waits, answers and later turns. */
function script(more: Partial<Script> = {}): Script {
  const agent = { 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL), ...more.agent };
  return { ...more, agent };
}
const opNamed = (d: Driven, name: string): Op | undefined => d.ops.find((o) => 'name' in o && o.name === name);
const stopped = (d: Driven): string => (d.end?.outcome === 'stopped' ? d.end.reason : `not stopped: ${d.end?.outcome}`);
const completed = { outcome: 'completed', issueState: 'CLOSED', pullRequest: PR_URL };
const askCases = (d: Driven, name: string): string[] => {
  const op = opNamed(d, name);
  return op?.op === 'ask' ? (op.data as { cases: CareCase[] }).cases.map((c) => c.key) : [];
};

/** The open closing pull request #9 at `HEAD`, reviewed, with auto-merge on. */
function carePr(over: Partial<FakePr> = {}): FakePr {
  return {
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: 'o/r',
    isCrossRepository: false,
    body: REVIEWED,
    url: PR_URL,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    headRefOid: HEAD,
    autoMergeRequest: { enabledAt: '2026-12-13T08:00:00Z' },
    ...over,
  };
}
const implementing = (s: RunWorld['state']): boolean => s.item.fields.runPhase?.name === 'implement';
/** The pull request merged and the issue closed by it. */
function mergeIt(s: RunWorld['state'], pr: FakePr = s.prs[0]!): void {
  pr.state = 'MERGED';
  pr.mergedAt = MERGED_AT;
  s.item.issue.state = 'CLOSED';
  s.item.issue.closedAt = MERGED_AT;
}
/** A world that passes `check-1` and switch 1, and gains `pr` on the first `gh pr view` or `gh pr list` after the plan. */
function careWorld(pr: FakePr = carePr()): RunWorld {
  const w = switchWorld();
  const gain = (s: RunWorld['state']) => {
    if (implementing(s) && s.prs.length === 0) s.prs.push(pr);
  };
  addHook(w, 'pr-view', gain);
  return addHook(w, 'pr-list', gain);
}
/** After the `n`-th care read of the inline comments, `change` acts on the world. */
function afterRead(w: RunWorld, n: number, change: (s: RunWorld['state']) => void): RunWorld {
  let reads = 0;
  return addHook(w, 'pr-comments', (s) => {
    if (++reads === n) change(s);
  });
}

test('one task from claim to merge', async () => {
  const w = afterRead(careWorld(), 1, (s) => mergeIt(s));
  const d = await driveWorld(w, script({ prWait: { 'checks-1': OPEN, 'merged-1': MERGED } }));
  assert.deepEqual(d.names, [...CARED, 'checks-1', 'pr-1', 'merged-1', 'pr-2', 'settled']);
  assert.deepEqual(d.end, completed);
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.deepEqual(t2.thread, planDone().thread);
  const checks = opNamed(d, 'checks-1');
  assert.deepEqual(checks, {
    op: 'prWait',
    name: 'checks-1',
    project: '/work/r',
    url: PR_URL,
    until: 'checks',
    timeout: '2 hours',
  });
  const merged = opNamed(d, 'merged-1');
  assert.ok(merged?.op === 'prWait');
  assert.deepEqual([merged.until, merged.timeout], ['merged', '24 hours']);
  assert.equal(w.state.item.fields.runPhase?.name, 'care');
  assert.equal(d.journal.get('settled'), 'CLOSED');
});

test('a pull request closed unmerged at the first read stops the run', async () => {
  const w = addHook(careWorld(), 'pr-view', (s) => {
    if (s.item.fields.runPhase?.name === 'care') s.prs[0]!.state = 'CLOSED';
  });
  const d = await driveWorld(w, script({ prWait: { 'checks-1': CLOSED } }));
  assert.deepEqual(d.names, [...CARED, 'checks-1', 'pr-1']);
  assert.equal(stopped(d), 'the pull request was closed without merging');
});

test('a failing required check with exit 0 asks once per head and gives no turn', async () => {
  const w = careWorld();
  w.state.checks[9] = FAILING_CHECKS;
  afterRead(w, 2, (s) => (s.prs[0]!.headRefOid = OTHER_HEAD));
  const prWait = { 'checks-1': OPEN, 'merged-1': null, 'checks-2': OPEN, 'merged-2': OPEN, 'checks-3': OPEN };
  const d = await driveWorld(w, script({ prWait, ask: { 'ask-1': GO_ON, 'ask-2': STOP } }));
  assert.deepEqual(d.names, [
    ...CARED,
    'checks-1',
    'pr-1',
    'ask-1',
    'merged-1',
    'checks-2',
    'pr-2',
    'merged-2',
    'checks-3',
    'pr-3',
    'ask-2',
  ]);
  assert.deepEqual(askCases(d, 'ask-1'), [`check@${HEAD}`]);
  assert.ok(askCases(d, 'ask-2').includes(`check@${OTHER_HEAD}`));
  const ask1 = opNamed(d, 'ask-1');
  assert.ok(ask1?.op === 'ask');
  assert.deepEqual(ask1.choices, ['go on waiting', 'stop']);
  assert.equal(stopped(d), CARE);
  assert.equal(d.ops.filter((o) => o.op === 'agent').length, 3);
});

test('no Head review line pauses once for the reported head', async () => {
  const w = careWorld(carePr({ body: '', autoMergeRequest: null }));
  afterRead(w, 2, (s) => mergeIt(s));
  const prWait = { 'checks-1': OPEN, 'merged-1': OPEN, 'checks-2': OPEN, 'merged-2': MERGED };
  const d = await driveWorld(w, script({ prWait, ask: { 'ask-1': GO_ON } }));
  assert.deepEqual(d.names, [
    ...CARED,
    'checks-1',
    'pr-1',
    'ask-1',
    'merged-1',
    'checks-2',
    'pr-2',
    'merged-2',
    'pr-3',
    'settled',
  ]);
  assert.deepEqual(askCases(d, 'ask-1'), [`unreviewed-head@${HEAD}`]);
  assert.deepEqual(d.end, completed);
});

test('a care pause answered with null (the question withdrawn) stops the run', async () => {
  const w = careWorld(carePr({ body: '', autoMergeRequest: null }));
  const d = await driveWorld(w, script({ prWait: { 'checks-1': OPEN }, ask: { 'ask-1': null } }));
  assert.deepEqual(d.names, [...CARED, 'checks-1', 'pr-1', 'ask-1']);
  assert.equal(stopped(d), CARE);
});

test('a merged wait that times out starts the next round', async () => {
  const w = afterRead(careWorld(), 2, (s) => mergeIt(s));
  const prWait = { 'checks-1': OPEN, 'merged-1': null, 'checks-2': OPEN, 'merged-2': MERGED };
  const d = await driveWorld(w, script({ prWait }));
  assert.deepEqual(d.names, [
    ...CARED,
    'checks-1',
    'pr-1',
    'merged-1',
    'checks-2',
    'pr-2',
    'merged-2',
    'pr-3',
    'settled',
  ]);
  assert.deepEqual(d.end, completed);
});

test('an implement done naming an already merged pull request settles with no further write', async () => {
  const w = addHook(switchWorld(), 'pr-view', (s) => {
    if (!implementing(s) || s.prs.length > 0) return;
    s.prs.push(carePr());
    mergeIt(s);
    delete s.heads[BRANCH];
  });
  const d = await driveWorld(w, script());
  assert.deepEqual(d.names, [...APPLIED, 'check-2', 'settled']);
  assert.deepEqual(d.end, completed);
  assert.equal(w.gh.writes().length, WRITES_AT_PHASE_IMPLEMENT);
  assert.equal(w.state.item.fields.runPhase?.name, 'implement');
});

test('a merge after check-2 takes the merged route at phase-care and writes no care phase', async () => {
  const w = addHook(careWorld(), 'ref', (s) => {
    if (implementing(s)) mergeIt(s);
  });
  const d = await driveWorld(w, script());
  assert.deepEqual(d.names, [...CARED, 'settled']);
  assert.deepEqual(d.end, completed);
  assert.equal(w.state.item.fields.runPhase?.name, 'implement');
});

test('a merged pull request at phase-care that is not the checked one stops the run', async () => {
  const w = addHook(careWorld(), 'ref', (s) => {
    if (!implementing(s)) return;
    s.prs[0] = carePr({ number: 10, url: 'https://github.com/o/r/pull/10' });
    mergeIt(s);
  });
  const d = await driveWorld(w, script());
  assert.deepEqual(d.names, CARED);
  assert.equal(stopped(d), 'the merged pull request #10 is not #9');
  assert.equal(w.state.item.fields.runPhase?.name, 'implement');
});

test('a merge while an implement question was open ends completed at the answer turn guard', async () => {
  const w = careWorld();
  const question: AgentOutcome<unknown> = {
    outcome: 'done',
    value: { kind: 'question', text: 'Which name?' },
    thread: { id: THREAD },
    threadId: THREAD,
  };
  const answer: AskAnswer = { choice: 'answer', reason: 'greet', answeredBy: 'o' };
  const more = { agent: { 'turn-2': question }, ask: { 'ask-1': answer } };
  const first = await driveWorld(w, script({ ...more, until: 'guard-3-1' }));
  assert.deepEqual(first.names, [...APPLIED, 'ask-1']);
  w.state.prs.push(carePr());
  mergeIt(w.state);
  const d = await driveWorld(w, script(more), first.journal);
  assert.deepEqual(d.names, [...APPLIED, 'ask-1', 'guard-3-1', 'settled-3']);
  assert.deepEqual(d.end, completed);
});

test('a checks-wait timeout question and a later care pause have different names', async () => {
  const w = careWorld(carePr({ body: '' }));
  const checks: AgentOutcome<unknown> = { ...implementDone(PR_URL), value: { kind: 'waiting', for: 'checks' } };
  const agent = { 'turn-2': checks, 'turn-3': implementDone(PR_URL) };
  const prWait = { 'turn-checks-2-1': null, 'turn-checks-2-2': OPEN, 'checks-1': OPEN };
  const d = await driveWorld(w, script({ agent, prWait, ask: { 'ask-1': GO_ON, 'ask-2': STOP } }));
  assert.deepEqual(d.names, [
    ...APPLIED,
    'pr-find-2-1',
    'turn-checks-2-1',
    'ask-1',
    'pr-find-2-2',
    'turn-checks-2-2',
    'guard-3-1',
    'turn-3',
    'check-3',
    'phase-care',
    'checks-1',
    'pr-1',
    'ask-2',
  ]);
  assert.equal(stopped(d), CARE);
});

const T1 = '2026-12-13T07:00:00.000Z';
const T2 = '2026-12-13T07:30:00.000Z';
const BETWEEN = '2026-12-13T07:10:00Z';

test('the cut-off is the first apply guard time: a comment between it and a reswitched guard is new', async () => {
  const w = careWorld();
  w.deps.now = fakeClock(T1, T2);
  addHook(w, 'readme-node', (s) => {
    if (!implementing(s)) return;
    s.readme = s.readme.replace(
      'model.implement: claudeAgent/claude-opus-5-5#high',
      'model.implement: claudeAgent/claude-opus-5-5#medium',
    );
    w.thread.switch = 2;
  });
  w.state.comments[9] = [{ user: { login: 'rev' }, created_at: BETWEEN }];
  w.state.permissions.rev = 'write';
  const more = { agent: { 'switch-2': switchOk('medium') }, prWait: { 'checks-1': OPEN }, ask: { 'ask-1': STOP } };
  const d = await driveWorld(w, script(more));
  assert.deepEqual(d.names.slice(SWITCHED.length, SWITCHED.length + 6), [
    'guard-2-1',
    'guard-switch-2',
    'switch-2',
    'confirm-2',
    'guard-2-2',
    'turn-2',
  ]);
  const round = d.journal.get('pr-1') as { state: string; cases: CareCase[] };
  assert.deepEqual(
    round.cases.map((c) => c.key),
    [`comment@${HEAD}`],
  );
  assert.equal(stopped(d), CARE);
});

test('a check-2 branch read that fails with other than a 404 throws for the engine to retry', async () => {
  const w = careWorld();
  const gh = w.deps.gh;
  w.deps.gh = async (args) =>
    implementing(w.state) && args.join(' ').includes('/git/ref/heads/')
      ? { code: 1, stdout: '', stderr: 'gh: Server Error (HTTP 502)', timedOut: false }
      : gh(args);
  await assert.rejects(driveWorld(w, script()), /gh api git\/ref: exit 1: gh: Server Error \(HTTP 502\)/);
});

test('a check-2 branch read that finds the branch gone stops the run', async () => {
  const w = addHook(careWorld(), 'ref', (s) => {
    if (implementing(s)) delete s.heads[BRANCH];
  });
  const d = await driveWorld(w, script());
  assert.deepEqual(d.names, [...APPLIED, 'check-2']);
  assert.equal(stopped(d), `the branch ${BRANCH} is gone`);
});
