import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  anyAgent,
  boardWorld,
  driveBoard,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import {
  fakeItem,
  type FakeItem,
  type FakeItemOver,
  type FakePr,
} from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import { tick } from '../tick.mts';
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
import { reconcile, sweepRecords, working } from './reconcile.mts';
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
  ...(r.detail === undefined ? {} : { detail: r.detail }),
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
  // Every record the tick judged is also in the store, where the tick's own fresh reads find it.
  for (const read of reads)
    for (const { runId, record } of read.records) w.store.values.set(`project-conductor/run/${runId}`, record);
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
        record: recordOf({
          acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
          facts: factsOf(board),
          waiting: { kind: 'merge', pr: 9 },
        }),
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
      fields: { runThread: { text: 'thread-gone' }, phase: { name: 'Planning' } },
    }),
  ]);
  const open = runIn(w);
  w.threads.delete('thread-gone');
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf() }],
    thread: 'missing',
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
    records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'hold' } }) }],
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
    records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'hold' } }) }],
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

/** A row of the run-state table: what the item looks like, the run, and the record the tick reads. */
interface QuietState {
  name: string;
  item: FakeItemOver;
  run: { status: string; detail?: string } | null;
  record: Partial<RunRecord> | null;
  labelEvents?: { actor: string; label: string; action: 'labeled' | 'unlabeled'; createdAt: string }[];
}

/** The states whose tick is "nothing": no cancel entry, no signal and no gh write, each with its own fixture. */
const QUIET: QuietState[] = [
  {
    name: 'waiting on the owner question',
    item: { issue: { labels: [BLOCKED] } },
    run: { status: 'running' },
    record: {},
    labelEvents: [{ actor: 'o', label: BLOCKED, action: 'labeled', createdAt: READY }],
  },
  {
    name: 'held by an owner blocked',
    item: { issue: { labels: [BLOCKED] } },
    run: { status: 'running' },
    record: { waiting: { kind: 'hold' } },
  },
  {
    name: 'waiting for checks or a signal',
    item: {},
    run: { status: 'running' },
    record: { waiting: { kind: 'checks', pr: 9 } },
  },
  {
    name: 'in an agent turn',
    item: { fields: { runPhase: { name: 'implement' } } },
    run: { status: 'running' },
    record: {},
  },
  {
    name: 'queued in the board pool',
    item: {
      issue: { assignees: [] },
      fields: { status: { name: 'Ready', updatedAt: READY }, attempt: null, runPhase: null },
    },
    run: { status: 'waiting', detail: 'queue project-conductor/board/x' },
    record: { claim: 'none', acquired: [] },
  },
  {
    name: 'started and not yet claimed',
    item: {
      issue: { assignees: [] },
      fields: { status: { name: 'Ready', updatedAt: READY }, attempt: null, runPhase: null },
    },
    run: { status: 'running' },
    record: { claim: 'none', acquired: [] },
  },
  { name: 'ended skipped', item: {}, run: { status: 'skipped' }, record: { outcome: 'skipped' } },
  { name: 'ended completed', item: {}, run: { status: 'completed' }, record: { outcome: 'completed' } },
  { name: 'a claim with no run at all', item: {}, run: null, record: null },
];

for (const state of QUIET) {
  test(`run state ${state.name}: reconcile writes nothing`, async () => {
    const w = world();
    seed(w, [claimed(ISSUE, state.item)]);
    const open = state.run === null ? null : runIn(w, 'run-1', state.run);
    const board = await boardOf(w);
    const read = readOf(board, {
      runs: open === null ? [] : [info(open)],
      records: state.record === null ? [] : [{ runId: 'run-1', record: recordOf(state.record) }],
      labelEvents: state.labelEvents ?? [],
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

// ---- the owner table's boundaries (Important 1, 2, 3, 4, 12, 14) ----

/** A merged pull request of the run's branch, by the agent, from this repository. */
function ownMergePr(over: Partial<FakePr> = {}): FakePr {
  return {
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
    ...over,
  };
}

test('Important 1: row 1 settles the item after its run ended, on the same tick', async () => {
  const w = world();
  w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
  w.store.values.set(`project-conductor/project/${REPO}`, { folder: '/work/r' });
  // The keeper's settle turns the world's threads settled, as `t3_thread_organize` does.
  w.answers.agent = anyAgent(() => {
    for (const t of w.threads.values()) t.settled = true;
    return { outcome: 'done', value: { done: true } };
  });
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  w.threads.set('thread-1', fakeThread({ id: 'thread-1', title: 'title-1', branch: BRANCH }));
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('Important 2: a merged own pull request does not exempt a run waiting on an owner question', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runPhase: { name: 'care' } } })]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board) }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
});

test('Important 2: a fork pull request with the run\u2019s branch does not exempt a merge wait', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runPhase: { name: 'care' } } })]);
  w.state.prs.push(ownMergePr({ isCrossRepository: true, headRepository: 'someone/r', authorAssociation: 'NONE' }));
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'merge', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
});

test('Important 3: an old blocked removal no longer signals a run that is not waiting on its hold channel', async () => {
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

  assert.deepEqual(w.signals, []);
});

test('Important 4: a restart run of the next attempt is not cancelled by the table', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER }, attempt: { number: 1 } } })]);
  const restart = runIn(w, 'run-2', { key: `${REPO}#${ISSUE} attempt 2 restart 201 try 1` });
  restart.title = `${REPO}#${ISSUE} attempt 2`;
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(restart)],
    records: [{ runId: 'run-2', record: recordOf({ attempt: 2, isRestart: true }) }],
    comments: [
      {
        id: 201,
        author: AGENT,
        body: 'Run restarted by the conductor.\nAttempt: 2\nPrevious thread: none\n',
        createdAt: LATER,
      },
    ],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w, 'run-2'), undefined);
  assert.equal(restart.status, 'running');
});

test('Important 14: blocked on a task moved off In progress still applies row 2', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { labels: [BLOCKED] },
      fields: { status: { name: 'Backlog', updatedAt: LATER } },
    }),
  ]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'released', nonce: 'nonce-1' });
});

test('Important 14: attempts used up with an open run: reconcile leaves the cancel to the gate\u2019s stop', async () => {
  const w = world();
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 2');
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } } })]);
  const open = runIn(w, 'run-2', { key: `${REPO}#${ISSUE} attempt 2 ready ${READY}` });
  open.title = `${REPO}#${ISSUE} attempt 2`;
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-2', record: recordOf({ attempt: 2 }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  // Row 2 does not hold: the item is still In progress and assigned, so the gate's stop is what closes it.
  assert.equal(cancelEntry(w, 'run-2'), undefined);
  assert.equal(open.status, 'running');
});

test('Important 12: a newer record with no claim intent supersedes nothing', async () => {
  const w = world();
  seed(w, [claimed()]);
  const fresh = recordOf({ ready: LATER, claim: 'none', acquired: [] });
  storeRecord(w, 'run-1', recordOf({ outcome: 'stopped' }));
  storeRecord(w, 'run-2', fresh);
  const board = await boardOf(w);
  const read = readOf(board, {
    records: [
      { runId: 'run-1', record: recordOf({ outcome: 'stopped' }) },
      { runId: 'run-2', record: fresh },
    ],
  });

  await driven(w, sweepRecords(ctxFor(w, board, [read])));

  assert.notEqual(w.store.values.get(`${RECORD_KEY}run-1`), undefined);
  assert.notEqual(w.store.values.get(`${RECORD_KEY}run-2`), undefined);
});

test('Important 2: a merge marker for another pull request exempts nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runPhase: { name: 'care' } } })]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'merge', pr: 10 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
});

test('Important 2: a stale merge marker on a paused run exempts nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runPhase: { name: 'care' } } })]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w, 'run-1', {
    status: 'paused',
    detail: 'claim-branch: the branch could not be created',
    end: null,
    pauses: 0,
    updatedAt: READY,
  });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'merge', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
});

test('Important 3: a run that left its hold before the check is not signalled', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w);
  const board = await boardOf(w);
  // The tick's read still says hold, but the store's record (the fresh read) no longer does.
  const held = recordOf({ waiting: { kind: 'hold' } });
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: held }],
    labelEvents: [{ actor: 'o', label: BLOCKED, action: 'unlabeled', createdAt: LATER }],
  });
  const ctx = ctxFor(w, board, [read]);
  w.store.values.set('project-conductor/run/run-1', recordOf());

  await driven(w, reconcile(ctx));

  assert.deepEqual(w.signals, []);
});

test('Important 1: another issue\u2019s open run of the same attempt does not suppress the settlement', async () => {
  const w = world();
  w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
  w.store.values.set(`project-conductor/project/${REPO}`, { folder: '/work/r' });
  w.answers.agent = anyAgent(() => {
    for (const t of w.threads.values()) t.settled = true;
    return { outcome: 'done', value: { done: true } };
  });
  seed(w, [
    claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runThread: { text: 'thread-1' } } }),
  ]);
  w.threads.set('thread-1', fakeThread({ id: 'thread-1', title: 'title-1', branch: BRANCH }));
  const open = runIn(w);
  // Another issue's run of the same attempt: the classifier's open-run test counts attempt, not issue.
  w.runs.set('run-other', {
    id: 'run-other',
    workflow: TASK_WORKFLOW,
    key: `${REPO}#2 attempt 1 ready ${READY}`,
    title: `${REPO}#2 attempt 1`,
    status: 'running',
    tags: [BOARD],
    startedAt: READY,
    end: null,
  });
  const board = await boardOf(w);
  const read = readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('Important 14: attempts used up reaches the gate\u2019s stop, with its label and comment', async () => {
  const w = world();
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 2');
  w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
  w.store.values.set(`project-conductor/project/${REPO}`, { folder: '/work/r' });
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } } })]);
  const title = `${REPO}#${ISSUE} attempt 2`;
  const open = runIn(w, 'run-2', {
    key: `${title} ready ${READY}`,
    title,
    status: 'paused',
    detail: 'turn-2: server unavailable',
    pauses: 3,
    resumesAt: null,
    updatedAt: '2026-12-13T05:30:00Z',
  });
  w.store.values.set(`${RECORD_KEY}run-2`, recordOf({ attempt: 2, launchKey: title }));

  const result = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'tick-1', w.deps)]);

  assert.equal(result.scripts[0]?.end?.outcome, 'completed');
  assert.equal(open.status, 'cancelled');
  assert.deepEqual(open.end, { outcome: 'cancelled', reason: 'project-conductor stopped nonce-1' });
  assert.deepEqual(w.state.item.fields.status, { name: 'In progress', updatedAt: READY });
  assert.deepEqual(w.state.item.fields.attempt, { number: 2 });
  // The stop's own mark: the label and the comment naming the step and the reason.
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.deepEqual(
    comments.map((c) => c.body),
    ['Run stopped by the conductor.\nStep: Restart.\nReason: attempts used up: 2 of 2.\n'],
  );
});

for (const state of ['resumed', 'retry scheduled'] as const) {
  test(`the exhaustion stop refuses cancellation after the cancel entry when ${state === 'resumed' ? 'the run resumes' : 'a retry is scheduled'}`, async () => {
    const w = world();
    w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 2');
    w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
    w.store.values.set(`project-conductor/project/${REPO}`, { folder: '/work/r' });
    seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } } })]);
    const title = `${REPO}#${ISSUE} attempt 2`;
    const run = runIn(w, 'run-2', {
      key: `${title} ready ${READY}`,
      title,
      status: 'paused',
      detail: 'turn-2: server unavailable',
      pauses: 3,
      resumesAt: null,
      updatedAt: '2026-12-13T05:30:00Z',
    });
    w.store.values.set(`${RECORD_KEY}run-2`, recordOf({ attempt: 2, launchKey: title }));
    const put = w.store.put;
    let changed = false;
    w.store.put = async (key, value) => {
      const result = await put(key, value);
      if (key === 'project-conductor/cancel/run-2') {
        changed = true;
        if (state === 'resumed') run.status = 'running';
        else run.resumesAt = '2026-12-13T07:05:00Z';
      }
      return result;
    };

    const result = await driveBoard(w, [() => tick({ trigger: 'timer' }, 'tick-1', w.deps)]);

    assert.equal(result.scripts[0]?.end?.outcome, 'completed');
    assert.equal(changed, true);
    assert.equal(run.status, state === 'resumed' ? 'running' : 'paused');
    assert.equal(run.end, null);
    assert.equal(cancelEntry(w, 'run-2'), undefined);
    assert.deepEqual(w.gh.writes(), []);
  });
}

test('Important 2: a merge marker for a pull request that merged does not exempt an owner-question wait', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runPhase: { name: 'care' } } })]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w);
  const board = await boardOf(w);
  const comments = [
    { id: 301, author: AGENT, body: 'Question from the task thread.\nWhich name?\n', createdAt: LATER },
  ];
  w.state.issueComments[`${REPO}#${ISSUE}`] = comments;
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'merge', pr: 9 } }) }],
    comments,
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
});

test('New Important: a run reported waiting in its pull-request wait is still exempted', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runPhase: { name: 'care' } } })]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w, 'run-1', { status: 'waiting' });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'merge', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'waiting');
});

test('New Important: a queued run with a merge marker is not exempted', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: LATER }, fields: { runPhase: { name: 'care' } } })]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w, 'run-1', { status: 'waiting', detail: `queue project-conductor/board/${BOARD}` });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'merge', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
});

test('Important 3: a paused run with a stale hold marker is not signalled', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w, 'run-1', {
    status: 'paused',
    detail: 'claim-branch: the branch could not be created',
    end: null,
    pauses: 0,
    updatedAt: READY,
  });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'hold' } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, []);
});

for (const question of ['answered', 'earlier attempt']) {
  test(`New Important 1: a question ${question} does not invalidate a genuine PR wait`, async () => {
    const w = world();
    const attempt = question === 'answered' ? 1 : 2;
    const title = `${REPO}#${ISSUE} attempt ${attempt}`;
    seed(w, [
      claimed(ISSUE, {
        issue: { state: 'CLOSED', closedAt: LATER },
        fields: { runPhase: { name: 'care' }, attempt: { number: attempt } },
      }),
    ]);
    w.state.prs.push(ownMergePr());
    const open = runIn(w, 'run-1', { status: 'waiting', title, key: `${title} ready ${READY}` });
    const board = await boardOf(w);
    const comments = [
      {
        id: 301,
        author: AGENT,
        body: 'Question from the task thread.\nResume in phase: plan.\n\nWhich name?\n',
        createdAt: question === 'answered' ? '2026-12-13T05:00:00Z' : '2026-12-13T03:00:00Z',
      },
    ];
    if (question === 'answered') {
      comments.unshift({
        id: 302,
        author: AGENT,
        body: 'Answer from the task thread.\n> Call it greet.\n',
        createdAt: '2026-12-13T06:00:00Z',
      });
    }
    w.state.issueComments[`${REPO}#${ISSUE}`] = comments;
    const read = readOf(board, {
      runs: [info(open)],
      records: [
        {
          runId: 'run-1',
          record: recordOf({
            attempt,
            launchKey: title,
            facts: { ...factsOf(board), attempt, launchKey: title },
            waiting: { kind: 'merge', pr: 9 },
          }),
        },
      ],
      comments,
    });

    await driven(w, reconcile(ctxFor(w, board, [read])));

    assert.equal(cancelEntry(w), undefined);
    assert.equal(open.status, 'waiting');
  });
}

for (const queued of [false, true]) {
  test(`New Important 2: a waiting ${queued ? 'pool claimant is not' : 'hold is'} signalled`, async () => {
    const w = world();
    seed(w, [claimed()]);
    const open = runIn(w, 'run-1', { status: 'waiting', ...(queued ? { detail: `queue ${BOARD}` } : {}) });
    const board = await boardOf(w);
    const read = readOf(board, {
      runs: [info(open)],
      records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'hold' } }) }],
    });

    await driven(w, reconcile(ctxFor(w, board, [read])));

    assert.deepEqual(w.signals, queued ? [] : [{ workflow: TASK_WORKFLOW, channel: 'run-1/hold', value: null }]);
  });
}

// ---- care signal and the owner table's care row ----

test('Run in a turn: a record with no care wait gets no signal', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' }, runThread: { text: 'thread-1' } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf() }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, []);
  assert.equal(cancelEntry(w), undefined);
});

test('Merge wait and a trusted merge: a care wait is signalled and not cancelled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runPhase: { name: 'care' }, runThread: { text: 'thread-1' } },
    }),
  ]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w, 'run-1', { status: 'waiting' });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'care', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/care', value: null }]);
  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'waiting');
});

test('Issue closed in care without a merge: the run is cancelled with settled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runPhase: { name: 'care' } },
    }),
  ]);
  const open = runIn(w, 'run-1', { status: 'waiting' });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'care', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
  assert.deepEqual(w.signals, []);
});

test('Paused run gets no care signal', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' } } })]);
  const open = runIn(w, 'run-1', {
    status: 'paused',
    detail: 'care-1: the pull request read failed',
    pauses: 0,
    updatedAt: READY,
  });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'care', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, []);
  assert.equal(cancelEntry(w), undefined);
});

test('a queued run in care gets no signal', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' } } })]);
  const open = runIn(w, 'run-1', { status: 'waiting', detail: `queue project-conductor/board/${BOARD}` });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'care', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, []);
  assert.equal(cancelEntry(w), undefined);
});

test('an open issue in care with blocked is still signalled', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { labels: [BLOCKED] }, fields: { runPhase: { name: 'care' } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'care', pr: 9 } }) }],
    labelEvents: [{ actor: 'o', label: BLOCKED, action: 'labeled', createdAt: READY }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/care', value: null }]);
  assert.equal(cancelEntry(w), undefined);
});

test('Merged while the run is paused in care: cancelled with settled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runPhase: { name: 'care' } },
    }),
  ]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w, 'run-1', {
    status: 'paused',
    detail: 'care-1: the pull request read failed',
    pauses: 0,
    updatedAt: READY,
  });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: 'care', pr: 9 } }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
  assert.deepEqual(w.signals, []);
});

test('a merge while the run asks about auto-merge: no mark is cancelled with settled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runPhase: { name: 'care' } },
    }),
  ]);
  w.state.prs.push(ownMergePr());
  const open = runIn(w, 'run-1', { status: 'waiting' });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board) }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
  assert.deepEqual(w.signals, []);
});

for (const mark of ['care', 'checks'] as const) {
  test(`Merge while a restarted run proves itself again: ${mark} wait is neither cancelled nor signalled`, async () => {
    const w = world();
    seed(w, [
      claimed(ISSUE, {
        issue: { state: 'CLOSED', closedAt: LATER },
        fields: { runPhase: { name: 'care' }, attempt: { number: 2 } },
      }),
    ]);
    w.state.prs.push(ownMergePr());
    const title = `${REPO}#${ISSUE} attempt 2`;
    const open = runIn(w, 'run-2', {
      title,
      key: `${title} restart 201 try 1`,
      status: 'waiting',
      detail: `queue project-conductor/board/${BOARD}`,
    });
    const board = await boardOf(w);
    const read = readOf(board, {
      runs: [info(open)],
      records: [
        {
          runId: 'run-2',
          record: recordOf({
            attempt: 2,
            launchKey: title,
            isRestart: true,
            facts: { ...factsOf(board), attempt: 2, launchKey: title },
            waiting: { kind: mark, pr: 9 },
          }),
        },
      ],
    });

    await driven(w, reconcile(ctxFor(w, board, [read])));

    assert.equal(cancelEntry(w, 'run-2'), undefined);
    assert.deepEqual(w.signals, []);
    assert.equal(open.status, 'waiting');
  });

  test(`the same for an ordinary queued run: ${mark} wait is cancelled with settled`, async () => {
    const w = world();
    seed(w, [
      claimed(ISSUE, {
        issue: { state: 'CLOSED', closedAt: LATER },
        fields: { runPhase: { name: 'care' } },
      }),
    ]);
    w.state.prs.push(ownMergePr());
    const open = runIn(w, 'run-1', { status: 'waiting', detail: `queue project-conductor/board/${BOARD}` });
    const board = await boardOf(w);
    const read = readOf(board, {
      runs: [info(open)],
      records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board), waiting: { kind: mark, pr: 9 } }) }],
    });

    await driven(w, reconcile(ctxFor(w, board, [read])));

    assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
    assert.equal(open.status, 'cancelled');
    assert.deepEqual(w.signals, []);
  });
}

// ---- whether an item run is working while its issue is closed ----

test('an ordinary task with facts is settled when closed in an agent turn even if moved to Phase Planning', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { phase: { name: 'Planning' }, runPhase: { name: 'plan' } },
    }),
  ]);
  const open = runIn(w, 'run-1', { status: 'waiting', detail: 'agent turn-1' });
  const board = await boardOf(w);
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts: factsOf(board) }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.deepEqual(cancelEntry(w), { purpose: 'settled', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
});

test('an item run whose facts name its kind is working when closed in an agent turn', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { phase: { name: 'Planning' }, runPhase: { name: 'plan' } },
    }),
  ]);
  const open = runIn(w, 'run-1', { status: 'waiting', detail: 'agent turn-1' });
  const board = await boardOf(w);
  const facts = { ...factsOf(board), item: 'planning' as const };
  const read = readOf(board, {
    runs: [info(open)],
    records: [{ runId: 'run-1', record: recordOf({ facts }) }],
  });

  await driven(w, reconcile(ctxFor(w, board, [read])));

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'waiting');
});

test('working: running, an agent turn or a restarted proof again are working; other waits are not', () => {
  const run = (status: string, detail?: string): RunInfo => ({
    id: 'run-1',
    key: KEY,
    title: KEY,
    status,
    tags: [BOARD],
    startedAt: READY,
    ...(detail === undefined ? {} : { detail }),
  });
  const record = recordOf();
  assert.equal(working(run('running'), null), true);
  assert.equal(working(run('waiting', 'agent turn-1'), record), true);
  assert.equal(working(run('waiting', 'queue board'), { ...record, isRestart: true, claim: 'complete' }), true);
  assert.equal(working(run('waiting', 'queue board'), { ...record, isRestart: false, claim: 'complete' }), false);
  assert.equal(working(run('waiting', 'queue board'), { ...record, isRestart: true, claim: 'none' }), false);
  assert.equal(working(run('waiting', 'ask-1'), record), false);
  assert.equal(working(run('waiting', 'hold-1-1'), record), false);
  assert.equal(working(run('paused', 'agent turn-1'), record), false);
});
