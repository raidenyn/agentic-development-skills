import assert from 'node:assert/strict';
import { test } from 'node:test';
import { README, boardWorld, fakeThread, type BoardWorld } from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, issueKey } from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import { authoritative, classify, forCurrentClaim, readItems } from './classify.mts';
import type {
  BoardItem,
  CallResult,
  Caller,
  Deps,
  IssueComment,
  ItemRead,
  RunInfo,
  RunRecord,
} from './conductor.types.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'o/r';
const ISSUE = 7;
const READY = '2026-12-13T04:19:46Z';
const LATER = '2026-12-13T05:00:00Z';
const AGENT = 'agent-bot';

function connection<T>(nodes: T[]): { totalCount: number; nodes: T[] } {
  return { totalCount: nodes.length, nodes };
}

/** What a test replaces of the claimed item; the rest is an attempt-1 claim in Run phase plan. */
interface ItemOver {
  state?: 'OPEN' | 'CLOSED';
  status?: string | null;
  attempt?: number | null;
  runPhase?: string | null;
  runThread?: string | null;
  labels?: string[];
  assignees?: string[];
}

/** One issue item of the board, claimed by default. */
function item(over: ItemOver = {}): BoardItem {
  const status = over.status === undefined ? 'In progress' : over.status;
  const attempt = over.attempt === undefined ? 1 : over.attempt;
  const runPhase = over.runPhase === undefined ? 'plan' : over.runPhase;
  const runThread = over.runThread === undefined ? 'thread-1' : over.runThread;
  return {
    id: 'item-1',
    type: 'ISSUE',
    isArchived: false,
    status: status === null ? null : { name: status, updatedAt: READY },
    phase: null,
    runPhase: runPhase === null ? null : { name: runPhase },
    attempt: attempt === null ? null : { number: attempt },
    runThread: runThread === null ? null : { text: runThread },
    content: {
      id: 'issue-1',
      number: ISSUE,
      title: 'Task',
      state: over.state ?? 'OPEN',
      closedAt: null,
      body: '<!-- task: o/rfc/7 -->\nGoal: greet.',
      repository: { nameWithOwner: REPO, owner: { login: 'o' } },
      milestone: null,
      author: { login: 'o' },
      assignees: connection((over.assignees ?? [AGENT]).map((login) => ({ login }))),
      labels: connection((over.labels ?? []).map((name) => ({ name }))),
      blockedBy: connection([]),
      linkedBranches: connection([]),
      closedByPullRequestsReferences: connection([]),
      userContentEdits: connection([]),
      editIds: [],
    },
  };
}

/** One run of the item as the board's run list reports it; attempt 1, finished, unless `over` says otherwise. */
function run(id: string, over: Partial<RunInfo> = {}): RunInfo {
  return {
    id,
    key: `${REPO}#${ISSUE} attempt 1 ready ${READY}`,
    title: `${REPO}#${ISSUE} attempt 1`,
    status: 'completed',
    tags: [BOARD],
    startedAt: READY,
    ...over,
  };
}

/** One run record of the item; a claimed attempt 1 whose Ready stamp is READY, unless `over` says otherwise. */
function record(over: Partial<RunRecord> = {}): RunRecord {
  return {
    board: BOARD,
    repo: REPO,
    issue: ISSUE,
    attempt: 1,
    ready: READY,
    launchKey: `${REPO}#${ISSUE} attempt 1`,
    acquired: [],
    isRestart: false,
    claim: 'partial',
    ...over,
  };
}

function stored(runId: string, over: Partial<RunRecord> = {}): { runId: string; record: RunRecord } {
  return { runId, record: record(over) };
}

function comment(id: number, body: string): IssueComment {
  return { id, author: AGENT, body, createdAt: READY };
}

/** The agent's takeover record: `Taken over by the owner.` with its attempt and the run it names. */
function takeover(id: number, attempt: number, runId: string): IssueComment {
  return comment(id, `Taken over by the owner.\nAttempt: ${attempt}.\nRun: ${runId}.`);
}

/** The agent's restart comment of attempt `attempt`. */
function restart(id: number, attempt: number): IssueComment {
  return comment(id, `Run restarted by the conductor.\nAttempt: ${attempt}\nPrevious thread: none\nReason: dead\n`);
}

/** The agent's completion comment of a restart of attempt `attempt`. */
function restartDone(id: number, attempt: number): IssueComment {
  return comment(id, `Run restart complete.\nAttempt: ${attempt}\nThread: thread-2\n`);
}

/** What the classifier reads of the item; nothing failed, no comments, no runs, no records and no tick decision. */
function read(over: Partial<ItemRead> = {}): ItemRead {
  return {
    item: item(),
    comments: [],
    labelEvents: [],
    runs: [],
    records: [],
    thread: null,
    agent: AGENT,
    restartDecisions: [],
    ...over,
  };
}

test('Takeover, then the thread is archived: the takeover record protects the item', () => {
  const read1 = read({
    comments: [takeover(101, 1, 'run-1')],
    records: [stored('run-1', { claim: 'complete', outcome: 'stopped' })],
    runs: [run('run-1', { status: 'stopped' })],
    thread: 'archived',
  });
  const verdict = classify(read1);
  assert.equal(verdict.row, 1);
  assert.equal(verdict.runId, 'run-1');
});

test('Takeover comment of an earlier claim: the old comment protects nothing and the item goes to the restart gate', () => {
  const first = stored('run-1', { claim: 'partial', outcome: 'stopped' });
  const second = stored('run-2', { claim: 'partial', outcome: 'stopped', ready: LATER });
  const verdict = classify(
    read({
      comments: [takeover(101, 1, 'run-1')],
      records: [first, second],
      runs: [
        run('run-1', { status: 'stopped' }),
        run('run-2', { status: 'stopped', key: `${REPO}#${ISSUE} attempt 1 ready ${LATER}` }),
      ],
    }),
  );
  assert.equal(verdict.row, 4);
  assert.equal(verdict.runId, 'run-2');
  assert.equal(forCurrentClaim(first.record, item(), true), false);
});

test('a takeover comment whose attempt differs from the board protects nothing', () => {
  const verdict = classify(
    read({
      comments: [takeover(101, 2, 'run-1')],
      records: [stored('run-1', { claim: 'complete', outcome: 'stopped' })],
      runs: [run('run-1', { status: 'stopped' })],
    }),
  );
  assert.equal(verdict.row, 4);
  assert.equal(verdict.runId, 'run-1');
});

test('an attempt-1 takeover comment on an empty Attempt protects nothing while the agent is unassigned', () => {
  const verdict = classify(
    read({
      item: item({ attempt: null, assignees: [] }),
      comments: [takeover(101, 1, 'run-1')],
    }),
  );
  assert.equal(verdict.row, 5);
});

test('an attempt-1 takeover comment on an empty Attempt protects the claim while the agent is still assigned', () => {
  const verdict = classify(read({ item: item({ attempt: null }), comments: [takeover(101, 1, 'run-1')] }));
  assert.equal(verdict.row, 1);
});

test('Unassigned between two claim writes: the record is for the current claim', () => {
  const verdict = classify(
    read({
      item: item({ attempt: null, assignees: [] }),
      records: [stored('run-1', { claim: 'partial', acquired: ['status'], outcome: 'stopped' })],
      runs: [run('run-1', { status: 'stopped' })],
    }),
  );
  assert.equal(verdict.row, 4);
  assert.equal(verdict.runId, 'run-1');
});

test('Cancelled by the owner right after the assignment: the record protects the item', () => {
  const verdict = classify(
    read({
      item: item({ attempt: null }),
      records: [
        stored('run-1', { claim: 'partial', acquired: ['assignees'], ownerCancel: true, outcome: 'cancelled' }),
      ],
      runs: [run('run-1', { status: 'cancelled' })],
    }),
  );
  assert.equal(verdict.row, 1);
  assert.equal(verdict.runId, 'run-1');
});

test('Two attempt-1 runs: the first record authorizes no write and the second claim is not released', () => {
  const first = stored('run-1', { claim: 'partial', outcome: 'stopped' });
  const second = stored('run-2', { claim: 'partial', ready: LATER });
  const records = [first, second];
  const verdict = classify(
    read({
      records,
      runs: [
        run('run-1', { status: 'stopped' }),
        run('run-2', { status: 'running', key: `${REPO}#${ISSUE} attempt 1 ready ${LATER}` }),
      ],
    }),
  );
  assert.equal(authoritative(records)?.runId, 'run-2');
  assert.equal(verdict.row, 2);
  assert.equal(verdict.runId, 'run-2');
});

test('an ordinary next-attempt run does not suppress Repair, a restart run of the next attempt does', () => {
  const ordinary = classify(
    read({ runs: [run('run-2', { status: 'running', key: `${REPO}#${ISSUE} attempt 2 ready ${LATER}` })] }),
  );
  assert.equal(ordinary.row, 5);
  const restartNext = classify(
    read({
      comments: [restart(201, 2)],
      runs: [run('run-2', { status: 'running', key: `${REPO}#${ISSUE} attempt 2 restart 201 try 1` })],
    }),
  );
  assert.equal(restartNext.row, 2);
  assert.equal(restartNext.runId, 'run-2');
});

test('Interrupted restart, label removed: the unfinished restart is row 3', () => {
  const verdict = classify(
    read({
      item: item({ attempt: 2, labels: [] }),
      comments: [restart(201, 2)],
      labelEvents: [{ actor: 'o', label: 'blocked', action: 'unlabeled', createdAt: LATER }],
    }),
  );
  assert.equal(verdict.row, 3);
});

test('Restart interrupted before its label decision: the completion comment and blocked keep row 3', () => {
  const verdict = classify(
    read({
      item: item({ attempt: 2, labels: ['blocked'] }),
      comments: [restart(201, 2), restartDone(202, 2)],
      records: [stored('run-2', { attempt: 2, isRestart: true, claim: 'complete', outcome: 'stopped' })],
      runs: [run('run-2', { status: 'stopped', key: `${REPO}#${ISSUE} attempt 2 restart 201 try 1` })],
    }),
  );
  assert.equal(verdict.row, 3);
});

test('a recorded step-14 decision ends the restart', () => {
  const verdict = classify(
    read({
      item: item({ attempt: 2, labels: ['blocked'] }),
      comments: [restart(201, 2), restartDone(202, 2)],
      records: [
        stored('run-2', {
          attempt: 2,
          isRestart: true,
          claim: 'complete',
          outcome: 'stopped',
          labelDecision: 'kept',
        }),
      ],
      runs: [run('run-2', { status: 'stopped', key: `${REPO}#${ISSUE} attempt 2 restart 201 try 1` })],
    }),
  );
  assert.equal(verdict.row, 4);
  assert.equal(verdict.runId, 'run-2');
});

test('a tick record of step 14 keeps the restart finished, whatever `blocked` says', () => {
  const verdict = classify(
    read({
      item: item({ attempt: 2, labels: ['blocked'] }),
      comments: [restart(201, 2), restartDone(202, 2)],
      records: [stored('run-2', { attempt: 2, isRestart: true, claim: 'complete', outcome: 'stopped' })],
      runs: [run('run-2', { status: 'stopped', key: `${REPO}#${ISSUE} attempt 2 restart 201 try 1` })],
      restartDecisions: [{ comment: 201, decision: 'kept' }],
    }),
  );
  assert.equal(verdict.row, 4);
  assert.equal(verdict.runId, 'run-2');
});

test('Restart run cancelled while queued: its record and its takeover comment protect the item', () => {
  const verdict = classify(
    read({
      item: item({ attempt: 2 }),
      comments: [restart(201, 2), takeover(203, 2, 'run-2')],
      records: [
        stored('run-2', { attempt: 2, isRestart: true, claim: 'none', ownerCancel: true, outcome: 'cancelled' }),
      ],
      runs: [run('run-2', { status: 'cancelled', key: `${REPO}#${ISSUE} attempt 2 restart 201 try 1` })],
    }),
  );
  assert.equal(verdict.row, 1);
  assert.equal(verdict.runId, 'run-2');
});

test('Takeover chosen, comment not written: the run record protects the item', () => {
  const verdict = classify(
    read({
      records: [stored('run-1', { claim: 'complete', takeover: true, outcome: 'stopped' })],
      runs: [run('run-1', { status: 'stopped' })],
    }),
  );
  assert.equal(verdict.row, 1);
  assert.equal(verdict.runId, 'run-1');
});

test('Unreadable stop reason and a missing thread: the ended run of the current claim is row 4', () => {
  const verdict = classify(
    read({
      records: [stored('run-1', { claim: 'complete', outcome: 'stopped' })],
      runs: [run('run-1', { status: 'stopped' })],
      thread: 'missing',
    }),
  );
  assert.equal(verdict.row, 4);
  assert.equal(verdict.runId, 'run-1');
});

test('Stopped plan turn with no thread recorded: the ended run of the current claim is row 4', () => {
  const verdict = classify(
    read({
      item: item({ runThread: null }),
      records: [stored('run-1', { claim: 'complete', outcome: 'stopped', stopCode: 'check-failed' })],
      runs: [run('run-1', { status: 'stopped' })],
    }),
  );
  assert.equal(verdict.row, 4);
  assert.equal(verdict.runId, 'run-1');
});

test('no run of the current attempt at all is row 5', () => {
  const verdict = classify(read());
  assert.equal(verdict.row, 5);
  assert.equal(verdict.runId, undefined);
});

test('a record of an earlier attempt decides nothing after a restart advanced Attempt', () => {
  const verdict = classify(
    read({
      item: item({ attempt: 2 }),
      records: [stored('run-1', { claim: 'complete', outcome: 'stopped' })],
      runs: [run('run-1', { status: 'stopped' })],
    }),
  );
  assert.equal(verdict.row, 5);
});

test('a takeover comment with no run record at all decides by its attempt alone', () => {
  const sameAttempt = classify(read({ comments: [takeover(101, 1, 'run-1')] }));
  assert.equal(sameAttempt.row, 1);
  const laterAttempt = classify(read({ item: item({ attempt: 2 }), comments: [takeover(101, 1, 'run-1')] }));
  assert.equal(laterAttempt.row, 5);
});

test('a record with no claim intent is not authoritative', () => {
  assert.equal(authoritative([stored('run-1', { claim: 'none' })]), null);
});

test('readItems reads one claimed item, a failed thread as unknown and failed comment and event reads as null', async () => {
  const w = boardWorld();
  w.state.readme = README;
  w.state.repo = { ...w.state.repo, nameWithOwner: REPO, owner: 'o' };
  w.state.item.issue.number = ISSUE;
  w.state.item.issue.repository = REPO;
  w.state.item.fields.status = { name: 'In progress', updatedAt: READY };
  w.state.item.fields.attempt = { number: 1 };
  w.state.item.fields.runThread = { text: 'thread-1' };
  w.state.item.issue.assignees = [AGENT];
  w.threads.set('thread-1', fakeThread({ id: 'thread-1', unreadable: true }));
  await w.store.put('project-conductor/run/run-1', record());
  const board = await readBoardItems(w.deps, BOARD);
  assert.equal(board.items.length, 1);
  const runs: RunInfo[] = [run('run-1', { status: 'running' })];
  const items = await readItems(failingDeps(w), { store: w.store, runs: async () => runs }, board);
  assert.equal(items.length, 1);
  const read1 = items[0]!;
  assert.equal(read1.comments, null);
  assert.equal(read1.labelEvents, null);
  assert.equal(read1.thread, 'unknown');
  assert.deepEqual(
    read1.runs.map((r) => r.id),
    ['run-1'],
  );
  assert.deepEqual(
    read1.records.map((r) => r.runId),
    ['run-1'],
  );
});

test("readItems reads one ItemRead per claimed item, with the agent's own comments and the item's runs", async () => {
  const w = boardWorld();
  w.state.readme = README;
  w.state.repo = { ...w.state.repo, nameWithOwner: REPO, owner: 'o' };
  w.state.item.issue.number = ISSUE;
  w.state.item.issue.repository = REPO;
  w.state.item.fields.status = { name: 'In progress', updatedAt: READY };
  w.state.item.fields.attempt = { number: 1 };
  w.state.boards[0]!.items.push(fakeItem(ISSUE + 1));
  w.state.issueComments[issueKey(REPO, ISSUE)] = [
    { id: 1, author: AGENT, body: 'Taken over by the owner.', createdAt: READY },
    { id: 2, author: 'someone', body: 'Taken over by the owner.', createdAt: READY },
  ];
  await w.store.put('project-conductor/run/run-1', record());
  const board = await readBoardItems(w.deps, BOARD);
  assert.equal(board.items.length, 2);
  const runs: RunInfo[] = [run('run-1', { status: 'running' })];
  const items = await readItems(w.deps, { store: w.store, runs: async () => runs }, board);
  assert.equal(items.length, 1);
  const read1 = items[0]!;
  assert.equal(read1.item.content.number, ISSUE);
  assert.deepEqual(
    read1.comments?.map((c) => c.id),
    [1],
  );
  assert.deepEqual(
    read1.runs.map((r) => r.id),
    ['run-1'],
  );
  assert.deepEqual(
    read1.records.map((r) => r.runId),
    ['run-1'],
  );
});

test("readItems carries the tick's step-14 decision for the item's restart comment", async () => {
  const w = claimedWorld();
  w.state.issueComments[issueKey(REPO, ISSUE)] = [
    { id: 201, author: AGENT, body: restart(201, 2).body, createdAt: READY },
  ];
  await w.store.put('project-conductor/restart/201', 'kept');
  const board = await readBoardItems(w.deps, BOARD);
  const [read1] = await readItems(w.deps, { store: w.store, runs: async () => [] }, board);
  assert.deepEqual(read1?.restartDecisions, [{ comment: 201, decision: 'kept' }]);
});

test('a not-found failure that does not name the thread is unknown, a thread-specific absence is missing', async () => {
  const w = claimedWorld();
  w.state.item.fields.runThread = { text: 'thread-1' };
  w.threads.set('thread-1', fakeThread({ id: 'thread-1' }));
  const board = await readBoardItems(w.deps, BOARD);
  const threadOf = async (stderr: string) => {
    const t3: Caller = async (args, opts) =>
      /^thread show thread-1\b/.test(args.join(' '))
        ? { code: 1, stdout: '', stderr, timedOut: false }
        : w.deps.t3(args, opts);
    const [read1] = await readItems({ ...w.deps, t3 }, { store: w.store, runs: async () => [] }, board);
    return read1?.thread;
  };
  assert.equal(await threadOf('t3: configuration file not found'), 'unknown');
  assert.equal(await threadOf('t3: no such thread thread-10'), 'unknown');
  assert.equal(await threadOf('t3: thread thread-10 not found'), 'unknown');
  assert.equal(await threadOf('t3: thread_not_found'), 'missing');
  assert.equal(await threadOf('t3: thread thread-1 not found'), 'missing');
});

/** A world whose one board item is an attempt-1 claim of the agent: Status "In progress" and assigned. */
function claimedWorld(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.state.repo = { ...w.state.repo, nameWithOwner: REPO, owner: 'o' };
  w.state.item.issue.number = ISSUE;
  w.state.item.issue.repository = REPO;
  w.state.item.fields.status = { name: 'In progress', updatedAt: READY };
  w.state.item.fields.attempt = { number: 1 };
  w.state.item.issue.assignees = [AGENT];
  return w;
}

/** The world's `gh` and `t3` with the issue's comments, its label events and the thread answering a failure. */
function failingDeps(w: BoardWorld): Deps {
  const gh: Caller = async (args, opts): Promise<CallResult> => {
    const line = args.join(' ');
    if (/\/issues\/\d+\/(comments|events)/.test(line))
      return { code: 1, stdout: '', stderr: 'gh: HTTP 500', timedOut: false };
    return w.deps.gh(args, opts);
  };
  const t3: Caller = async (args, opts): Promise<CallResult> => {
    if (/^thread show thread-1\b/.test(args.join(' ')))
      return { code: 1, stdout: '', stderr: 't3: the thread store cannot be read', timedOut: false };
    return w.deps.t3(args, opts);
  };
  return { ...w.deps, gh, t3 };
}

test('Important 5: unreadable comments protect the item as unknown', () => {
  const verdict = classify(
    read({
      comments: null,
      records: [stored('run-1', { claim: 'complete', outcome: 'stopped' })],
      runs: [run('run-1', { status: 'stopped' })],
    }),
  );
  assert.equal(verdict.row, 1);
  assert.equal(verdict.runId, undefined);
});

test('Important 5: more than 100 comments are all read and a takeover on the last page protects', async () => {
  const w = boardWorld();
  w.state.readme = README;
  w.state.repo = { ...w.state.repo, nameWithOwner: REPO, owner: 'o' };
  w.state.item.issue.number = ISSUE;
  w.state.item.issue.repository = REPO;
  w.state.item.fields.status = { name: 'In progress', updatedAt: READY };
  w.state.item.fields.attempt = { number: 1 };
  w.state.item.fields.runThread = { text: 'thread-1' };
  w.state.item.issue.assignees = [AGENT];
  w.state.issueComments[issueKey(REPO, ISSUE)] = [
    ...Array.from({ length: 100 }, (_, i) => ({ id: i + 1, author: 'someone', body: 'chatter', createdAt: READY })),
    { id: 101, author: AGENT, body: takeover(101, 1, 'run-1').body, createdAt: READY },
  ];
  await w.store.put('project-conductor/run/run-1', record({ claim: 'complete', outcome: 'stopped' }));
  const board = await readBoardItems(w.deps, BOARD);
  const [read1] = await readItems(
    w.deps,
    { store: w.store, runs: async () => [run('run-1', { status: 'stopped' })] },
    board,
  );
  assert.equal(read1?.comments?.length, 1);
  assert.equal(classify(read1!).row, 1);
});
