import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClaimFacts, Done, FieldIds, Transition } from './conductor.types.mts';
import { expectedSnapshot, transitionSpec } from './snapshot.mts';

const READY = '2026-12-13T04:19:46Z';
const BRANCH = 'feat/7-add-a-greet-function';
const AGENT = 'agent-bot';
const done = (...ts: Transition[]): Done[] => ts.map((t) => (t === 'run-thread' ? { t, value: 'thread-1' } : { t }));
const CLAIMED = done('assign', 'status', 'attempt', 'phase');
const IMPLEMENTING = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread', 'phase-implement');

function facts(over: Partial<ClaimFacts> = {}): ClaimFacts {
  return {
    itemId: 'PVTI_1',
    issueId: 'I_1',
    projectId: 'PVT_1',
    repo: 'o/r',
    owner: 'o',
    issue: 7,
    attempt: 1,
    agent: AGENT,
    defaultBranch: 'main',
    branch: BRANCH,
    launchKey: 'o/r#7 attempt 1',
    project: '/work/r',
    fields: {} as FieldIds,
    revision: { bodySha256: 'sha', lastEditId: null },
    before: {
      assignees: [],
      status: 'Ready',
      statusStamp: READY,
      attempt: null,
      runPhase: null,
      runThread: null,
      branches: [],
    },
    ...over,
  };
}

test('the latest transition of Run phase wins in the expected snapshot', () => {
  assert.equal(expectedSnapshot(facts(), CLAIMED).runPhase, 'plan');
  const snap = expectedSnapshot(facts(), IMPLEMENTING);
  assert.equal(snap.runPhase, 'implement');
  assert.deepEqual(snap.assignees, [AGENT]);
  assert.equal(snap.status, 'In progress');
  assert.equal(snap.attempt, 1);
  assert.equal(snap.runThread, 'thread-1');
  assert.deepEqual(snap.branches, [BRANCH]);
});

test('each transition has its field, before-state and target', () => {
  const f = facts({ before: { ...facts().before, assignees: ['zed', 'amy'] } });
  assert.deepEqual(transitionSpec('assign', f), {
    t: 'assign',
    field: 'assignees',
    before: ['amy', 'zed'],
    target: [AGENT, 'amy', 'zed'],
  });
  assert.deepEqual(transitionSpec('status', f), {
    t: 'status',
    field: 'status',
    before: 'Ready',
    target: 'In progress',
  });
  assert.deepEqual(transitionSpec('attempt', f), { t: 'attempt', field: 'attempt', before: null, target: 1 });
  assert.deepEqual(transitionSpec('phase', f), { t: 'phase', field: 'runPhase', before: null, target: 'plan' });
  assert.deepEqual(transitionSpec('branch', f), { t: 'branch', field: 'branches', before: [], target: [BRANCH] });
  assert.deepEqual(transitionSpec('run-thread', f, 'th'), {
    t: 'run-thread',
    field: 'runThread',
    before: null,
    target: 'th',
  });
  assert.deepEqual(transitionSpec('phase-implement', f), {
    t: 'phase-implement',
    field: 'runPhase',
    before: 'plan',
    target: 'implement',
  });
  assert.deepEqual(transitionSpec('phase-care', f), {
    t: 'phase-care',
    field: 'runPhase',
    before: 'implement',
    target: 'care',
  });
});
