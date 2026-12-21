import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  anyAgent,
  boardWorld,
  driveScript,
  fakeThread,
  type BoardWorld,
  type FakeThread,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import {
  fakeItem,
  type FakeItem,
  type FakeItemOver,
  type FakePr,
} from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  ItemRead,
  Op,
  RunInfo,
  RunRecord,
  SettleResult,
  TickCtx,
} from './conductor.types.mts';
import { parseSettings } from './settings.mts';
import { settle, settleThread } from './settle.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const AGENT = 'agent-bot';
const KEY = `${REPO}#${ISSUE} attempt 1`;
const BRANCH = 'feat/1-greet';
const BLOCKED = 'blocked';
const PROJECT_KEY = `project-conductor/project/${REPO}`;
const KEEPER_KEY = 'project-conductor/keeper';
/** The times the merge tests compare against the world's fixed clock. */
const TEN_MINUTES_AGO = '2026-12-13T06:50:00.000Z';
const TWO_MINUTES_AGO = '2026-12-13T06:58:00.000Z';
const EIGHT_DAYS_AGO = '2026-12-05T07:00:00.000Z';

/**
 * A board this server conducts, with the keeper folder and the project entry, and a keeper turn that settles the
 * world's threads, as the real turn's `t3_thread_organize` does.
 */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  w.store.values.set(PROJECT_KEY, { folder: '/work/r' });
  w.answers.agent = anyAgent(() => {
    for (const thread of w.threads.values()) thread.settled = true;
    return { outcome: 'done', value: { done: true } };
  });
  return w;
}

/** One claimed issue, assigned to the agent in Run phase plan at attempt 1. */
function claimed(n = ISSUE, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: { author: 'o', body: `<!-- task: o/rfc/${n} -->`, assignees: [AGENT], ...over.issue },
    fields: {
      status: { name: 'In progress', updatedAt: READY },
      attempt: { number: 1 },
      runPhase: { name: 'plan' },
      runThread: { text: '' },
      ...over.fields,
    },
  });
}

/** Puts `items` on the world's only board, the first one being the item the fake reports for its issue. */
function seed(w: BoardWorld, items: FakeItem[]): void {
  w.state.boards[0]!.items = items;
  w.state.item = items[0]!;
}

/** A live thread of the world, idle on `branch` unless `over` says otherwise. */
function thread(w: BoardWorld, over: Partial<FakeThread> & { id: string }): void {
  w.threads.set(over.id, fakeThread({ branch: BRANCH, ...over }));
}

/** A merged pull request from `branch` by the agent, merged at `mergedAt`. */
function merged(w: BoardWorld, mergedAt = TEN_MINUTES_AGO): FakePr {
  const pr: FakePr = {
    number: 9,
    state: 'MERGED',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: 'Closes #1',
    url: `https://github.com/${REPO}/pull/9`,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt,
    closes: true,
  };
  w.state.prs.push(pr);
  return pr;
}

/** The board a world reads, after its items were seeded. */
async function boardOf(w: BoardWorld): Promise<BoardRead> {
  return readBoardItems(w.deps, BOARD);
}

/** One item read of the board's item `id`, with the run list and record the tick read. */
function readOf(board: BoardRead, id: string, over: Partial<ItemRead> = {}): ItemRead {
  const item = board.items.find((i) => i.id === id) as BoardItem;
  return {
    item,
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

/** A record of the item's current claim: an attempt-1 run that ended completed in `threadId`. */
function recordOf(over: Partial<RunRecord> = {}): RunRecord {
  return {
    board: BOARD,
    repo: REPO,
    issue: ISSUE,
    attempt: 1,
    ready: READY,
    launchKey: KEY,
    acquired: [],
    isRestart: false,
    claim: 'partial',
    outcome: 'completed',
    threadId: 'thread-1',
    ...over,
  };
}

/** The tick's `ctx` over one board read and one read per item. */
function ctxFor(w: BoardWorld, board: BoardRead, reads: ItemRead[]): TickCtx {
  return {
    deps: w.deps,
    runId: 'run-1',
    input: { trigger: 'timer' },
    board: { ...board, items: reads.map((r) => r.item) },
    settings: parseSettings(README).settings,
    boardGaps: [],
    gapped: [],
    repoGaps: [],
    items: reads,
    gate: function* (): Generator<Op, void, unknown> {},
    stuck: () => 'unknown',
  };
}

/** A run of the item's current attempt, as the board's run list reports it. */
function run(id: string, status: string): RunInfo {
  return {
    id,
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status,
    tags: [BOARD],
    startedAt: READY,
  };
}

const actions = (results: SettleResult[]): string[][] => results.map((r) => [r.issue, r.action]);

/** Drives `settle(ctx)` of the world, with the keeper turn's script, and answers its report. */
function settleOf(w: BoardWorld, ctx: TickCtx): Promise<{ value: SettleResult[]; ops: Op[] }> {
  return driveScript(w, settle(ctx), w.answers);
}

/** The agent's stop comment of one step. */
const stopBody = (reason: string, step = 'Settle'): string =>
  `Run stopped by the conductor.\nStep: ${step}.\nReason: ${reason}.\n`;

test('settleThread: the Run thread, else the current claim record, else none, and a disagreement is ambiguous', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  const board = await boardOf(w);
  const base = readOf(board, board.items[0]!.id);
  const bare = { ...base, item: { ...base.item, runThread: null } };
  const claim = { runId: 'run-1', record: recordOf() };

  assert.deepEqual(settleThread(base), { thread: 'thread-1' });
  assert.deepEqual(settleThread({ ...bare, records: [claim] }), { thread: 'thread-1' });
  assert.deepEqual(settleThread(bare), { none: true });
  assert.deepEqual(
    settleThread({ ...base, records: [{ runId: 'run-1', record: recordOf({ threadId: 'thread-2' }) }] }),
    {
      ambiguous: true,
    },
  );
});

test('a trusted merge after the run ended settles the thread, reports done and writes no Status', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, board.items[0]!.id, { records: [{ runId: 'run-1', record: recordOf() }] }),
  ]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'done']]);
  assert.equal(w.threads.get('thread-1')?.settled, true);
  assert.deepEqual(w.gh.writes(), []);
});

test('merged, issue still open: blocked and the Step: Settle. comment are written before the thread is settled', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'done']]);
  assert.equal(done.value[0]?.detail, 'merged without closing its issue');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.deepEqual(
    (w.state.issueComments[`${REPO}#${ISSUE}`] ?? []).map((c) => c.body),
    [stopBody('merged without closing its issue')],
  );
  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('merged less than five minutes ago: the item is left to the next wake and nothing is written', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w, TWO_MINUTES_AGO);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'wait']]);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.threads.get('thread-1')?.settled, false);
});

test('Closed without a merge: an ordinary closed issue settles the thread and the report says cancelled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'cancelled']]);
  assert.equal(w.threads.get('thread-1')?.settled, true);
  assert.deepEqual(w.gh.writes(), []);
});

test('Thread without a branch: Settle skips the item and reports it', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY, branch: null });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'skip']]);
  assert.equal(done.value[0]?.detail, 'the thread has no branch');
  assert.equal(w.threads.get('thread-1')?.settled, false);
});

test('a failed pull request lookup is unknown and settles nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  const inner = w.deps.gh;
  w.deps.gh = async (args, opts) =>
    args.join(' ').includes('/pulls?')
      ? { code: 1, stdout: '', stderr: 'gh: Server Error', timedOut: false }
      : inner(args, opts);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'unknown']]);
  assert.equal(w.threads.get('thread-1')?.settled, false);
  assert.deepEqual(w.gh.writes(), []);
});

test('Run still open: Settle writes nothing for the item on this tick', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id, { runs: [run('run-open', 'running')] })]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'skip']]);
  assert.equal(done.value[0]?.detail, 'its run is still open');
  assert.equal(w.threads.get('thread-1')?.settled, false);
  assert.deepEqual(w.gh.writes(), []);
});

test('Settle rule: a closed item with an open run and unreadable comments is left to its run', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, board.items[0]!.id, { runs: [run('run-open', 'running')], comments: null }),
  ]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'skip']]);
  assert.equal(done.value[0]?.detail, 'its run is still open');
  assert.equal(w.threads.get('thread-1')?.settled, false);
  assert.deepEqual(w.gh.writes(), []);
});

test('Settle rule: an open item with a merge and unreadable comments writes no stop', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, board.items[0]!.id, { runs: [run('run-1', 'stopped')], comments: null }),
  ]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(done.value, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.threads.get('thread-1')?.settled, false);
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.deepEqual(w.state.issueComments[`${REPO}#${ISSUE}`] ?? [], []);
});

test('Settle rule: an open taken-over item with a merge is not stopped', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const comments = [
    { id: 101, author: AGENT, body: 'Taken over by the owner.\nAttempt: 1.\nRun: run-1.', createdAt: READY },
  ];
  const records = [{ runId: 'run-1', record: recordOf({ takeover: true, claim: 'complete', outcome: 'stopped' }) }];
  const ctx = ctxFor(w, board, [
    readOf(board, board.items[0]!.id, { runs: [run('run-1', 'stopped')], comments, records }),
  ]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(done.value, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.threads.get('thread-1')?.settled, false);
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('Settle rule: a closed taken-over item with an ended run still settles its thread', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const comments = [
    { id: 101, author: AGENT, body: 'Taken over by the owner.\nAttempt: 1.\nRun: run-1.', createdAt: READY },
  ];
  const records = [{ runId: 'run-1', record: recordOf({ takeover: true, claim: 'complete', outcome: 'stopped' }) }];
  const ctx = ctxFor(w, board, [
    readOf(board, board.items[0]!.id, { runs: [run('run-1', 'stopped')], comments, records }),
  ]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'done']]);
  assert.equal(w.threads.get('thread-1')?.settled, true);
  assert.deepEqual(w.gh.writes(), []);
});

test('a closed planning item with a closed issue settles its thread and keeps the close reason', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { phase: { name: 'Planning' }, runThread: { text: 'thread-1' } },
    }),
  ]);
  w.state.item.issue.stateReason = 'COMPLETED';
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'cancelled']]);
  assert.equal(done.value[0]?.detail, 'item run closed without a pull request (COMPLETED)');
  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('a closed plan item with a NOT_PLANNED close reason is settled the same way', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { body: '<!-- plan: o/rfc/m1 -->\nPlan.', state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  w.state.item.issue.stateReason = 'NOT_PLANNED';
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.equal(done.value[0]?.detail, 'item run closed without a pull request (NOT_PLANNED)');
  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('a closed outline item closed as not planned is settled as an item run', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { phase: { name: 'Outline' }, runThread: { text: 'thread-1' } },
    }),
  ]);
  w.state.item.issue.stateReason = 'NOT_PLANNED';
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'cancelled']]);
  assert.equal(done.value[0]?.detail, 'item run closed without a pull request (NOT_PLANNED)');
  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('a failed re-read of a closed planning item is unknown and settles nothing', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { phase: { name: 'Planning' }, runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  const inner = w.deps.gh;
  w.deps.gh = async (args, opts) =>
    args.join(' ').startsWith('issue view')
      ? { code: 1, stdout: '', stderr: 'gh: Server Error', timedOut: false }
      : inner(args, opts);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'unknown']]);
  assert.equal(w.threads.get('thread-1')?.settled, false);
});

test('an open planning item with no merge settles nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { phase: { name: 'Planning' }, runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'none']]);
  assert.equal(w.threads.get('thread-1')?.settled, false);
});

test('Closed after a stop in the first turn: Run thread is empty and the launch-key thread is settled', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO }, fields: { runThread: null } })]);
  thread(w, { id: 'thread-2', title: KEY });
  const board = await boardOf(w);
  // The run ended before it recorded its thread: the record names none.
  const ctx = ctxFor(w, board, [
    readOf(board, board.items[0]!.id, { records: [{ runId: 'run-1', record: recordOf({ threadId: undefined }) }] }),
  ]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'cancelled']]);
  assert.equal(w.threads.get('thread-2')?.settled, true);
});

test('Two threads with the launch key at Settle: nothing is settled and the item is reported', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO }, fields: { runThread: null } })]);
  thread(w, { id: 'thread-a', title: KEY });
  thread(w, { id: 'thread-b', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, board.items[0]!.id, { records: [{ runId: 'run-1', record: recordOf({ threadId: undefined }) }] }),
  ]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'skip']]);
  assert.match(done.value[0]?.detail ?? '', /several threads have the launch key/);
  assert.equal(w.threads.get('thread-a')?.settled, false);
  assert.equal(w.threads.get('thread-b')?.settled, false);
  assert.deepEqual(w.gh.writes(), []);
});

test('an already settled thread is not settled again, but the stop is still written', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY, settled: true });
  merged(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'already-settled']]);
  assert.deepEqual(
    (w.state.issueComments[`${REPO}#${ISSUE}`] ?? []).map((c) => c.body),
    [stopBody('merged without closing its issue')],
  );
  assert.deepEqual(
    done.ops.filter((op) => op.op === 'agent'),
    [],
  );
});

test('no keeper folder: Settle reports thread not settled and leaves the item for the next tick', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  w.store.values.delete(KEEPER_KEY);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'skip']]);
  assert.equal(done.value[0]?.detail, 'thread not settled');
  assert.equal(w.threads.get('thread-1')?.settled, false);
});

test('a thread that cannot be read is unknown and settles nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  w.deps.t3 = fakeCaller([[/^thread show/, { code: 1, stderr: 'gh: Server Error (HTTP 503)' }]]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'unknown']]);
});

test('an item closed more than seven days ago is outside Settle and is left alone', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: EIGHT_DAYS_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(done.value, []);
  assert.equal(w.threads.get('thread-1')?.settled, false);
});

test('Minor 3: a closed taken-over item still settles its thread, with no board write', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const comments = [
    { id: 101, author: AGENT, body: 'Taken over by the owner.\nAttempt: 1.\nRun: run-1.', createdAt: READY },
  ];
  const records = [{ runId: 'run-1', record: recordOf({ takeover: true, claim: 'complete', outcome: 'stopped' }) }];
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id, { comments, records })]);

  const done = await settleOf(w, ctx);

  // The takeover protects the claim from Repair and restarts, not the closed item's thread from Settle.
  assert.equal(done.value[0]?.action, 'done');
  assert.equal(w.threads.get('thread-1')?.settled, true);
  assert.deepEqual(w.gh.writes(), []);
});

test('an unfinished restart is left to the restart: Settle settles nothing and writes nothing', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  merged(w);
  const board = await boardOf(w);
  const comments = [
    {
      id: 201,
      author: AGENT,
      body: 'Run restarted by the conductor.\nAttempt: 1\nPrevious thread: none\nReason: dead\n',
      createdAt: READY,
    },
  ];
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id, { comments })]);

  const done = await settleOf(w, ctx);

  // Row 3 is the restart's alone: with no completion comment the restart decides, not Settle.
  assert.deepEqual(done.value, []);
  assert.equal(w.threads.get('thread-1')?.settled, false);
  assert.deepEqual(w.gh.writes(), []);
});

test('a trusted merge the head filter missed is found through the thread pull request list', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  const pr = merged(w);
  thread(w, {
    id: 'thread-1',
    title: KEY,
    pullRequests: [{ number: pr.number, url: `https://github.com/${REPO}/pull/${pr.number}` }],
  });
  const inner = w.deps.gh;
  // The head filter's page holds no pull request for the branch; the thread's own list is the only way to it.
  w.deps.gh = async (args, opts) =>
    args.join(' ').includes('/pulls?state=closed&head=')
      ? { code: 0, stdout: '[]', stderr: '', timedOut: false }
      : inner(args, opts);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'done']]);
  assert.equal(w.threads.get('thread-1')?.settled, true);
  assert.ok(w.gh.calls.includes(`api repos/${REPO}/pulls/${pr.number}`), w.gh.calls.join('\n'));
});

test('a trusted merge into another repository is fetched from its base and counted by its head repository', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  // The item's branch lives in the item's repository and its pull request targets another one: only its head
  // repository is the item's, so it counts, and the thread's URL names the repository it must be fetched from.
  w.state.prs.push({
    number: 21,
    state: 'MERGED',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: true,
    body: '',
    url: 'https://github.com/other/base/pull/21',
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: TEN_MINUTES_AGO,
    closes: false,
  });
  thread(w, {
    id: 'thread-1',
    title: KEY,
    pullRequests: [{ number: 21, url: 'https://github.com/other/base/pull/21' }],
  });
  const inner = w.deps.gh;
  w.deps.gh = async (args, opts) =>
    args.join(' ').includes('/pulls?state=closed&head=')
      ? { code: 0, stdout: '[]', stderr: '', timedOut: false }
      : inner(args, opts);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await settleOf(w, ctx);

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'done']]);
  assert.equal(w.threads.get('thread-1')?.settled, true);
  // The pull request is read from the base repository its URL names, never from the item's repository.
  assert.ok(w.gh.calls.includes('api repos/other/base/pulls/21'), w.gh.calls.join('\n'));
  assert.ok(!w.gh.calls.includes(`api repos/${REPO}/pulls/21`), w.gh.calls.join('\n'));
});
