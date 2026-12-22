import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  fakeGitHub,
  issueKey,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import type { CallResult, ClaimFacts, Deps, IssueComment, TemplateSet } from './conductor.types.mts';
import { loadTemplates } from './messages.mts';
import { claimHolds, notify, postTakeover, readTakeovers, takeoverText } from './owner.mts';

const DIR = 'modules/execution/skills/project-conductor/templates';
const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const TARGET = { board: BOARD, repo: REPO, issue: 1 };
const CLOCK = '2026-12-13T07:00:00.000Z';
const README = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'boardThread: thread-a',
  '```',
].join('\n');
const templates: TemplateSet = await loadTemplates((p) => readFile(p, 'utf8'), DIR);

/** What a notice is rendered with; the board thread reads every field. */
function noticeValues(): Record<string, unknown> {
  return {
    repo: REPO,
    issue: '1',
    attempt: '1',
    need: 'an answer to its question',
    textQuoted: 'Which thread is {{boardThread}}?',
  };
}

/** The JSON `t3 thread show` prints for a thread that exists. */
function shownJson(id: string): string {
  return JSON.stringify({
    thread: {
      threadId: id,
      title: id,
      archived: false,
      providerInstanceId: 'claudeAgent',
      model: 'm',
      activeRunId: null,
      lastActivityAt: null,
      newestTurn: null,
      pendingBackgroundTasks: [],
      pendingRequestCount: 0,
    },
    messages: [],
  });
}

/** The issue of the board, with the agent assigned and Attempt 1 written, as a run right after its claim has it. */
function claimed(): FakeBoardState {
  const state = boardState({ readme: README });
  state.item.issue.state = 'OPEN';
  state.item.issue.assignees = ['agent-bot'];
  state.item.fields.attempt = { number: 1 };
  return state;
}

/** The environment id file; every other path is read from disk, so the real templates load. */
async function readFileAt(path: string): Promise<string> {
  if (path === '/t3/userdata/environment-id') return 'env-1\n';
  return readFile(path, 'utf8');
}

/** A world with the given board and board threads; `existing` are the threads `t3 thread show` finds. */
function world(state: FakeBoardState = claimed(), existing = ['thread-a', 'thread-b']) {
  const gh = fakeGitHub(state);
  const t3 = fakeCaller([
    [
      /^thread show (\S+)/,
      (args): Partial<CallResult> =>
        existing.includes(args[2]!) ? { stdout: shownJson(args[2]!) } : { code: 1, stderr: 'no such thread' },
    ],
    [/^thread send /, {}],
  ]);
  const deps: Deps = {
    gh,
    git: fakeCaller([]),
    t3,
    readFile: readFileAt,
    now: fakeClock(CLOCK),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: DIR,
  };
  return { state, gh, t3, deps, store: fakeKeyStore() };
}

/** The texts sent with `t3 thread send <thread> -`, in call order. */
function sent(w: ReturnType<typeof world>): { line: string; input: string | undefined }[] {
  return w.t3.calls.flatMap((line, i) => (line.startsWith('thread send') ? [{ line, input: w.t3.inputs[i] }] : []));
}

/** One takeover comment as the issue's reads see it. */
const takeoverComment = (id: number, attempt: number, runId: string): IssueComment => ({
  id,
  author: 'agent-bot',
  body: `Taken over by the owner.\nAttempt: ${attempt}.\nRun: ${runId}.`,
  createdAt: CLOCK,
});

/** One restart comment as the restart run's own write leaves it. */
const restartComment = (id: number, attempt: number): IssueComment => ({
  id,
  author: 'agent-bot',
  body: `Run restarted by the conductor.\nAttempt: ${attempt}\nPrevious thread: thread-1\nReason: owner\n`,
  createdAt: CLOCK,
});

test('the takeover text is the three lines of the record', () => {
  assert.equal(takeoverText(templates, 2, 'run-1'), 'Taken over by the owner.\nAttempt: 2.\nRun: run-1.');
});

test('readTakeovers reads every record and skips a comment that is no record', () => {
  const comments: IssueComment[] = [
    {
      id: 1,
      author: 'agent-bot',
      body: 'Question from the task thread.\nResume in phase: plan.\n\nWhich name?',
      createdAt: CLOCK,
    },
    takeoverComment(2, 2, 'run-2'),
    { id: 3, author: 'agent-bot', body: 'Taken over by the owner.\nAttempt: two.\nRun: run-3.', createdAt: CLOCK },
    { id: 4, author: 'agent-bot', body: 'Taken over by the owner.\nAttempt: 1.', createdAt: CLOCK },
    { id: 5, author: 'o', body: 'Taken over by the owner.\r\nAttempt: 3.\r\nRun: run-3.\r\n', createdAt: CLOCK },
  ];
  assert.deepEqual(readTakeovers(comments), [
    { id: 2, attempt: 2, runId: 'run-2' },
    { id: 4, attempt: 1, runId: null },
    { id: 5, attempt: 3, runId: 'run-3' },
  ]);
});

test('an owner cancel right after the assignment posts the record', async () => {
  const w = world();
  assert.equal(await postTakeover(w.deps, TARGET, 'agent-bot', 1, 'run-1'), 'posted');
  assert.deepEqual(
    w.state.issueComments[issueKey(REPO, 1)]?.map((c) => c.body),
    ['Taken over by the owner.\nAttempt: 1.\nRun: run-1.'],
  );
  assert.deepEqual(w.gh.writes(), [`issue comment 1 --repo ${REPO} --body-file -`]);
});

test('an owner cancel with Attempt still empty is protected as attempt 1', async () => {
  const state = claimed();
  state.item.fields.attempt = null;
  const w = world(state);
  assert.equal(await postTakeover(w.deps, TARGET, 'agent-bot', 1, 'run-1'), 'posted');
  assert.equal(w.state.issueComments[issueKey(REPO, 1)]?.length, 1);
});

test('an owner cancel before the claim writes nothing', async () => {
  const state = claimed();
  state.item.issue.assignees = [];
  state.item.fields.attempt = null;
  const w = world(state);
  assert.equal(await postTakeover(w.deps, TARGET, 'agent-bot', 1, 'run-1'), 'refused');
  assert.equal(w.state.issueComments[issueKey(REPO, 1)], undefined);
  assert.deepEqual(w.gh.writes(), []);
});

test('a record already there is not posted again', async () => {
  const state = claimed();
  state.issueComments[issueKey(REPO, 1)] = [takeoverComment(4, 1, 'run-1')];
  const w = world(state);
  assert.equal(await postTakeover(w.deps, TARGET, 'agent-bot', 1, 'run-1'), 'exists');
  assert.deepEqual(w.gh.writes(), []);
});

test("a record written by someone else does not block the agent's own", async () => {
  const state = claimed();
  state.issueComments[issueKey(REPO, 1)] = [{ ...takeoverComment(4, 1, 'run-x'), author: 'o' }];
  const w = world(state);
  assert.equal(await postTakeover(w.deps, TARGET, 'agent-bot', 1, 'run-1'), 'posted');
  assert.deepEqual(
    w.state.issueComments[issueKey(REPO, 1)]?.map((c) => c.author),
    ['o', 'agent-bot'],
  );
});

test('a queued restart cancelled by the owner posts for its attempt', async () => {
  const state = claimed();
  state.item.fields.attempt = { number: 2 };
  state.issueComments[issueKey(REPO, 1)] = [restartComment(5, 2)];
  const w = world(state);
  assert.equal(await postTakeover(w.deps, { ...TARGET, restart: 5 }, 'agent-bot', 2, 'run-2'), 'posted');
  assert.deepEqual(
    w.state.issueComments[issueKey(REPO, 1)]?.map((c) => c.body),
    [restartComment(5, 2).body, 'Taken over by the owner.\nAttempt: 2.\nRun: run-2.'],
  );
});

test('a fabricated restart gets no record', async () => {
  const state = claimed();
  state.item.fields.attempt = { number: 2 };
  state.issueComments[issueKey(REPO, 1)] = [{ ...restartComment(6, 2), author: 'o' }];
  const w = world(state);
  assert.equal(await postTakeover(w.deps, { ...TARGET, restart: 5 }, 'agent-bot', 2, 'run-2'), 'refused');
  assert.deepEqual(w.gh.writes(), []);
});

test('a restart cancelled with Attempt still empty gets no record', async () => {
  const state = claimed();
  state.item.fields.attempt = null;
  state.issueComments[issueKey(REPO, 1)] = [restartComment(5, 2)];
  const w = world(state);
  assert.equal(await postTakeover(w.deps, { ...TARGET, restart: 5 }, 'agent-bot', 2, 'run-2'), 'refused');
  assert.deepEqual(w.gh.writes(), []);
});

test('a competing unassignment refuses the record', async () => {
  const w = world();
  w.state.hooks = {
    reread: (s) => {
      s.item.issue.assignees = [];
    },
  };
  assert.equal(await postTakeover(w.deps, TARGET, 'agent-bot', 1, 'run-1'), 'refused');
  assert.equal(w.state.issueComments[issueKey(REPO, 1)], undefined);
  assert.deepEqual(w.gh.writes(), []);
});

test('a board that names another server refuses the record', async () => {
  const state = claimed();
  state.readme = README.replace('server:env-1', 'server:env-2');
  const w = world(state);
  assert.equal(await postTakeover(w.deps, TARGET, 'agent-bot', 1, 'run-1'), 'refused');
  assert.deepEqual(w.gh.writes(), []);
});

test('a notice is sent once for one reason', async () => {
  const w = world();
  assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', 'stopped', noticeValues()), 'sent');
  assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', 'stopped', noticeValues()), 'already');
  assert.deepEqual(
    sent(w).map((s) => s.line),
    ['thread send thread-a -'],
  );
  assert.deepEqual(w.store.values.get('project-conductor/notice/run-1'), ['run-1/stopped']);
});

test('two ticks over one paused run send one notice', async () => {
  const w = world();
  const both = await Promise.all([
    notify(w.deps, w.store, BOARD, 'run-1', 'paused', noticeValues()),
    notify(w.deps, w.store, BOARD, 'run-1', 'paused', noticeValues()),
  ]);
  assert.deepEqual(both.sort(), ['already', 'sent']);
  assert.equal(sent(w).length, 1);
});

test('the notice holds its reason and the task text unchanged for every reason of the list', async () => {
  const reasons = [
    'question-1',
    'question-2',
    'wait-timeout-1',
    'care-pause-1',
    'paused',
    'stopped',
    'attempts-used-up',
    'restarted-2',
    'restart-failed-2',
  ];
  const w = world();
  for (const reason of reasons) {
    assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', reason, noticeValues()), 'sent', reason);
  }
  const texts = sent(w).map((s) => s.input ?? '');
  assert.equal(texts.length, reasons.length);
  for (const [i, reason] of reasons.entries()) {
    assert.ok(texts[i]!.includes(`Reason: ${reason}.\n`), reason);
    assert.ok(texts[i]!.includes('Which thread is {{boardThread}}?'), reason);
    assert.ok(texts[i]!.startsWith('Notice from the conductor workflow of this board'), reason);
  }
  assert.deepEqual(
    w.store.values.get('project-conductor/notice/run-1'),
    reasons.map((r) => `run-1/${r}`),
  );
});

test('no board thread sends nothing and records nothing', async () => {
  const state = claimed();
  state.readme = README.replace('boardThread: thread-a\n', '');
  const w = world(state);
  assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', 'stopped', noticeValues()), 'no-thread');
  assert.deepEqual(sent(w), []);
  assert.equal(w.store.values.get('project-conductor/notice/run-1'), undefined);
});

test('a board thread that does not exist sends nothing', async () => {
  const state = claimed();
  state.readme = README.replace('thread-a', 'thread-gone');
  const w = world(state);
  assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', 'stopped', noticeValues()), 'no-thread');
  assert.deepEqual(sent(w), []);
});

test('the next notice goes to a replaced board thread', async () => {
  const w = world();
  assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', 'stopped', noticeValues()), 'sent');
  w.state.readme = README.replace('thread-a', 'thread-b');
  assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', 'paused', noticeValues()), 'sent');
  assert.equal(await notify(w.deps, w.store, BOARD, 'run-1', 'stopped', noticeValues()), 'already');
  assert.deepEqual(
    sent(w).map((s) => s.line),
    ['thread send thread-a -', 'thread send thread-b -'],
  );
});

test('a failed send is a result, not an exception', async () => {
  const w = world();
  const deps: Deps = {
    ...w.deps,
    t3: fakeCaller([
      [/^thread show /, { stdout: shownJson('thread-a') }],
      [/^thread send /, { code: 1, stderr: 'boom' }],
    ]),
  };
  assert.equal(await notify(deps, w.store, BOARD, 'run-1', 'stopped', noticeValues()), 'failed');
});

// ---- the claim guard and a closed issue ----

/** The facts of the claimed issue, enough for `claimHolds` to check the board and the issue. */
function claimFacts(state: FakeBoardState): ClaimFacts {
  return { projectId: state.projectId, repo: REPO, issue: 1, agent: 'agent-bot', attempt: 1 } as ClaimFacts;
}

test('claimHolds: a closed issue fails unless closedOk, and an unassigned item fails either way', async () => {
  const open = world();
  open.state.item.issue.number = 1;
  assert.equal(await claimHolds(open.deps, claimFacts(open.state)), true);

  const closed = world();
  closed.state.item.issue.number = 1;
  closed.state.item.issue.state = 'CLOSED';
  assert.equal(await claimHolds(closed.deps, claimFacts(closed.state)), false);
  assert.equal(await claimHolds(closed.deps, claimFacts(closed.state), { closedOk: true }), true);

  closed.state.item.issue.assignees = [];
  assert.equal(await claimHolds(closed.deps, claimFacts(closed.state), { closedOk: true }), false);
});
