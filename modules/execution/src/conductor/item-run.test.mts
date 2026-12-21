import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueKey } from '../../../../tests/support/conductor/fake-github.mts';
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
} from '../../../../tests/support/conductor/fake-driver.mts';
import { TAKEN_OVER } from './lib/claim.mts';
import type { AgentOutcome, AskAnswer, Op } from './lib/conductor.types.mts';
import { CLOSE_TITLE } from './lib/owner.mts';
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
const CLOSE_QUESTION = {
  kind: 'question',
  text: 'Close question: o/rfc/m1.\n```md\n- closed\n```',
};
const CLOSE_CHECK = { kind: 'question', text: 'Close check: follow up?\nShould I add a task?' };
const SIGNAL_ANSWER: AskAnswer = { choice: 'answer', reason: 'Signal yes.', answeredBy: 't3 workflow signal' };
const PAGE_ANSWER: AskAnswer = {
  choice: 'answer',
  reason: 'Yes, close it.',
  answeredBy: 'Workflows page',
  answeredBySession: 'sess-1',
};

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
const noticesFor = (w: RunWorld, reason: string): string[] =>
  sentTexts(w).filter((text) => text.includes(`Reason: ${reason}.\n`));
const questionComment = (text: string): string => `Question from the task thread.\nResume in phase: plan.\n\n${text}\n`;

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

test('The first item guard writes the told cell and item-check removes it', async () => {
  const open = itemWorld('planning');
  await driveWorld(open, { agent: { 'turn-1': itemDone() }, until: 'item-check-1' });
  assert.equal((await readRecord(open.keys, RUN_ID))?.told, 'claudeAgent/claude-opus-5-5#high');

  const w = closedInTurn(itemWorld('planning'));
  await driveWorld(w, { agent: { 'turn-1': itemDone() } });
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.told, undefined);
  assert.equal('told' in record!, false);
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

test('Outline item from claim to close as not planned, with no model switch, commit or pull request', async () => {
  const w = closedInTurn(itemWorld('outline'), 'NOT_PLANNED');
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });
  assert.deepEqual(d.names, [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread', 'item-check-1']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: '' });
  assert.equal(w.state.item.fields.runPhase?.name, 'plan');
  assert.deepEqual(w.state.item.issue.linkedBranches, [ITEM_BRANCH]);
  const t1 = opNamed(d, 'turn-1');
  assert.ok(t1?.op === 'agent');
  assert.equal(t1.model?.model, 'claude-opus-5-5');
  assert.equal(t1.workspace?.type === 'worktree' && t1.workspace.branch, ITEM_BRANCH);
  assert.ok(t1.brief.startsWith('/task-publishing within /task-run: run the outline item of the issue below'));
  assert.ok(t1.brief.includes('This run changes no code, and commits and pushes nothing.'));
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

test('Outline item done with the issue open stops with check-failed', async () => {
  const w = itemWorld('outline');
  const d = await driveWorld(w, { agent: { 'turn-1': itemDone() } });
  assert.deepEqual(d.end, { outcome: 'stopped', reason: 'the issue is still open' });
  assert.equal((await readRecord(w.keys, RUN_ID))?.stopCode, 'check-failed');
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
  assert.ok(t2.brief.includes('Answered on the Workflows page: no'));
  assert.ok(t2.brief.includes('{"kind":"done","phase":"item"}'));
});

test('Yes on the Workflows page', async () => {
  const w = noted(itemWorld('close'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(CLOSE_QUESTION), 'turn-2': itemDone() },
    ask: { 'ask-1': PAGE_ANSWER },
    until: 'item-check-2',
  });
  const ask = opNamed(d, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.ok(ask.title.endsWith(CLOSE_TITLE), ask.title);
  assert.ok(d.names.includes('answer-1-comment'));
  assert.ok(d.names.includes('answer-1-label'));
  assert.ok(d.names.includes('question-1-release'));
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.ok(t2.brief.includes('Answered on the Workflows page: yes'));
  assert.ok(t2.brief.includes('Yes, close it.'));
  assert.deepEqual(bodies(w), [
    questionComment(CLOSE_QUESTION.text),
    'Answer from the task thread.\n> Yes, close it.\n',
  ]);
  assert.deepEqual(noticesFor(w, 'close-answer-1-1'), []);
});

test('Yes by a signal', async () => {
  const w = noted(itemWorld('close'));
  const base = {
    agent: { 'turn-1': turn(CLOSE_QUESTION), 'turn-2': itemDone() },
    ask: { 'ask-1': SIGNAL_ANSWER, 'ask-1-2': PAGE_ANSWER } as Record<string, AskAnswer | null>,
  };
  const first = await driveWorld(w, { ...base, until: 'ask-1-2' });
  assert.equal(first.end, null);
  assert.ok(!first.names.includes('turn-2'));
  assert.ok(!first.names.includes('answer-1-comment'));
  assert.deepEqual(bodies(w), [questionComment(CLOSE_QUESTION.text)]);
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  const notices = noticesFor(w, 'close-answer-1-1');
  assert.equal(notices.length, 1);
  assert.ok(notices[0]!.includes('Workflows page'));
  assert.equal(first.names.at(-1), 'close-answer-1-1-notice');
  const d = await driveWorld(w, { ...base, until: 'item-check-2' }, first.journal);
  const ask1 = opNamed(d, 'ask-1');
  const ask2 = opNamed(d, 'ask-1-2');
  assert.ok(ask1?.op === 'ask' && ask2?.op === 'ask');
  assert.equal(ask2.name, 'ask-1-2');
  assert.equal(ask2.title, ask1.title);
  assert.ok(ask2.title.endsWith(CLOSE_TITLE));
  assert.deepEqual(ask2.data, ask1.data);
  assert.equal(d.names.filter((name) => name === 'turn-2').length, 1);
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.ok(t2.brief.includes('Answered on the Workflows page: yes'));
  assert.ok(t2.brief.includes('Yes, close it.'));
  assert.ok(!t2.brief.includes('Signal yes.'));
  const after = bodies(w);
  assert.equal(after.length, 2);
  assert.ok(after[1]!.includes('> Yes, close it.'));
  assert.ok(!after.some((body) => body.includes('Signal yes.')));
  assert.equal(noticesFor(w, 'close-answer-1-1').length, 1);
});

test('A close answer with a null or empty session does not count', async () => {
  for (const session of [null, '']) {
    const w = noted(itemWorld('close'));
    const answer = { ...SIGNAL_ANSWER, answeredBySession: session } as AskAnswer;
    const base = {
      agent: { 'turn-1': turn(CLOSE_QUESTION), 'turn-2': itemDone() },
      ask: { 'ask-1': answer, 'ask-1-2': PAGE_ANSWER } as Record<string, AskAnswer | null>,
    };
    const first = await driveWorld(w, { ...base, until: 'ask-1-2' });
    assert.equal(first.end, null);
    assert.ok(!first.names.includes('turn-2'));
    assert.equal(noticesFor(w, 'close-answer-1-1').length, 1);
    const d = await driveWorld(w, base, first.journal);
    const t2 = opNamed(d, 'turn-2');
    assert.ok(t2?.op === 'agent');
    assert.ok(t2.brief.includes('Answered on the Workflows page: yes'));
    assert.ok(t2.brief.includes('Yes, close it.'));
  }
});

test('Two refused close answers get a notice each and a new ask number', async () => {
  const w = noted(itemWorld('close'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(CLOSE_QUESTION), 'turn-2': itemDone() },
    ask: { 'ask-1': SIGNAL_ANSWER, 'ask-1-2': SIGNAL_ANSWER, 'ask-1-3': PAGE_ANSWER },
    until: 'item-check-2',
  });
  assert.equal(noticesFor(w, 'close-answer-1-1').length, 1);
  assert.equal(noticesFor(w, 'close-answer-1-2').length, 1);
  assert.ok(d.names.includes('close-answer-1-2-notice'));
  assert.ok(d.names.includes('ask-1-3'));
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.ok(t2.brief.includes('Answered on the Workflows page: yes'));
});

test('Takeover by a signal', async () => {
  const w = noted(itemWorld('close'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(CLOSE_QUESTION), 'turn-2': itemDone() },
    ask: { 'ask-1': { choice: 'take over', answeredBy: 't3 workflow signal' } },
  });
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.takeover, true);
  assert.equal(record?.stopCode, 'takeover');
  assert.deepEqual(d.end, { outcome: 'stopped', reason: TAKEN_OVER });
  assert.ok(d.names.includes('takeover-record'));
  assert.ok(d.names.includes('takeover-comment'));
  assert.ok(!d.names.includes('close-answer-1-1-notice'));
  assert.equal(d.names.filter((name) => name === 'turn-2').length, 1);
});

test('a withdrawn close question ends with question-withdrawn', async () => {
  const w = noted(itemWorld('close'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(CLOSE_QUESTION) },
    ask: { 'ask-1': null },
  });
  assert.deepEqual(d.end, { outcome: 'stopped', reason: 'question not answered' });
  assert.equal((await readRecord(w.keys, RUN_ID))?.stopCode, 'question-withdrawn');
  assert.deepEqual(bodies(w), [questionComment(CLOSE_QUESTION.text)]);
  assert.deepEqual(w.state.item.issue.labels, ['blocked']);
  assert.ok(!d.names.includes('answer-1-comment'));
  assert.ok(!d.names.includes('question-1-release'));
  assert.ok(d.names.includes('ask-1'));
});

test('Close check', async () => {
  const w = noted(itemWorld('close'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(CLOSE_CHECK), 'turn-2': itemDone() },
    ask: { 'ask-1': SIGNAL_ANSWER },
    until: 'item-check-2',
  });
  const ask = opNamed(d, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.equal(ask.title, 'Question from o/r#7 attempt 1');
  assert.ok(!ask.title.endsWith(CLOSE_TITLE));
  assert.ok(d.names.includes('answer-1-comment'));
  assert.ok(d.names.includes('question-1-release'));
  assert.deepEqual(bodies(w), [questionComment(CLOSE_CHECK.text), 'Answer from the task thread.\n> Signal yes.\n']);
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.ok(t2.brief.includes('Answered on the Workflows page: no'));
  assert.ok(!t2.brief.includes('Answered on the Workflows page: yes'));
  assert.deepEqual(noticesFor(w, 'close-answer-1-1'), []);
});

test('a close question in a planning item is ordinary', async () => {
  const w = noted(itemWorld('planning'));
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(CLOSE_QUESTION), 'turn-2': itemDone() },
    ask: { 'ask-1': SIGNAL_ANSWER },
    until: 'item-check-2',
  });
  const ask = opNamed(d, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.equal(ask.title, 'Question from o/r#7 attempt 1');
  assert.ok(!ask.title.endsWith(CLOSE_TITLE));
  assert.ok(d.names.includes('answer-1-comment'));
  assert.deepEqual(bodies(w), [questionComment(CLOSE_QUESTION.text), 'Answer from the task thread.\n> Signal yes.\n']);
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.ok(t2.brief.includes('Answered on the Workflows page: no'));
  assert.deepEqual(noticesFor(w, 'close-answer-1-1'), []);
});

test('a close question in a task is ordinary', async () => {
  const w = noted(runWorld());
  const d = await driveWorld(w, {
    agent: { 'turn-1': turn(CLOSE_QUESTION) },
    ask: { 'ask-1': SIGNAL_ANSWER },
    until: 'guard-2-1',
  });
  const ask = opNamed(d, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.equal(ask.title, 'Question from o/r#7 attempt 1');
  assert.ok(!ask.title.endsWith(CLOSE_TITLE));
  assert.ok(d.names.includes('answer-1-comment'));
  assert.deepEqual(bodies(w), [questionComment(CLOSE_QUESTION.text), 'Answer from the task thread.\n> Signal yes.\n']);
  assert.deepEqual(noticesFor(w, 'close-answer-1-1'), []);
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
