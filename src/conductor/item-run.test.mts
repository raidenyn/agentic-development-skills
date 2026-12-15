import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueKey } from '../../tests/support/conductor/fake-github.mts';
import {
  addHook,
  type Driven,
  driveWorld,
  ITEM_BRANCH,
  itemDone,
  itemWorld,
  RUN_ID,
  type RunWorld,
  runWorld,
  THREAD,
} from '../../tests/support/conductor/fake-driver.mts';
import type { AgentOutcome, AskAnswer, Op } from './lib/conductor.types.mts';
import { readRecord } from './lib/run-record.mts';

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
const KEY = issueKey('o/r', 7);
const ANSWER: AskAnswer = { choice: 'answer', reason: 'Call it greet.', answeredBy: 'o' };
const QUESTION = { kind: 'question', text: 'Which name should the function have?' };

const turn = (value: unknown): AgentOutcome<unknown> => ({
  outcome: 'done',
  value,
  thread: { id: THREAD },
  threadId: THREAD,
});
const opNamed = (d: Driven, name: string): Op | undefined => d.ops.find((o) => 'name' in o && o.name === name);
const bodies = (w: RunWorld): string[] => (w.state.issueComments[KEY] ?? []).map((c) => c.body);
const sentTexts = (w: RunWorld): string[] =>
  w.t3.calls.flatMap((line, i) => (line === 'thread send thread-1 -' ? [w.t3.inputs[i] ?? ''] : []));

/** A world whose board names its board thread, so its notices can be sent. */
function noted(w: RunWorld): RunWorld {
  w.state.readme = w.state.readme.replace('conductor: server:env-1', 'conductor: server:env-1\nboardThread: thread-1');
  return w;
}

/** The turn closes the issue and sets Status Done just before the Run thread write's guard reads the board. */
function closedInTurn(w: RunWorld, reason = 'COMPLETED'): RunWorld {
  return addHook(w, 'reread', (s) => {
    if (!w.t3.calls.some((c) => c.startsWith('thread show'))) return;
    if (s.item.issue.state === 'CLOSED') return;
    s.item.issue.state = 'CLOSED';
    s.item.issue.stateReason = reason;
    s.item.issue.closedAt = '2026-12-13T07:00:01Z';
    s.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T07:00:01Z' };
  });
}

test('Planning item from claim to close', async () => {
  const w = closedInTurn(itemWorld('planning'));
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });
  assert.deepEqual(d.names, [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'item-check-1']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
  assert.equal(w.state.item.fields.runPhase?.name, 'plan');
  assert.deepEqual(w.state.item.fields.runThread, { text: THREAD });
  assert.deepEqual(w.state.item.issue.linkedBranches, [ITEM_BRANCH]);
  const runPhase = w.state.fields.find((f) => f.name === 'Run phase')!;
  const optionId = (name: string): string => runPhase.options!.find((o) => o.name === name)!.id;
  const writes = w.gh.writes();
  assert.ok(!writes.some((line) => line.includes(optionId('implement')) || line.includes(optionId('care'))));
  const t1 = opNamed(d, 'turn-1');
  assert.ok(t1?.op === 'agent');
  assert.equal(t1.kind, 'task');
  assert.equal(t1.model?.model, 'claude-opus-5-5');
  assert.deepEqual(t1.workspace, {
    type: 'worktree',
    baseRef: `origin/${ITEM_BRANCH}`,
    startFromOrigin: true,
    branch: ITEM_BRANCH,
  });
  assert.ok(t1.brief.startsWith('/rfc-breakdown within /task-run: run the planning item'));
  assert.ok(t1.brief.includes('{"kind":"done","phase":"item"}'));
  assert.equal(
    d.ops.some((o) => o.op === 'agent' && o.kind === 'switch'),
    false,
  );
  assert.equal(
    d.names.some((name) => name.startsWith('switch-') || name.startsWith('phase-') || name === 'check-1'),
    false,
  );
});

test('Plan item', async () => {
  const w = itemWorld('close');
  w.state.readme = w.state.readme.replace(
    'model.plan: claudeAgent/claude-opus-5-5#high',
    'model.plan: claudeAgent/claude-fable-5-2#medium',
  );
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() }, until: 'item-check-1' });
  assert.deepEqual(d.names, [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread']);
  const t1 = opNamed(d, 'turn-1');
  assert.ok(t1?.op === 'agent');
  assert.equal(t1.model?.instanceId, 'claudeAgent');
  assert.equal(t1.model?.model, 'claude-fable-5-2');
  assert.deepEqual(t1.model?.options, [{ id: 'effort', value: 'medium' }]);
  assert.equal(t1.workspace?.type, 'worktree');
  assert.equal(t1.workspace.branch, ITEM_BRANCH);
  assert.ok(t1.brief.startsWith('/milestone-breakdown within /task-run: prepare the close of the milestone'));
  assert.ok(t1.brief.includes('{"kind":"done","phase":"item"}'));
  assert.ok(!t1.brief.includes('for review'));
});

test('Question in an item run', async () => {
  const w = noted(itemWorld('planning'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(QUESTION), 'turn-2': itemDone() },
    ask: { 'ask-1': ANSWER },
    until: 'item-check-2',
  });
  assert.deepEqual(d.names, [
    ...CLAIM,
    'guard-1-1',
    'turn-1',
    'run-thread',
    'guard-question-1',
    'question-1-record',
    'question-1-labels',
    'question-1-comment',
    'question-1-label',
    'question-1-notice',
    'ask-1',
    'answer-1-comment',
    'answer-1-label',
    'question-1-release',
    'guard-2-1',
    'turn-2',
  ]);
  assert.deepEqual(bodies(w)[0], `Question from the task thread.\nResume in phase: plan.\n\n${QUESTION.text}\n`);
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.deepEqual(t2.thread, { id: THREAD });
  assert.ok(t2.brief.includes('--- answer ---\nCall it greet.\n--- end of answer ---'));
  assert.ok(t2.brief.includes('{"kind":"done","phase":"item"}'));
});

test('waiting for checks in an item run waits on the run turn channel', async () => {
  const w = itemWorld('planning');
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn({ kind: 'waiting', for: 'checks' }), 'turn-2': itemDone() },
    wait: { 'wait-1-1': { ok: true } },
    until: 'item-check-2',
  });
  assert.deepEqual(d.names, [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'wait-1-1', 'guard-2-1', 'turn-2']);
  assert.deepEqual(opNamed(d, 'wait-1-1'), {
    op: 'wait',
    name: 'wait-1-1',
    channel: `${RUN_ID}/turn-1`,
    timeout: '24 hours',
  });
  assert.equal(
    d.ops.some((o) => o.op === 'prWait' || (o.op === 'step' && o.name.startsWith('pr-find'))),
    false,
  );
});

test('Item done with the issue open', async () => {
  const w = itemWorld('planning');
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });
  assert.deepEqual(d.names, [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'item-check-1', 'stop-record']);
  assert.deepEqual(d.end, { outcome: 'stopped', reason: 'the issue is still open' });
  assert.equal((await readRecord(w.keys, RUN_ID))?.stopCode, 'check-failed');
});

test('a failed first item turn with a thread records Run thread and ends turn-failed', async () => {
  const w = itemWorld('planning');
  const d = await driveWorld(w, {
    agent: {
      'turn-1': { outcome: 'failed', reason: 'crashed', thread: { id: THREAD }, threadId: THREAD },
    },
  });
  assert.deepEqual(d.names, [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'stop-record']);
  assert.deepEqual(d.end, { outcome: 'stopped', reason: `the item turn failed: crashed (thread ${THREAD})` });
  assert.deepEqual(w.state.item.fields.runThread, { text: THREAD });
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.stopCode, 'turn-failed');
});

test('Item done after the owner closed the issue', async () => {
  const w = closedInTurn(itemWorld('planning'), 'NOT_PLANNED');
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });
  assert.deepEqual(d.names, [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'item-check-1']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
});

test('Long closing entry', async () => {
  const head = '```md\r\nClose question: o/rfc/m1.\r\n{{runId}}\r\n';
  const entry = head + 'x'.repeat(8_000 - head.length);
  assert.equal(entry.length, 8_000);
  const w = noted(itemWorld('close'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn({ kind: 'question', text: entry }) },
    ask: { 'ask-1': null },
    until: 'stop-record',
  });
  assert.deepEqual(bodies(w), [`Question from the task thread.\nResume in phase: plan.\n\n${entry}\n`]);
  const ask = opNamed(d, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.deepEqual(ask.data, { question: entry, parked: null });
  const notice = sentTexts(w)[0]!;
  assert.ok(notice.includes(`Reason: question-1.\n`));
  assert.ok(notice.includes(entry.slice(0, 500)));
  assert.ok(!notice.includes(entry.slice(0, 501)));
  assert.ok(!notice.includes(entry));
});

test("an ordinary task's question is still clipped", async () => {
  const w = noted(runWorld());
  const long = 'q'.repeat(600);
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn({ kind: 'question', text: long }) },
    ask: { 'ask-1': null },
    until: 'stop-record',
  });
  assert.deepEqual(bodies(w), [`Question from the task thread.\nResume in phase: plan.\n\n${'q'.repeat(500)}\n`]);
  const ask = opNamed(d, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.deepEqual(ask.data, { question: 'q'.repeat(500), parked: null });
});
