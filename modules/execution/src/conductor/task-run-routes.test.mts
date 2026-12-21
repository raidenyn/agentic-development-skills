import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FakePr, issueKey } from '../../../../tests/support/conductor/fake-github.mts';
import {
  BRANCH,
  type Driven,
  driveWorld,
  HEAD,
  planDone,
  RUN_ID,
  type RunWorld,
  runWorld,
  type Script,
  THREAD,
} from '../../../../tests/support/conductor/fake-driver.mts';
import type { AgentOutcome, AskAnswer, Op } from './lib/conductor.types.mts';
import { readRecord, recordKey } from './lib/run-record.mts';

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
const STARTED = [...CLAIM, 'guard-1-1', 'turn-1', 'run-thread'];
/** The question's guarded handshake on the issue, and the owner's answer's steps. */
const QUESTION_STEPS = [
  'question-1-record',
  'question-1-labels',
  'question-1-comment',
  'question-1-label',
  'question-1-notice',
];
const ASKED = [...STARTED, 'guard-question-1', ...QUESTION_STEPS, 'ask-1'];
const ANSWERED_STEPS = ['answer-1-comment', 'answer-1-label', 'question-1-release'];
/** The five claim writes and the Run thread write. */
const WRITES_AT_RUN_THREAD = 6;
const QUESTION = { kind: 'question', text: 'Which name should the function have?' };
const ANSWER: AskAnswer = { choice: 'answer', reason: 'Call it greet.', answeredBy: 'o' };
const WAITING = { kind: 'waiting', for: 'the test run' };
const CHECKS = { kind: 'waiting', for: 'checks' };
const PR_URL = 'https://github.com/o/r/pull/9';
const GO_ON: AskAnswer = { choice: 'go on waiting' };
const STOP: AskAnswer = { choice: 'stop' };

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
const stopped = (d: Driven): string => (d.end?.outcome === 'stopped' ? d.end.reason : `not stopped: ${d.end?.outcome}`);

function openPr(over: Partial<FakePr> = {}): FakePr {
  return {
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: 'o/r',
    isCrossRepository: false,
    body: '',
    url: PR_URL,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    ...over,
  };
}
/** The world gains the pull requests on the first `gh pr list`, after the claim and the Run thread. */
function withPrs(w: RunWorld, ...prs: FakePr[]): RunWorld {
  w.state.hooks = {
    ...w.state.hooks,
    'pr-list': (s) => {
      if (s.prs.length === 0) s.prs.push(...prs);
    },
  };
  return w;
}
/** Once the Run thread is written, `change` runs before every later reread. */
function afterRunThread(w: RunWorld, change: (s: RunWorld['state']) => void): RunWorld {
  w.state.hooks = {
    ...w.state.hooks,
    reread: (s) => {
      if (s.item.fields.runThread !== null) change(s);
    },
  };
  return w;
}

test('a question asks the owner, and the answer gives an answer turn in the same thread', async () => {
  const w = runWorld();
  const d = await driveWorld(
    w,
    script(QUESTION, { ask: { 'ask-1': ANSWER }, agent: { 'turn-2': planDone() }, until: 'check-2' }),
  );
  assert.deepEqual(d.names, [...ASKED, ...ANSWERED_STEPS, 'guard-2-1', 'turn-2']);
  assert.deepEqual(opNamed(d, 'ask-1'), {
    op: 'ask',
    name: 'ask-1',
    title: 'Question from o/r#7 attempt 1',
    choices: [{ value: 'answer', requireReason: true }, 'take over'],
    data: { question: QUESTION.text, parked: null },
  });
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.deepEqual(t2.thread, { id: THREAD });
  assert.equal(t2.timeout, '12 hours');
  assert.equal(t2.kind, 'task');
  assert.ok(t2.brief.includes('--- answer ---\nCall it greet.\n--- end of answer ---'));
  assert.ok(t2.brief.includes('Then go on with the task.'));
});

test('a takeover gives one record-only turn and ends stopped whatever it returns', async () => {
  const w = runWorld();
  const d = await driveWorld(
    w,
    script(QUESTION, { ask: { 'ask-1': { choice: 'take over' } }, agent: { 'turn-2': planDone() } }),
  );
  assert.deepEqual(d.names, [
    ...ASKED,
    'takeover-record',
    'takeover-comment',
    'question-1-release',
    'guard-2-1',
    'turn-2',
    'stop-record',
  ]);
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent' && t2.brief.includes('do no further task work'));
  assert.equal(stopped(d), 'taken over by the owner');
});

test('the choice take over records it, posts the record and ends stopped', async () => {
  const w = runWorld();
  const d = await driveWorld(
    w,
    script(QUESTION, { ask: { 'ask-1': { choice: 'take over' } }, agent: { 'turn-2': planDone() } }),
  );
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.takeover, true);
  assert.equal(record?.stopCode, 'takeover');
  assert.deepEqual(
    w.state.issueComments[issueKey(w.state.repo.nameWithOwner, 7)]?.map((c) => c.body),
    [
      'Question from the task thread.\nResume in phase: plan.\n\nWhich name should the function have?\n',
      'Taken over by the owner.\nAttempt: 1.\nRun: run-1.',
    ],
  );
  assert.equal(d.end?.outcome, 'stopped');
});

test('Task 6: a failed takeover record write posts no takeover comment and fails the step', async () => {
  const w = runWorld();
  const scripted = script(QUESTION, { ask: { 'ask-1': { choice: 'take over' } }, agent: { 'turn-2': planDone() } });
  const first = await driveWorld(w, { ...scripted, until: 'takeover-record' });
  const update = w.keys.update;
  w.keys.update = async (key, fn) => (key === recordKey(RUN_ID) ? { failed: 'store down' } : update(key, fn));
  await assert.rejects(driveWorld(w, scripted, first.journal), /store down/);
  assert.equal((await readRecord(w.keys, RUN_ID))?.takeover, undefined);
  assert.deepEqual(
    w.state.issueComments[issueKey(w.state.repo.nameWithOwner, 7)]?.map((c) => c.body),
    ['Question from the task thread.\nResume in phase: plan.\n\nWhich name should the function have?\n'],
  );
});

test('a guard that fails before the record-only turn still ends stopped as taken over', async () => {
  const w = runWorld();
  let reads = 0;
  // The question route reads the board four times before the record-only turn's guard, which then sees another server.
  w.state.hooks = {
    'readme-node': (s) => {
      if (s.item.fields.runThread === null) return;
      reads += 1;
      if (reads === 4) s.readme = s.readme.replace('server:env-1', 'server:env-2');
    },
  };
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': { choice: 'take over' } } }));
  assert.deepEqual(d.names, [
    ...ASKED,
    'takeover-record',
    'takeover-comment',
    'question-1-release',
    'guard-2-1',
    'stop-record',
  ]);
  const record = await readRecord(w.keys, RUN_ID);
  assert.equal(record?.takeover, true);
  assert.equal(record?.stopCode, 'takeover');
  assert.equal(stopped(d), 'the board names another conductor: server:env-2');
});

for (const [label, outcome] of [
  ['failed', { outcome: 'failed', reason: 'crashed', thread: { id: THREAD }, threadId: THREAD }],
  ['done without a head', done({ kind: 'done', phase: 'plan' })],
] as const) {
  test(`a takeover whose turn ends ${label} still ends stopped as taken over`, async () => {
    const d = await driveWorld(
      runWorld(),
      script(QUESTION, { ask: { 'ask-1': { choice: 'take over' } }, agent: { 'turn-2': outcome } }),
    );
    assert.deepEqual(d.names, [
      ...ASKED,
      'takeover-record',
      'takeover-comment',
      'question-1-release',
      'guard-2-1',
      'turn-2',
      'stop-record',
    ]);
    assert.equal(stopped(d), 'taken over by the owner');
  });
}

test('a guard that finds the pull request merged settles the run before the turn', async () => {
  const w = runWorld();
  const answered = script(QUESTION, { ask: { 'ask-1': ANSWER }, until: 'guard-2-1' });
  const first = await driveWorld(w, answered);
  // A plan-phase guard cannot answer merged (that needs phase-implement), so the journal replays it as one.
  first.journal.set('guard-2-1', { kind: 'merged', url: PR_URL, number: 9 });
  w.state.prs.push(openPr({ state: 'MERGED', mergedAt: '2026-12-13T08:00:00Z' }));
  w.state.item.issue.state = 'CLOSED';
  const d = await driveWorld(w, { ...answered, until: undefined }, first.journal);
  assert.deepEqual(d.names, [...ASKED, ...ANSWERED_STEPS, 'guard-2-1', 'settled-2']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: PR_URL });
});

test('a long question and a long wait are cut to 500 characters in the question data and the stop', async () => {
  const long = 'q'.repeat(600);
  const asked = await driveWorld(
    runWorld(),
    script({ kind: 'question', text: long, parked: long }, { ask: { 'ask-1': null } }),
  );
  const ask = opNamed(asked, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.deepEqual(ask.data, { question: 'q'.repeat(500), parked: 'q'.repeat(500) });
  const waited = await driveWorld(
    runWorld(),
    script({ kind: 'waiting', for: long }, { wait: { 'wait-1-1': null }, ask: { 'ask-1': null } }),
  );
  const renew = opNamed(waited, 'ask-1');
  assert.ok(renew?.op === 'ask');
  assert.deepEqual(renew.data, { waitingFor: 'q'.repeat(500), turn: 1 });
  assert.equal(stopped(waited), `the wait for ${'q'.repeat(500)} timed out and was not renewed`);
});

test('a withdrawn question ends the run stopped with no further turn', async () => {
  const d = await driveWorld(runWorld(), script(QUESTION, { ask: { 'ask-1': null } }));
  assert.deepEqual(d.names, [...ASKED, 'stop-record']);
  assert.equal(stopped(d), 'question not answered');
});

test('waiting for a command waits on the turn channel, then continues the thread', async () => {
  const d = await driveWorld(
    runWorld(),
    script(WAITING, { wait: { 'wait-1-1': { ok: true } }, agent: { 'turn-2': planDone() }, until: 'check-2' }),
  );
  assert.deepEqual(d.names, [...STARTED, 'wait-1-1', 'guard-2-1', 'turn-2']);
  assert.deepEqual(opNamed(d, 'wait-1-1'), {
    op: 'wait',
    name: 'wait-1-1',
    channel: `${RUN_ID}/turn-1`,
    timeout: '24 hours',
  });
  const t2 = opNamed(d, 'turn-2');
  assert.ok(t2?.op === 'agent');
  assert.ok(t2.brief.includes('--- waited for ---\nthe test run\n--- end of waited for ---'));
});

test('a wait that times out asks, and going on waiting renews it on the same channel', async () => {
  const d = await driveWorld(
    runWorld(),
    script(WAITING, {
      wait: { 'wait-1-1': null, 'wait-1-2': { ok: true } },
      ask: { 'ask-1': GO_ON },
      until: 'guard-2-1',
    }),
  );
  assert.deepEqual(d.names, [...STARTED, 'wait-1-1', 'notice-wait-timeout-1', 'ask-1', 'wait-1-2']);
  const ask = opNamed(d, 'ask-1');
  assert.ok(ask?.op === 'ask');
  assert.deepEqual(ask.choices, ['go on waiting', 'stop']);
  const renewed = opNamed(d, 'wait-1-2');
  assert.ok(renewed?.op === 'wait');
  assert.equal(renewed.channel, `${RUN_ID}/turn-1`);
});

for (const [label, answer] of [
  ['stop', STOP],
  ['no answer', null],
] as const) {
  test(`a timed-out wait answered with ${label} ends stopped with no turn`, async () => {
    const d = await driveWorld(runWorld(), script(WAITING, { wait: { 'wait-1-1': null }, ask: { 'ask-1': answer } }));
    assert.deepEqual(d.names, [...STARTED, 'wait-1-1', 'notice-wait-timeout-1', 'ask-1', 'stop-record']);
    assert.equal(stopped(d), 'the wait for the test run timed out and was not renewed');
  });

  test(`a timed-out checks wait answered with ${label} ends stopped`, async () => {
    const w = withPrs(runWorld(), openPr());
    const d = await driveWorld(w, script(CHECKS, { prWait: { 'turn-checks-1-1': null }, ask: { 'ask-1': answer } }));
    assert.deepEqual(d.names, [
      ...STARTED,
      'pr-find-1-1',
      'turn-checks-1-1',
      'notice-wait-timeout-1',
      'ask-1',
      'stop-record',
    ]);
    assert.equal(stopped(d), 'the wait for checks timed out and was not renewed');
  });
}

test('a timed-out checks wait renewed repeats the lookup with the next number', async () => {
  const w = withPrs(runWorld(), openPr());
  const standing = { state: 'open', checks: 'passing', url: PR_URL } as const;
  const d = await driveWorld(
    w,
    script(CHECKS, {
      prWait: { 'turn-checks-1-1': null, 'turn-checks-1-2': standing },
      ask: { 'ask-1': GO_ON },
      until: 'guard-2-1',
    }),
  );
  assert.deepEqual(d.names, [
    ...STARTED,
    'pr-find-1-1',
    'turn-checks-1-1',
    'notice-wait-timeout-1',
    'ask-1',
    'pr-find-1-2',
    'turn-checks-1-2',
  ]);
});

test('waiting for checks finds the pull request, waits for its checks, then continues', async () => {
  const w = withPrs(runWorld(), openPr());
  const standing = { state: 'open', checks: 'passing', url: PR_URL } as const;
  const d = await driveWorld(
    w,
    script(CHECKS, { prWait: { 'turn-checks-1-1': standing }, agent: { 'turn-2': planDone() }, until: 'check-2' }),
  );
  assert.deepEqual(d.names, [...STARTED, 'pr-find-1-1', 'turn-checks-1-1', 'guard-2-1', 'turn-2']);
  assert.deepEqual(opNamed(d, 'turn-checks-1-1'), {
    op: 'prWait',
    name: 'turn-checks-1-1',
    project: '/work/r',
    url: PR_URL,
    until: 'checks',
    timeout: '2 hours',
    waiting: { kind: 'checks', pr: 9 },
  });
});

test('two matching pull requests stop the run before any wait', async () => {
  const w = withPrs(runWorld(), openPr(), openPr({ number: 10, url: 'https://github.com/o/r/pull/10' }));
  const d = await driveWorld(w, script(CHECKS));
  assert.deepEqual(d.names, [...STARTED, 'pr-find-1-1', 'stop-record']);
  assert.equal(stopped(d), `2 pull requests of ${BRANCH} close issue 7`);
  assert.ok(!d.ops.some((o) => o.op === 'prWait'));
});

test('a pull request merged during the checks wait settles the run, with no guard and no write', async () => {
  const w = withPrs(runWorld(), openPr());
  w.state.hooks = {
    ...w.state.hooks,
    'pr-view': (s) => {
      s.prs[0]!.state = 'MERGED';
      s.prs[0]!.mergedAt = '2026-12-13T08:00:00Z';
      s.item.issue.state = 'CLOSED';
    },
  };
  const merged = { state: 'merged', checks: 'passing', url: PR_URL } as const;
  const d = await driveWorld(w, script(CHECKS, { prWait: { 'turn-checks-1-1': merged } }));
  assert.deepEqual(d.names, [...STARTED, 'pr-find-1-1', 'turn-checks-1-1', 'settled-1']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'CLOSED', pullRequest: PR_URL });
  assert.equal(w.gh.writes().length, WRITES_AT_RUN_THREAD);
});

test('a pull request already merged at the lookup settles the run without a wait', async () => {
  const w = withPrs(runWorld(), openPr({ state: 'MERGED', mergedAt: '2026-12-13T08:00:00Z' }));
  const d = await driveWorld(w, script(CHECKS));
  assert.deepEqual(d.names, [...STARTED, 'pr-find-1-1', 'settled-1']);
  assert.deepEqual(d.end, { outcome: 'completed', issueState: 'OPEN', pullRequest: PR_URL });
});

test('a merged pull request whose identity does not hold stops the run', async () => {
  const w = withPrs(runWorld(), openPr({ state: 'MERGED', mergedAt: '2026-12-13T08:00:00Z' }));
  w.state.hooks = {
    ...w.state.hooks,
    'pr-view': (s) => {
      s.prs[0]!.closes = false;
    },
  };
  const d = await driveWorld(w, script(CHECKS));
  assert.deepEqual(d.names, [...STARTED, 'pr-find-1-1', 'settled-1', 'stop-record']);
  assert.equal(stopped(d), 'the pull request does not close issue 7');
});

test('a pull request closed during the checks wait stops the run', async () => {
  const w = withPrs(runWorld(), openPr());
  const closed = { state: 'closed', checks: 'none', url: PR_URL } as const;
  const d = await driveWorld(w, script(CHECKS, { prWait: { 'turn-checks-1-1': closed } }));
  assert.deepEqual(d.names, [...STARTED, 'pr-find-1-1', 'turn-checks-1-1', 'stop-record']);
  assert.equal(stopped(d), 'the pull request was closed without merging');
});

test('a turn that returns stopped ends the run with its reason', async () => {
  const d = await driveWorld(
    runWorld(),
    script(WAITING, { wait: { 'wait-1-1': 1 }, agent: { 'turn-2': done({ kind: 'stopped', reason: 'blocked' }) } }),
  );
  assert.deepEqual(d.names, [...STARTED, 'wait-1-1', 'guard-2-1', 'turn-2', 'stop-record']);
  assert.equal(stopped(d), `blocked (thread ${THREAD})`);
});

test('the agent unassigned during a wait fails the next guard: no turn and no write', async () => {
  const w = afterRunThread(runWorld(), (s) => {
    s.item.issue.assignees = [];
  });
  const d = await driveWorld(w, script(WAITING, { wait: { 'wait-1-1': 1 }, agent: { 'turn-2': planDone() } }));
  assert.deepEqual(d.names, [...STARTED, 'wait-1-1', 'guard-2-1', 'stop-record']);
  assert.equal(stopped(d), 'assignees is [], expected ["agent-bot"]');
  assert.equal(w.gh.writes().length, WRITES_AT_RUN_THREAD);
});

test('a board that names another server after an answer gives no answer turn and writes nothing', async () => {
  const w = runWorld();
  w.state.hooks = {
    'readme-node': (s) => {
      if (s.item.fields.runThread !== null) s.readme = s.readme.replace('server:env-1', 'server:env-2');
    },
  };
  const d = await driveWorld(w, script(QUESTION, { ask: { 'ask-1': ANSWER }, agent: { 'turn-2': planDone() } }));
  assert.deepEqual(d.names, [...STARTED, 'guard-question-1', 'stop-record']);
  assert.equal(stopped(d), 'the board names another conductor: server:env-2');
  assert.equal(w.gh.writes().length, WRITES_AT_RUN_THREAD);
});

test('a plan done whose head is not the branch head fails check-1 and stops', async () => {
  const d = await driveWorld(runWorld(), { agent: { 'turn-1': planDone(HEAD) } });
  assert.deepEqual(d.names, [...STARTED, 'check-1', 'stop-record']);
  assert.equal(stopped(d), 'the branch head is not the reported head');
});

test('a plan done that passes check-1 goes on past it', async () => {
  const w = afterRunThread(runWorld(), (s) => {
    s.heads[BRANCH] = HEAD;
  });
  w.state.compare[BRANCH] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
  };
  const d = await driveWorld(w, { agent: { 'turn-1': planDone(HEAD) }, until: 'guard-switch-1' });
  assert.deepEqual(d.names, [...STARTED, 'check-1']);
  assert.deepEqual(d.journal.get('check-1'), { ok: true, change: 'greet' });
});

test('an ordinary run interrupted after takeover-record still gives its record-only turn, posts one takeover comment and ends with takeover', async () => {
  const w = runWorld();
  const more = { ask: { 'ask-1': { choice: 'take over' } }, agent: { 'turn-2': planDone() } };
  const first = await driveWorld(w, script(QUESTION, { ...more, until: 'takeover-record' }));
  assert.equal(
    (w.state.issueComments[issueKey(w.state.repo.nameWithOwner, 7)] ?? []).filter((c) =>
      c.body.startsWith('Taken over by the owner.'),
    ).length,
    0,
  );
  const d = await driveWorld(w, script(QUESTION, more), first.journal);
  assert.ok(d.names.includes('takeover-record'), d.names.join(';'));
  assert.ok(d.names.includes('takeover-comment'), d.names.join(';'));
  assert.ok(d.names.includes('guard-2-1'), d.names.join(';'));
  assert.ok(d.names.includes('turn-2'), d.names.join(';'));
  assert.equal(
    (w.state.issueComments[issueKey(w.state.repo.nameWithOwner, 7)] ?? []).filter((c) =>
      c.body.startsWith('Taken over by the owner.'),
    ).length,
    1,
  );
  assert.equal((await readRecord(w.keys, RUN_ID))?.stopCode, 'takeover');
  assert.equal(stopped(d), 'taken over by the owner');
});
