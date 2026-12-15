import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueKey } from '../../tests/support/conductor/fake-github.mts';
import {
  addHook,
  carePr,
  careWorld,
  driveWorld,
  type Driven,
  implementDone,
  planDone,
  RUN_ID,
  runWorld,
  type RunWorld,
  type Script,
  switchOk,
  THREAD,
} from '../../tests/support/conductor/fake-driver.mts';
import type { AgentOutcome, AskAnswer, CallResult, Op } from './lib/conductor.types.mts';
import { readQuestion } from './lib/ledger.mts';
import { LOST_OWNERSHIP, LOST_RELEASE } from './lib/owner.mts';
import { readRecord } from './lib/run-record.mts';

const QUESTION = { kind: 'question', text: 'Which name should the function have?' };
const ANSWER: AskAnswer = { choice: 'answer', reason: 'Call it greet.', answeredBy: 'o' };
const GO_ON: AskAnswer = { choice: 'go on waiting' };
const STOP: AskAnswer = { choice: 'stop' };
const PR_URL = 'https://github.com/o/r/pull/9';
const KEY = issueKey('o/r', 7);
const FIRST = 'Question from the task thread.\nResume in phase: plan.';
const COMMENT = `${FIRST}\n\n${QUESTION.text}\n`;
const MARKED = `${FIRST}\nLabel blocked was already set.\n${QUESTION.text}\n`;
const ANSWERED = 'Answer from the task thread.\n> Call it greet.\n';
const STEPS = ['question-1-record', 'question-1-labels', 'question-1-comment', 'question-1-label', 'question-1-notice'];
/** The claim, the plan turn and the Run thread write, before the question route. */
const STARTED = [
  'record',
  'look',
  'claim-facts',
  'claim-assign',
  'claim-status',
  'claim-attempt',
  'claim-phase',
  'claim-branch',
  'guard-1-1',
  'turn-1',
  'run-thread',
];
const RENAMED = 'the board names another conductor: server:env-2';
const SINCE = '2026-12-13T06:59:00Z';
const AFTER = '2026-12-13T07:00:01Z';
const STOP_COMMENT = 'Run stopped by the conductor.\nReason: blocked.';

const done = (value: unknown): AgentOutcome<unknown> => ({
  outcome: 'done',
  value,
  thread: { id: THREAD },
  threadId: THREAD,
});

/** `turn-1` returns `first`; `more` adds the later turns and the answers. */
function script(first: unknown, more: Partial<Script> = {}): Script {
  return { ...more, agent: { 'turn-1': done(first), ...more.agent } };
}

const opNamed = (d: Driven, name: string): Op | undefined => d.ops.find((o) => 'name' in o && o.name === name);
const bodies = (w: RunWorld): string[] => (w.state.issueComments[KEY] ?? []).map((c) => c.body);
const labels = (w: RunWorld): string[] => w.state.item.issue.labels;
const writes = (w: RunWorld, part: string): string[] => w.gh.writes().filter((line) => line.includes(part));
const sentTexts = (w: RunWorld): string[] =>
  w.t3.calls.flatMap((line, i) => (line === 'thread send thread-1 -' ? [w.t3.inputs[i] ?? ''] : []));

/** A world whose board names a thread, so its notices can be sent. */
function noted(w: RunWorld = runWorld()): RunWorld {
  w.state.readme = w.state.readme.replace('conductor: server:env-1', 'conductor: server:env-1\nboardThread: thread-1');
  return w;
}

/** Wraps the world's `gh` so a call the test selects answers a plain failure. */
function failing(w: RunWorld, match: (line: string) => boolean): RunWorld {
  const gh = w.deps.gh;
  w.deps.gh = (args, opts): Promise<CallResult> =>
    match(args.join(' '))
      ? Promise.resolve({ code: 1, stdout: '', stderr: 'gh: boom', timedOut: false })
      : gh(args, opts);
  return w;
}

/** A world whose claim-ledger writes are refused when the stored question matches `refuse`; reads stay intact. */
function refusing(w: RunWorld, refuse: (q: Record<string, unknown>) => boolean): RunWorld {
  const store = w.keys;
  w.keys = {
    ...store,
    async put(key, value) {
      const question = (value as { question?: Record<string, unknown> } | null)?.question;
      if (key.startsWith('project-conductor/claim/') && question !== undefined && refuse(question)) {
        return { failed: 'store failed' };
      }
      return store.put(key, value);
    },
  };
  return w;
}

/** Drives `s` up to its `until`, changes the world, and goes on from the journal to `until`: a server that stopped there. */
async function resumed(
  w: RunWorld,
  s: Script,
  change: (w: RunWorld) => void,
  until: string | null = 'guard-2-1',
): Promise<Driven> {
  const first = await driveWorld(w, s);
  change(w);
  return driveWorld(w, { ...s, until: until ?? undefined }, first.journal);
}

/** The world gains `blocked` just before the `nth` read of the issue's labels. */
function blockedAtRead(w: RunWorld, nth: number): RunWorld {
  let reads = 0;
  return addHook(w, 'issue-labels', (s) => {
    reads += 1;
    if (reads === nth) s.item.issue.labels = ['blocked'];
  });
}

/** The agent is unassigned just before the `nth` reread after the Run thread is written: a competing change. */
function unassignedAt(w: RunWorld, nth: number): RunWorld {
  let reads = 0;
  return addHook(w, 'reread', (s) => {
    if (s.item.fields.runThread === null) return;
    reads += 1;
    if (reads === nth) s.item.issue.assignees = [];
  });
}

test('Question mirrored: the issue gets the question comment and blocked, the board thread one notice, and the run waits', async () => {
  const w = noted();
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null }, until: 'stop-record' }));
  assert.deepEqual(d.names, [...STARTED, 'guard-question-1', ...STEPS, 'ask-1']);
  assert.deepEqual(bodies(w), [COMMENT]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, 'label create'), [
    'label create blocked --repo o/r --color B60205 --description Waiting for the owner',
  ]);
  assert.deepEqual(writes(w, '--add-label'), ['issue edit 7 --repo o/r --add-label blocked']);
  assert.equal(sentTexts(w).length, 1);
  assert.ok(sentTexts(w)[0]!.includes('Reason: question-1.\nNeeds: an answer to its question\n'));
  assert.deepEqual(opNamed(d, 'ask-1'), {
    op: 'ask',
    name: 'ask-1',
    title: 'Question from o/r#7 attempt 1',
    choices: [{ value: 'answer', requireReason: true }, 'take over'],
    data: { question: QUESTION.text, parked: null },
  });
  assert.deepEqual(await readQuestion(w.keys, RUN_ID), {
    text: QUESTION.text,
    label: 'own',
    addingAt: '2026-12-13T07:00:00.000Z',
    commentId: 1,
  });
  assert.equal(d.end, null);
});

test('Comment post fails: no label is added and the run still asks', async () => {
  const w = failing(noted(), (line) => line.startsWith('issue comment '));
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null }, until: 'stop-record' }));
  assert.ok(d.names.includes('ask-1'));
  assert.deepEqual(bodies(w), []);
  assert.deepEqual(labels(w), []);
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.deepEqual(writes(w, 'label create'), []);
  assert.deepEqual(await readQuestion(w.keys, RUN_ID), { text: QUESTION.text, label: 'none' });
});

test('Label set before the comment: the comment holds the already-set line, the answer keeps blocked and the guard holds', async () => {
  const w = blockedAtRead(noted(), 1);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'hold-2-1' }));
  assert.deepEqual(bodies(w), [MARKED, ANSWERED]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
  assert.equal(d.names.at(-1), 'guard-2-1');
  assert.ok(!d.names.includes('turn-2'));
});

test('Label set between the comment and the add: the run adds nothing and leaves the comment as posted', async () => {
  const w = blockedAtRead(noted(), 3);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'hold-2-1' }));
  assert.deepEqual(bodies(w), [COMMENT, ANSWERED]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.deepEqual(d.journal.get('question-1-label'), { label: 'foreign' });
  assert.ok(!d.names.includes('turn-2'));
});

test('Server stops after the add: the label counts as the run’s own and is removed after the answer', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'question-1-label' });
  const d = await resumed(w, s, (world) => {
    const ledger = world.keys.values.get(`project-conductor/claim/${RUN_ID}`) as Record<string, unknown>;
    const question = ledger.question as Record<string, unknown>;
    world.keys.values.set(`project-conductor/claim/${RUN_ID}`, {
      ...ledger,
      question: { ...question, label: 'adding', addingAt: SINCE },
    });
    world.state.item.issue.labels = ['blocked'];
    world.state.labelEvents[KEY] = [{ actor: 'agent-bot', label: 'blocked', action: 'labeled', createdAt: AFTER }];
  });
  assert.deepEqual(d.journal.get('question-1-label'), { label: 'own' });
  assert.deepEqual(labels(w), []);
  assert.deepEqual(writes(w, '--remove-label'), ['issue edit 7 --repo o/r --remove-label blocked']);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'removed');
  assert.equal((await readQuestion(w.keys, RUN_ID))?.label, 'released');
  assert.ok(!d.names.includes('turn-2'));
});

test('Server stops before the add and the owner adds the label: the answer does not remove it', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'question-1-label' });
  await resumed(w, s, (world) => {
    const ledger = world.keys.values.get(`project-conductor/claim/${RUN_ID}`) as Record<string, unknown>;
    const question = ledger.question as Record<string, unknown>;
    world.keys.values.set(`project-conductor/claim/${RUN_ID}`, {
      ...ledger,
      question: { ...question, label: 'adding', addingAt: SINCE },
    });
    world.state.item.issue.labels = ['blocked'];
    world.state.labelEvents[KEY] = [{ actor: 'o', label: 'blocked', action: 'labeled', createdAt: AFTER }];
  });
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
});

test('Question returned under the owner’s label: nothing is posted until the label is gone', async () => {
  const w = noted();
  let reads = 0;
  addHook(w, 'reread', (s) => {
    if (s.item.fields.runThread === null) return;
    reads += 1;
    s.item.issue.labels = reads === 2 ? ['blocked'] : [];
  });
  const d = await driveWorld(w, script(QUESTION, { wait: { 'hold-question-1-1': 'held' }, ask: { 'ask-1': null } }));
  assert.deepEqual(bodies(w), [COMMENT]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(d.names.slice(STARTED.length, STARTED.length + 4), [
    'guard-question-1',
    'hold-question-1-1',
    'guard-question-1-2',
    'question-1-record',
  ]);
  assert.ok(d.names.includes('ask-1'));
});

test('Label appears while the question is being posted: the handshake goes on and the comment holds the already-set line', async () => {
  const w = blockedAtRead(noted(), 2);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null }, until: 'stop-record' }));
  assert.deepEqual(bodies(w), [MARKED]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.equal(sentTexts(w).length, 1);
  assert.ok(d.names.includes('ask-1'));
  assert.equal((await readQuestion(w.keys, RUN_ID))?.label, 'foreign');
});

test('Labels cannot be read: the comment holds the already-set line, no label is added and the run asks', async () => {
  const w = failing(noted(), (line) => line.includes('labels(first: 100, after: $cursor)'));
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null }, until: 'stop-record' }));
  assert.deepEqual(bodies(w), [MARKED]);
  assert.deepEqual(labels(w), []);
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.deepEqual(writes(w, 'label create'), []);
  assert.ok(d.names.includes('ask-1'));
  assert.equal((await readQuestion(w.keys, RUN_ID))?.label, 'foreign');
});

test('Label cannot be added: the label is recorded as none, the notice says so and the run asks', async () => {
  const w = failing(noted(), (line) => line.includes('--add-label'));
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null } }));
  assert.deepEqual(labels(w), []);
  assert.deepEqual((d.journal.get('question-1-label') as Record<string, unknown>).label, 'none');
  assert.equal(sentTexts(w).length, 1);
  assert.ok(sentTexts(w)[0]!.includes('could not be added'), sentTexts(w)[0]);
  assert.ok(d.names.includes('ask-1'));
});

test('Conductor stop after the question: blocked stays, the label is released and the answer turn’s guard holds', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'question-1-notice' });
  await resumed(w, s, (world) => {
    world.state.issueComments[KEY]!.push({
      id: 99,
      author: 'agent-bot',
      body: STOP_COMMENT,
      createdAt: '2026-12-13T07:30:00Z',
    });
  });
  assert.deepEqual(bodies(w), [COMMENT, STOP_COMMENT, ANSWERED]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
  assert.equal((await readQuestion(w.keys, RUN_ID))?.label, 'released');
});

test('Comments cannot be read after the answer: blocked stays and the record says the label was not touched', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'answer-1-comment' });
  const d = await resumed(w, s, (world) => failing(world, (line) => line.includes('/issues/7/comments')));
  assert.deepEqual(bodies(w), [COMMENT, ANSWERED]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
  assert.ok(d.names.includes('answer-1-label'));
});

test('Owner removed and re-added the label while the question was open: the answer does not remove it', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'question-1-notice' });
  await resumed(w, s, (world) => {
    world.state.labelEvents[KEY] = [
      { actor: 'o', label: 'blocked', action: 'unlabeled', createdAt: AFTER },
      { actor: 'o', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T07:10:00Z' },
    ];
  });
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
  assert.equal((await readQuestion(w.keys, RUN_ID))?.label, 'released');
});

test('Parked question: `Parked: <reason>.` is the fourth line of the comment', async () => {
  const w = noted();
  const parked = { kind: 'question', text: 'Which screen?', parked: 'no home device' };
  const d = await driveWorld(w, script(parked, { ask: { 'ask-1': ANSWER }, until: 'ask-1' }));
  assert.deepEqual(bodies(w), [
    'Question from the task thread.\nResume in phase: plan.\n\nParked: no home device.\nWhich screen?\n',
  ]);
  assert.ok(sentTexts(w)[0]!.includes('Parked: no home device.'));
  assert.equal((await readQuestion(w.keys, RUN_ID))?.parked, 'no home device');
  assert.ok(d.names.includes('question-1-label'));
});

test('Board renamed before the answer comment: no answer comment is posted and no label is changed', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'answer-1-comment' });
  const d = await resumed(
    w,
    s,
    (world) => {
      world.state.readme = world.state.readme.replace('server:env-1', 'server:env-2');
    },
    null,
  );
  assert.deepEqual(bodies(w), [COMMENT]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.deepEqual(d.end, { outcome: 'stopped', reason: RENAMED });
});

test('a competing unassignment refuses the question comment and still asks', async () => {
  const w = unassignedAt(noted(), 3);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null } }));
  assert.deepEqual(bodies(w), []);
  assert.deepEqual(labels(w), []);
  assert.deepEqual(d.journal.get('question-1-comment'), { posted: false, foreign: false });
  assert.ok(d.names.includes('ask-1'));
});

test('a competing unassignment refuses blocked and records none', async () => {
  const w = unassignedAt(noted(), 4);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null } }));
  assert.deepEqual(labels(w), []);
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.deepEqual((d.journal.get('question-1-label') as Record<string, unknown>).label, 'none');
});

test('a competing unassignment refuses the answer comment and keeps the label', async () => {
  const w = unassignedAt(noted(), 5);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'guard-2-1' }));
  assert.deepEqual(bodies(w), [COMMENT]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.equal(d.journal.get('answer-1-comment'), false);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
});

test('a competing unassignment refuses the label decision', async () => {
  const w = unassignedAt(noted(), 6);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'guard-2-1' }));
  assert.deepEqual(bodies(w), [COMMENT, ANSWERED]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.deepEqual(d.journal.get('answer-1-label'), { decision: 'kept', reason: 'the claim is gone' });
});

test('a board renamed at the notice step sends no notice and still asks', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'question-1-notice' });
  const d = await resumed(w, s, (world) => {
    world.state.readme = world.state.readme.replace('server:env-1', 'server:env-2');
  });
  assert.deepEqual(sentTexts(w), []);
  assert.deepEqual(d.journal.get('question-1-notice'), { sent: 'not ours' });
  assert.ok(d.names.includes('question-1-notice'));
});

test('a wait that times out sends its notice through the board thread', async () => {
  const w = noted();
  await driveWorld(
    w,
    script(
      { kind: 'waiting', for: 'the test run' },
      { wait: { 'wait-1-1': null }, ask: { 'ask-1': GO_ON }, until: 'wait-1-2' },
    ),
  );
  assert.equal(sentTexts(w).length, 1);
  assert.ok(sentTexts(w)[0]!.includes('Reason: wait-timeout-1.\nNeeds: an answer whether to go on waiting\n'));
  assert.ok(sentTexts(w)[0]!.includes('the test run'));
});

test('a care pause sends its notice through the board thread', async () => {
  const w = noted(careWorld(carePr({ body: '', autoMergeRequest: null })));
  const agent = { 'turn-1': planDone(), 'switch-1': switchOk(), 'turn-2': implementDone(PR_URL) };
  await driveWorld(w, {
    agent,
    prWait: { 'checks-1': { state: 'open', checks: 'passing', url: PR_URL } },
    ask: { 'ask-1': STOP },
    until: 'ask-1',
  });
  assert.equal(sentTexts(w).length, 1);
  assert.ok(sentTexts(w)[0]!.includes('Reason: care-1.'));
});

test('a withdrawn question posts no answer and keeps the label', async () => {
  const w = noted();
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null } }));
  assert.deepEqual(bodies(w), [COMMENT]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.equal(d.end?.outcome, 'stopped');
  assert.ok(!d.names.includes('question-1-release'));
  assert.ok(!d.names.includes('answer-1-comment'));
});

test('a failed answer post keeps blocked and records the label as not touched', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'answer-1-comment' });
  const d = await resumed(w, s, (world) => failing(world, (line) => line.startsWith('issue comment ')), 'hold-2-1');
  assert.deepEqual(bodies(w), [COMMENT]);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
  assert.deepEqual(d.journal.get('answer-1-label'), {
    decision: 'kept',
    reason: 'the answer comment was not posted',
  });
  assert.equal(d.names.at(-1), 'guard-2-1');
});

test('a label seen by the comment’s read is never added by the label step', async () => {
  const w = noted();
  let reads = 0;
  addHook(w, 'issue-labels', (s) => {
    reads += 1;
    s.item.issue.labels = reads === 2 ? ['blocked'] : [];
  });
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'guard-2-1' }));
  assert.deepEqual(bodies(w), [MARKED, ANSWERED]);
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.deepEqual(writes(w, 'label create'), []);
  assert.deepEqual(d.journal.get('question-1-label'), { label: 'foreign' });
  assert.deepEqual(writes(w, '--remove-label'), []);
});

test('two questions in one run guard and hold under their own names', async () => {
  const w = noted();
  let reads = 0;
  addHook(w, 'reread', (s) => {
    if (s.item.fields.runThread === null) return;
    reads += 1;
    s.item.issue.labels = reads === 8 ? ['blocked'] : [];
  });
  const second = { kind: 'question', text: 'Which second name?' };
  const d = await driveWorld(
    w,
    script(QUESTION, {
      ask: { 'ask-1': ANSWER },
      agent: { 'turn-2': done(second) },
      until: 'hold-question-2-1',
    }),
  );
  assert.deepEqual(d.names.slice(-3), ['guard-2-1', 'turn-2', 'guard-question-2']);
  assert.ok(!d.names.includes('question-2-record'), d.names.join(', '));
  assert.ok(!d.names.includes('ask-2'), d.names.join(', '));
  assert.deepEqual(bodies(w), [COMMENT, ANSWERED]);
  assert.ok(!bodies(w).some((body) => body.includes(second.text)));
});

test('a refused question record adds no label and the run still asks', async () => {
  const base = noted();
  const w = refusing(base, (q) => q.label === 'none' && q.commentId === undefined && q.addingAt === undefined);
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null }, until: 'stop-record' }));
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.deepEqual(writes(w, 'label create'), []);
  assert.equal(d.journal.get('question-1-record'), false);
  assert.deepEqual(d.journal.get('question-1-label'), { label: 'none', note: '`blocked` could not be added' });
  assert.ok(d.names.includes('ask-1'));
  assert.deepEqual(await readQuestion(w.keys, RUN_ID), null);
});

test('a refused adding intent adds no label and the run still asks', async () => {
  const base = noted();
  const w = refusing(base, (q) => q.label === 'adding');
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': null }, until: 'stop-record' }));
  assert.deepEqual(writes(w, '--add-label'), []);
  assert.deepEqual(writes(w, 'label create'), []);
  assert.deepEqual(d.journal.get('question-1-label'), { label: 'none', note: '`blocked` could not be added' });
  assert.ok(d.names.includes('ask-1'));
});

test('a refused ownership write still sends the notice and asks, and keeps blocked after the answer', async () => {
  const w = refusing(noted(), (q) => q.label === 'own');
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'hold-2-1' }));
  assert.ok(d.names.includes('question-1-notice'), d.names.join(', '));
  assert.ok(d.names.includes('ask-1'), d.names.join(', '));
  assert.equal(sentTexts(w).length, 1);
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
  assert.deepEqual(d.journal.get('question-1-label'), { label: 'own', lost: LOST_OWNERSHIP });
  assert.equal((await readQuestion(w.keys, RUN_ID))?.label, 'released');
  assert.equal(d.names.at(-1), 'guard-2-1');
  assert.ok(!d.names.includes('turn-2'));
});

test('a refused ownership write that cannot be released stops the run after the answer', async () => {
  const w = refusing(noted(), (q) => q.label === 'own' || q.label === 'released');
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER } }));
  assert.deepEqual(d.end, { outcome: 'stopped', reason: LOST_RELEASE });
  assert.deepEqual(labels(w), ['blocked']);
  assert.deepEqual(writes(w, '--remove-label'), []);
  assert.equal((await readRecord(w.keys, RUN_ID))?.stopCode, 'guard');
  assert.ok(!d.names.includes('guard-2-1'), d.names.join(', '));
});

test('a replay whose ownership write and release are both refused stops the run after the answer', async () => {
  const w = noted();
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'question-1-label' });
  const d = await resumed(w, s, (world) => {
    refusing(world, (q) => q.label !== 'adding');
    const ledger = world.keys.values.get(`project-conductor/claim/${RUN_ID}`) as Record<string, unknown>;
    const question = ledger.question as Record<string, unknown>;
    world.keys.values.set(`project-conductor/claim/${RUN_ID}`, {
      ...ledger,
      question: { ...question, label: 'adding', addingAt: SINCE },
    });
    world.state.item.issue.labels = ['blocked'];
    world.state.labelEvents[KEY] = [{ actor: 'o', label: 'blocked', action: 'labeled', createdAt: AFTER }];
  });
  assert.deepEqual(d.end, { outcome: 'stopped', reason: LOST_RELEASE });
  assert.deepEqual(labels(w), ['blocked']);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
});

test('a refused release stops the run instead of letting the answer turn through a stale own label', async () => {
  const base = noted();
  const w = refusing(base, (q) => q.label === 'released');
  const s = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'question-1-notice' });
  const d = await resumed(w, s, (world) => {
    world.state.labelEvents[KEY] = [
      { actor: 'o', label: 'blocked', action: 'unlabeled', createdAt: AFTER },
      { actor: 'o', label: 'blocked', action: 'labeled', createdAt: '2026-12-13T07:10:00Z' },
    ];
  });
  assert.deepEqual(d.end, { outcome: 'stopped', reason: LOST_RELEASE });
  assert.deepEqual(labels(w), ['blocked']);
  assert.equal((await readRecord(w.keys, RUN_ID))?.labelDecision, 'kept');
  assert.ok(!d.names.includes('guard-2-1'), d.names.join(', '));
});

test('Answers to a parked question: the board thread’s relay resumes the task, and both labels stay in the journal', async () => {
  const w = noted();
  const parked = { kind: 'question', text: 'Which screen?', parked: 'no home device' };
  const answer: AskAnswer = {
    choice: 'answer',
    reason: 'The phone.',
    answeredBy: 'Conductor Tick Runs Board Autonomously',
    answeredBySession: 'b4468a89-facf-4441-bcfc-93ac2432ad2a',
  };
  const d = await driveWorld(w, script(parked, { ask: { 'ask-1': answer }, until: 'turn-2' }));
  assert.equal(d.end, null);
  assert.ok(d.names.includes('answer-1-comment'));
  assert.equal(d.names.at(-1), 'guard-2-1');
  assert.deepEqual(d.journal.get('ask-1'), answer);
});

test('Answers to a parked question: an answer with no label resumes the task and the journal shows it unlabelled', async () => {
  const w = noted();
  const parked = { kind: 'question', text: 'Which screen?', parked: 'no home device' };
  const d = await driveWorld(
    w,
    script(parked, { ask: { 'ask-1': { choice: 'answer', reason: 'The phone.' } }, until: 'turn-2' }),
  );
  assert.equal(d.end, null);
  assert.equal(d.names.at(-1), 'guard-2-1');
  assert.deepEqual(d.journal.get('ask-1'), { choice: 'answer', reason: 'The phone.' });
});
