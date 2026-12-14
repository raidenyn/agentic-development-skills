import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  boardWorld,
  driveBoard,
  type BoardWorld,
  type FakeRun,
} from '../../../tests/support/conductor/fake-driver.mts';
import {
  fakeItem,
  type FakeItem,
  type FakeItemOver,
  type FakePr,
} from '../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  ClaimFacts,
  FieldIds,
  ItemRead,
  Op,
  RunEnd,
  RunInfo,
  RunRecord,
  TickCtx,
} from './conductor.types.mts';
import { reconcile, sweepRecords } from './reconcile.mts';
import { parseSettings } from './settings.mts';
import { TASK_WORKFLOW } from './server.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const LATER = '2026-12-13T09:00:00Z';
const AGENT = 'agent-bot';
const KEY = `${REPO}#${ISSUE} attempt 1`;
const BRANCH = 'feat/1-greet';
const BLOCKED = 'blocked';
const RECORD_KEY = 'project-conductor/run/';

/** A board this server conducts. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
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

/** Puts `items` on the world's only board, the first item being the one the fake reports for its issue. */
function seed(w: BoardWorld, items: FakeItem[]): void {
  w.state.boards[0]!.items = items;
  w.state.item = items[0]!;
}

/** A run of the item, running unless `over` says otherwise. */
function runIn(w: BoardWorld, id = 'run-1', over: Partial<FakeRun> = {}): FakeRun {
  const stored: FakeRun = {
    id,
    workflow: TASK_WORKFLOW,
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status: 'running',
    tags: [BOARD],
    startedAt: READY,
    end: null,
    ...over,
  };
  w.runs.set(id, stored);
  return stored;
}

const info = (r: FakeRun): RunInfo => ({
  id: r.id,
  key: r.key,
  title: r.title,
  status: r.status,
  tags: [...r.tags],
  startedAt: r.startedAt,
});

/** The item's claim facts, whose before-state is the claim's own: enough for a rule that reads the run's branch. */
function factsOf(board: BoardRead): ClaimFacts {
  const item = board.items[0]! as BoardItem;
  return {
    itemId: item.id,
    issueId: item.content.id,
    projectId: board.ref.id,
    repo: REPO,
    owner: 'raidenyn-shadow',
    issue: ISSUE,
    attempt: 1,
    agent: AGENT,
    defaultBranch: 'main',
    branch: BRANCH,
    launchKey: KEY,
    project: '/work/r',
    fields: board.fields as FieldIds,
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
  };
}

/** A run record of the item's current claim, an established attempt-1 claim by default. */
function recordOf(over: Partial<RunRecord> = {}): RunRecord {
  return {
    board: BOARD,
    repo: REPO,
    issue: ISSUE,
    attempt: 1,
    ready: READY,
    launchKey: KEY,
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    isRestart: false,
    claim: 'complete',
    ...over,
  };
}

const boardOf = (w: BoardWorld): Promise<BoardRead> => readBoardItems(w.deps, BOARD);

/** One item read of the board's first item, with the run and record the tick read. */
function readOf(board: BoardRead, over: Partial<ItemRead> = {}): ItemRead {
  return {
    item: board.items[0]! as BoardItem,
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

/** The tick's `ctx` over the one board read and its reads, with `gate` and `stuck` as the later phases give them. */
function ctxFor(
  w: BoardWorld,
  board: BoardRead,
  reads: ItemRead[],
  gate: TickCtx['gate'] = function* (): Generator<Op, void, unknown> {},
  stuck: TickCtx['stuck'] = () => 'unknown',
): TickCtx {
  return {
    deps: w.deps,
    runId: 'run-1',
    input: { trigger: 'timer' },
    board: { ...board, items: reads.map((r) => r.item) },
    settings: parseSettings(w.state.readme).settings,
    boardGaps: [],
    gapped: [],
    repoGaps: [],
    items: reads,
    gate,
    stuck,
  };
}

/** Drives one phase of the world as a script and answers what it returned. */
async function driven<T>(w: BoardWorld, gen: Generator<Op, T, unknown>): Promise<T> {
  const board = await driveBoard(w, [() => gen as unknown as Generator<Op, RunEnd, unknown>]);
  return board.scripts[0]?.end as unknown as T;
}

/** The cancel entry a tick wrote for a run, or undefined. */
const cancelEntry = (w: BoardWorld, runId = 'run-1'): unknown =>
  w.store.values.get(`project-conductor/cancel/${runId}`);

test('Owner moves the task to Backlog: the tick records released and cancels the run', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'released', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
  assert.equal((open.end as { reason?: string }).reason, 'project-conductor released nonce-1');
  assert.deepEqual(w.gh.writes(), []);
});

test('a closed item whose run is open is cancelled with settled', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
});

test('Merge wait and a trusted merge: the run is not cancelled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runPhase: { name: 'care' }, runThread: { text: 'thread-1' } },
    }),
  ]);
  const merged: FakePr = {
    number: 9,
    state: 'MERGED',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: 'Closes #1',
    url: `https://github.com/${REPO}/pull/9`,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: LATER,
    closes: true,
  };
  w.state.prs.push(merged);
  const open = runIn(w);
  const board = await boardOf(w);
  const item = board.items[0]! as BoardItem;
  const read = readOf(board, {
    runs: [info(open)],
    records: [
      {
        runId: 'run-1',
        record: recordOf({ acquired: ['assign', 'status', 'attempt', 'phase', 'branch'], facts: factsOf(board) }),
      },
    ],
  });
  // The item's closing pull request is the run's own: it carries the run's branch.
  assert.equal(item.content.closedByPullRequestsReferences.nodes[0]?.headRefName, BRANCH);

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'running');
});

test('a takeover record protects an open run from the table', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ takeover: true }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'running');
});

test('Second tick before the claim: a run with no claim write is not cancelled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { assignees: [] },
      fields: { status: { name: 'Ready', updatedAt: READY }, attempt: null, runPhase: null },
    }),
  ]);
  const open = runIn(w, 'run-1', { status: 'waiting', detail: `queue project-conductor/board/${BOARD}` });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ claim: 'none', acquired: [] }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'waiting');
});

test('a claimed plan item with a dead thread keeps its slot: nothing is cancelled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { assignees: [] },
      fields: {
        status: { name: 'Ready', updatedAt: READY },
        attempt: null,
        runPhase: null,
        phase: { name: 'Planning' },
      },
    }),
  ]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ claim: 'none', acquired: [] }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'running');
});

test('Label removed: a run that was holding is signalled on its hold channel', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf() }],
    labelEvents: [{ actor: 'o', label: BLOCKED, action: 'unlabeled', createdAt: LATER }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/hold', value: null }]);
  assert.equal(cancelEntry(w), undefined);
});

test('a blocked item holds: no signal, no cancel', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { labels: [BLOCKED] } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf() }],
    labelEvents: [{ actor: 'o', label: BLOCKED, action: 'unlabeled', createdAt: LATER }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, []);
  assert.equal(cancelEntry(w), undefined);
});

test('a run in an agent turn with no label history is left alone', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, []);
  assert.equal(cancelEntry(w), undefined);
  assert.deepEqual(w.gh.writes(), []);
});

test('Old attempt beside its replacement: only the run of the current attempt is judged', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 }, status: { name: 'Backlog', updatedAt: LATER } } })]);
  const first = runIn(w, 'run-1', { status: 'stopped', end: { outcome: 'stopped', reason: 'x' } });
  const second = runIn(w, 'run-2', { key: `${REPO}#${ISSUE} attempt 2 ready ${READY}` });
  second.title = `${REPO}#${ISSUE} attempt 2`;
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(first), info(second)],
    records: [
      { runId: 'run-1', record: recordOf({ outcome: 'stopped' }) },
      { runId: 'run-2', record: recordOf({ attempt: 2 }) },
    ],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w, 'run-1'), undefined);
  assert.deepEqual(cancelEntry(w, 'run-2'), { purpose: 'released', nonce: 'nonce-1' });
  assert.equal(second.status, 'cancelled');
});

test('Cancel call fails: the entry is deleted so a later cancel is read as the owner\u2019s', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER } } })]);
  const open = runIn(w);
  w.failures.add('cancel');
  const board = await boardOf(w);
  const read = readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'running');
});

// ---- one test per run state of the proposal's state table ----

/** The states whose tick is "nothing": no cancel entry, no signal and no gh write. */
const QUIET: [string, FakeItemOver, Partial<RunRecord>, Partial<FakeRun>][] = [
  ['waiting on the owner question', { issue: { labels: [BLOCKED] } }, {}, { status: 'running' }],
  ['held by an owner blocked', { issue: { labels: [BLOCKED] } }, {}, { status: 'running' }],
  ['waiting for checks or a signal', {}, {}, { status: 'running' }],
  ['in an agent turn', {}, {}, { status: 'running' }],
  ['queued in the board pool', {}, { claim: 'none', acquired: [] }, { status: 'waiting', detail: 'queue pool' }],
  ['started and not yet claimed', {}, { claim: 'none', acquired: [] }, { status: 'running' }],
  ['ended skipped', {}, { outcome: 'skipped' }, { status: 'skipped' }],
  ['ended completed', {}, { outcome: 'completed' }, { status: 'completed' }],
  ['a claim with no run at all', {}, { claim: 'none', acquired: [] }, { status: 'running' }],
];

for (const [state, itemOver, recordOver, runOver] of QUIET) {
  test(`run state ${state}: reconcile writes nothing`, async () => {
    const w = world();
    seed(w, [claimed(ISSUE, itemOver)]);
    const open = runIn(w, 'run-1', runOver);
    const board = await boardOf(w);
    const read = readOf(board, {
      runs: [info(open)],
      records: [{ runId: 'run-1', record: recordOf(recordOver) }],
    });

    await driven(w, reconcile(ctxFor(w, board, [read])));

    assert.equal(cancelEntry(w), undefined);
    assert.deepEqual(w.signals, []);
    assert.deepEqual(w.gh.writes(), []);
  });
}

// ---- sweepRecords ----

/** Puts a run record and its notice entry in the world's store. */
function storeRecord(w: BoardWorld, runId: string, record: RunRecord): void {
  w.store.values.set(`${RECORD_KEY}${runId}`, record);
  w.store.values.set(`project-conductor/notice/${runId}`, [`${runId}/stopped`]);
}

test('a cancel entry whose run has ended is deleted', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w, 'run-1', { status: 'cancelled', end: { outcome: 'cancelled', reason: 'x' } });
  w.store.values.set('project-conductor/cancel/run-1', { purpose: 'released', nonce: 'a' });
  const board = await boardOf(w);

  await driven(w, sweepRecords(ctxFor(w, board, [readOf(board, { runs: [info(open)] })])));

  assert.equal(w.store.values.get('project-conductor/cancel/run-1'), undefined);
});

test('a record and its notice entry are deleted when a newer run superseded them', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w, 'run-2');
  storeRecord(w, 'run-1', recordOf({ outcome: 'stopped' }));
  storeRecord(w, 'run-2', recordOf({ ready: LATER, claim: 'complete' }));
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [
      { runId: 'run-1', record: recordOf({ outcome: 'stopped' }) },
      { runId: 'run-2', record: recordOf({ ready: LATER, claim: 'complete' }) },
    ],
  });

  await driven(w, sweepRecords(ctxFor(w, board, [read])));

  assert.equal(w.store.values.get(`${RECORD_KEY}run-1`), undefined);
  assert.equal(w.store.values.get('project-conductor/notice/run-1'), undefined);
  assert.notEqual(w.store.values.get(`${RECORD_KEY}run-2`), undefined);
});

test('a record and its notice entry are deleted when the issue is closed and settled', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER } })]);
  storeRecord(w, 'run-1', recordOf({ outcome: 'completed' }));
  const board = await boardOf(w);
  const read = readOf(board, {
    records: [{ runId: 'run-1', record: recordOf({ outcome: 'completed' }) }],
    thread: { id: 'thread-1', settled: true, archived: false } as never,
  });

  await driven(w, sweepRecords(ctxFor(w, board, [read])));

  assert.equal(w.store.values.get(`${RECORD_KEY}run-1`), undefined);
  assert.equal(w.store.values.get('project-conductor/notice/run-1'), undefined);
});

test('a record of an unassigned item with a new Ready stamp is deleted', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { assignees: [] },
      fields: { status: { name: 'Ready', updatedAt: LATER }, attempt: null, runPhase: null, runThread: null },
    }),
  ]);
  const record = recordOf({ outcome: 'cancelled', cancelPurpose: 'released' });
  storeRecord(w, 'run-1', record);
  const board = await boardOf(w);

  await driven(w, sweepRecords(ctxFor(w, board, [readOf(board, { records: [{ runId: 'run-1', record }] })])));

  assert.equal(w.store.values.get(`${RECORD_KEY}run-1`), undefined);
});

test('a record is kept during a leftover release and for the owner cancel of an assigned item', async () => {
  const w = world();
  seed(w, [claimed()]);
  const unfinished = recordOf({
    outcome: 'stopped',
    release: {
      baseline: { snapshot: recordOf().facts?.before ?? ({} as never), acquired: [] },
      writes: [],
      entries: [],
      stamp: null,
    },
  });
  storeRecord(w, 'run-1', unfinished);
  storeRecord(w, 'run-2', recordOf({ outcome: 'cancelled', ownerCancel: true }));
  const board = await boardOf(w);

  await driven(
    w,
    sweepRecords(
      ctxFor(w, board, [
        readOf(board, {
          records: [
            { runId: 'run-1', record: unfinished },
            { runId: 'run-2', record: recordOf({ outcome: 'cancelled', ownerCancel: true }) },
          ],
        }),
      ]),
    ),
  );

  assert.notEqual(w.store.values.get(`${RECORD_KEY}run-1`), undefined);
  assert.notEqual(w.store.values.get(`${RECORD_KEY}run-2`), undefined);
  assert.notEqual(w.store.values.get('project-conductor/notice/run-1'), undefined);
});
