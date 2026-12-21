import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueKey } from '../../../../tests/support/conductor/fake-github.mts';
import {
  addHook,
  driveWorld,
  HEAD,
  planDone,
  RUN_ID,
  runWorld,
  type Script,
  switchOk,
  switchWorld,
  THREAD,
} from '../../../../tests/support/conductor/fake-driver.mts';
import type { AgentOutcome, AskAnswer, Op } from './lib/conductor.types.mts';

const CLAIM = [
  'record',
  'look',
  'claim-facts',
  'claim-assign',
  'claim-status',
  'claim-attempt',
  'claim-phase',
  'claim-branch',
];
const QUESTION = { kind: 'question', text: 'Which name should the function have?' };
const ANSWER: AskAnswer = { choice: 'answer', reason: 'Call it greet.', answeredBy: 'o' };

const done = (value: unknown): AgentOutcome<unknown> => ({
  outcome: 'done',
  value,
  thread: { id: THREAD },
  threadId: THREAD,
});
const waitOps = (ops: Op[]): Extract<Op, { op: 'wait' }>[] =>
  ops.filter((o): o is Extract<Op, { op: 'wait' }> => o.op === 'wait');

test('Owner adds blocked during planning', async () => {
  const w = switchWorld();
  let reads = 0;
  addHook(w, 'reread', (s) => {
    if (s.item.fields.runThread === null) return;
    reads += 1;
    if (reads === 2) s.item.issue.labels = ['blocked'];
  });
  const d = await driveWorld(w, {
    agent: { 'turn-1': planDone(HEAD), 'switch-1': switchOk(), 'turn-2': planDone(HEAD) },
    until: 'hold-switch-1-0',
  });
  assert.deepEqual(d.names.slice(0, 9), [...CLAIM, 'guard-1-1']);
  assert.ok(d.names.includes('guard-switch-1'), d.names.join(', '));
  assert.ok(!d.names.includes('switch-1'), d.names.join(', '));
  assert.ok(!d.names.some((n) => n.startsWith('turn-2')), d.names.join(', '));
  assert.ok(!w.gh.writes().some((l) => l.includes('phase-implement')));
});

test('Hold released', async () => {
  const w = runWorld();
  w.state.item.issue.labels = ['blocked'];
  let reads = 0;
  addHook(w, 'reread', (s) => {
    if (s.item.issue.linkedBranches.length === 0) return;
    reads += 1;
    if (reads > 2) s.item.issue.labels = [];
  });
  const script: Script = {
    agent: { 'turn-1': planDone(HEAD) },
    wait: { 'hold-1-1': 'held' },
    until: 'check-1',
  };
  const d = await driveWorld(w, script);
  assert.ok(d.names.includes('hold-1-1'), d.names.join(', '));
  assert.ok(d.names.indexOf('hold-1-1') < d.names.indexOf('guard-1-2'), d.names.join(', '));
  assert.ok(d.names.includes('turn-1'), d.names.join(', '));
  const waited = waitOps(d.ops).find((o) => o.name === 'hold-1-1');
  assert.equal(waited?.channel, `${RUN_ID}/hold`);
  assert.equal(waited?.timeout, '24 hours');
  // The hold wait carries the wait the record holds, so the tick tells it from a turn.
  assert.deepEqual(waited?.waiting, { kind: 'hold' });
});

test('a blocked label beyond the label page holds the run', async () => {
  const w = switchWorld();
  const crowded = [...Array.from({ length: 20 }, (_, i) => `label-${i}`), 'blocked'];
  addHook(w, 'reread', (s) => {
    if (s.item.fields.runThread !== null) s.item.issue.labels = crowded;
  });
  const d = await driveWorld(w, {
    agent: { 'turn-1': planDone(HEAD), 'switch-1': switchOk() },
    until: 'hold-switch-1-0',
  });
  assert.ok(d.names.includes('guard-switch-1'), d.names.join(', '));
  assert.ok(!d.names.includes('switch-1'), d.names.join(', '));
  assert.deepEqual(w.state.item.issue.labels, crowded);
});

test('The run’s own question label', async () => {
  const w = runWorld();
  // The question route adds `blocked` for its own question and the answer removes it, so the answer turn’s guard passes.
  const d = await driveWorld(w, {
    agent: { 'turn-1': done(QUESTION), 'turn-2': planDone(HEAD) },
    ask: { 'ask-1': ANSWER },
    until: 'turn-2',
  });
  assert.ok(d.names.indexOf('question-1-label') > d.names.indexOf('question-1-comment'), d.names.join(', '));
  assert.ok(d.names.includes('guard-2-1'), d.names.join(', '));
  assert.ok(!d.names.some((n) => n.startsWith('hold')), d.names.join(', '));
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.equal((await w.store.read())?.question?.label, 'released');
});

test('Take over under the owner’s label', async () => {
  const w = runWorld();
  addHook(w, 'reread', (s) => {
    if ((s.issueComments[issueKey(s.repo.nameWithOwner, 7)] ?? []).length > 0) s.item.issue.labels = ['blocked'];
  });
  const d = await driveWorld(w, {
    agent: { 'turn-1': done(QUESTION), 'turn-2': planDone(HEAD) },
    ask: { 'ask-1': { choice: 'take over' } },
  });
  assert.ok(d.names.includes('turn-2'), d.names.join(', '));
  assert.ok(!d.names.some((n) => n.startsWith('hold')), d.names.join(', '));
  assert.deepEqual(d.end, { outcome: 'stopped', reason: 'taken over by the owner' });
});
