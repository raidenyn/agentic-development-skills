import assert from 'node:assert/strict';
import { test } from 'node:test';
import { README, boardWorld, driveScript, type BoardWorld } from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakeItem, type FakeItemOver } from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  ClaimFacts,
  ClaimSnapshot,
  FieldIds,
  ItemRead,
  ReleaseProgress,
  RunRecord,
  TickCtx,
} from './conductor.types.mts';
import { leftoverRelease } from './leftover.mts';
import { expectedSnapshot } from './snapshot.mts';
import { parseSettings } from './settings.mts';
import { launchKey } from './run-key.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const LATER = '2026-12-13T09:00:00Z';
const AGENT = 'agent-bot';
const KEY = launchKey(REPO, ISSUE, 1);
const BRANCH = 'feat/1-greet';
const PROJECT_KEY = `project-conductor/project/${REPO}`;
const KEEPER_KEY = 'project-conductor/keeper';
const RECORD_KEY = 'project-conductor/run/run-1';

/** A board this server conducts, with the keeper folder and the project entry recorded. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  w.store.values.set(PROJECT_KEY, { folder: '/work/r' });
  // The stamp the board writes is newer than the tick's clock, as GitHub's is: the renewed Ready is the release's own.
  w.state.now = '2026-12-13T07:00:02Z';
  return w;
}

/** One claimed issue, by default assigned, In progress, attempt 1 and Run phase plan. */
function claimed(n = ISSUE, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: { author: 'o', body: `<!-- task: o/rfc/${n} -->`, assignees: [AGENT], ...over.issue },
    fields: {
      status: { name: 'In progress', updatedAt: READY },
      attempt: { number: 1 },
      runPhase: { name: 'plan' },
      runThread: null,
      ...over.fields,
    },
  });
}

/** Puts `items` on the world's only board, the first one being the item the fake reports for its issue. */
function seed(w: BoardWorld, items: FakeItem[]): void {
  w.state.boards[0]!.items = items;
  w.state.item = items[0]!;
}

const fieldsOf = (board: BoardRead): FieldIds => board.fields as FieldIds;

/** The claim as the run found it: Ready, unassigned, no attempt, no phase, no thread, no branch. */
function before(): ClaimSnapshot {
  return {
    assignees: [],
    status: 'Ready',
    statusStamp: READY,
    attempt: null,
    runPhase: null,
    runThread: null,
    branches: [],
  };
}

/** The claim facts of the board's item, whose before-state is the claim's own. */
function factsOf(board: BoardRead, over: Partial<ClaimFacts> = {}): ClaimFacts {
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
    fields: fieldsOf(board),
    revision: { bodySha256: 'sha', lastEditId: null },
    before: before(),
    ...over,
  };
}

/** A run record of the item, with the facts and the claim fields it acquired. */
function recordOf(facts: ClaimFacts, over: Partial<RunRecord> = {}): RunRecord {
  return {
    board: BOARD,
    repo: REPO,
    issue: ISSUE,
    attempt: 1,
    ready: READY,
    launchKey: KEY,
    facts,
    acquired: [],
    isRestart: false,
    claim: 'partial',
    outcome: 'cancelled',
    cancelPurpose: 'released',
    ...over,
  };
}

/** The tick's `ctx` over one board read and one read per item, with no gate and no Stuck judgement. */
function ctxFor(w: BoardWorld, board: BoardRead, reads: ItemRead[]): TickCtx {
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
    gate: () => (function* () {})(),
    stuck: () => 'unknown',
  };
}

/** One item read of the board's item `id`, with its one run record. */
function readOf(board: BoardRead, record: RunRecord): ItemRead {
  return {
    item: board.items[0]! as BoardItem,
    comments: [],
    labelEvents: [],
    runs: [],
    records: [{ runId: 'run-1', record }],
    thread: null,
    agent: AGENT,
    restartDecisions: [],
  };
}

/** Drives the leftover release of the world's item and answers its outcome. */
async function releaseOf(w: BoardWorld, record: RunRecord): Promise<string> {
  w.store.values.set(RECORD_KEY, record);
  const board = await readBoardItems(w.deps, BOARD);
  const ctx = ctxFor(w, board, [readOf(board, record)]);
  const done = await driveScript(w, leftoverRelease(ctx, 'run-1', record));
  return done.value;
}

/** The record the leftover release left behind. */
const storedRecord = (w: BoardWorld): RunRecord => w.store.values.get(RECORD_KEY) as RunRecord;

/** The shapes of the gh writes, in order, so a test names what it checks and not the whole command line. */
function shapes(lines: string[], board: BoardRead): string[] {
  const f = fieldsOf(board);
  return lines.map((line) => {
    if (line.includes('--remove-assignee')) return 'unassign';
    if (line.endsWith(`--field-id ${f.status} --clear`)) return 'clear status';
    if (line.endsWith(`--field-id ${f.status} --single-select-option-id 0b1d4ace`)) return 'set Ready';
    if (line.endsWith(`--field-id ${f.attempt} --clear`)) return 'clear attempt';
    if (line.endsWith(`--field-id ${f.runPhase} --clear`)) return 'clear run phase';
    if (line.startsWith('api -X DELETE')) return 'delete branch';
    return line;
  });
}

/** The board as the test reads it, for the shapes of its writes. */
const shapesOf = async (w: BoardWorld): Promise<string[]> => shapes(w.gh.writes(), await readBoardItems(w.deps, BOARD));

test('Unassigned before the thread existed: the empty claim is released and Status is Ready again', async () => {
  const w = world();
  // The owner unassigned the agent after the four claim writes: Attempt and Run phase stand, the branch is empty.
  seed(w, [claimed(ISSUE, { issue: { assignees: [] } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const facts = factsOf(board);
  const record = recordOf(facts, { acquired: ['assign', 'status', 'attempt', 'phase'], claim: 'partial' });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'released');
  const item = w.state.item;
  assert.equal(item.fields.status?.name, 'Ready');
  assert.notEqual(item.fields.status?.updatedAt, READY);
  assert.equal(item.fields.attempt, null);
  assert.equal(item.fields.runPhase, null);
  assert.deepEqual(item.issue.assignees, []);
  assert.deepEqual(await shapesOf(w), ['clear run phase', 'clear attempt', 'clear status', 'set Ready']);
  assert.equal(storedRecord(w).release?.done, 'released');
});

test('Unassigned and moved to Backlog: nothing is written and the claim is kept', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { status: { name: 'Backlog', updatedAt: READY } } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const record = recordOf(factsOf(board), { acquired: ['assign', 'status', 'attempt', 'phase'] });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'kept');
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(w.state.item.fields.status, { name: 'Backlog', updatedAt: READY });
  assert.equal(storedRecord(w).release?.done, 'kept');
});

test('Stopped between two claim writes: the assignment is removed and Status is cleared then set Ready', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Ready', updatedAt: READY }, attempt: null, runPhase: null } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const record = recordOf(factsOf(board), { acquired: ['assign'], claim: 'partial' });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'released');
  assert.deepEqual(w.state.item.issue.assignees, []);
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.notEqual(w.state.item.fields.status?.updatedAt, READY);
  assert.deepEqual(await shapesOf(w), ['clear status', 'set Ready', 'unassign']);
});

test('Server stops between clearing and setting Status: the next tick finds Status empty and sets Ready', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { status: null, attempt: null, runPhase: null } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const facts = factsOf(board);
  const acquired = ['status', 'attempt', 'phase'] as const;
  const progress: ReleaseProgress = {
    baseline: {
      snapshot: expectedSnapshot(
        facts,
        acquired.map((t) => ({ t })),
      ),
      acquired: [...acquired],
    },
    writes: ['r2', 'r3', 'r4a', 'r4b'],
    entries: [{ write: 'r4a', state: 'done', at: '2026-12-13T06:00:00.000Z' }],
    stamp: null,
  };

  const outcome = await releaseOf(w, recordOf(facts, { acquired: [...acquired], release: progress }));

  assert.equal(outcome, 'released');
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.deepEqual(await shapesOf(w), ['set Ready']);
});

test('Server stops after Attempt was cleared: the next tick resumes from the record and renews Status', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { attempt: null, runPhase: null } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const facts = factsOf(board);
  const progress: ReleaseProgress = {
    baseline: {
      snapshot: expectedSnapshot(facts, [{ t: 'status' }, { t: 'attempt' }, { t: 'phase' }]),
      acquired: ['status', 'attempt', 'phase'],
    },
    writes: ['r2', 'r3', 'r4a', 'r4b'],
    entries: [
      { write: 'r2', state: 'done', at: '2026-12-13T06:00:00.000Z' },
      { write: 'r3', state: 'done', at: '2026-12-13T06:00:01.000Z' },
    ],
    stamp: null,
  };

  const outcome = await releaseOf(w, recordOf(facts, { acquired: ['status', 'attempt', 'phase'], release: progress }));

  assert.equal(outcome, 'released');
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.deepEqual(await shapesOf(w), ['clear status', 'set Ready']);
});

test('Cleanup kept its ledger: the tick starts no release and writes nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { attempt: null, runPhase: null } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const facts = factsOf(board);
  // The cleanup stored a release snapshot in the ledger and kept it: the claim stays under its kept-ledger rule.
  w.store.values.set('project-conductor/claim/run-1', {
    facts,
    intents: ['facts', 'assign', 'status'],
    established: [],
    release: {
      baseline: { snapshot: expectedSnapshot(facts, [{ t: 'assign' }]), acquired: ['assign'] },
      entries: [],
      stamp: null,
    },
  });
  w.store.values.set(RECORD_KEY, recordOf(facts, { acquired: ['assign', 'status'] }));

  const done = await driveScript(
    w,
    leftoverRelease(ctxFor(w, board, [readOf(board, recordOf(facts))]), 'run-1', recordOf(facts)),
  );

  assert.equal(done.value, 'kept');
  assert.deepEqual(w.gh.writes(), []);
});

test('Leftover with commits: the branch beyond the default keeps the claim with no write', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [], linkedBranches: [BRANCH] } })]);
  w.state.heads[BRANCH] = 'sha-branch';
  w.state.compare[BRANCH] = { aheadBy: 2, files: [] };
  const board = await readBoardItems(w.deps, BOARD);
  const record = recordOf(factsOf(board), { acquired: ['assign', 'status', 'attempt', 'phase', 'branch'] });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'kept');
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(w.state.item.issue.linkedBranches, [BRANCH]);
});

test('a release that already finished is not run again', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const facts = factsOf(board);
  const record = recordOf(facts, {
    acquired: ['assign', 'status'],
    release: {
      baseline: { snapshot: before(), acquired: ['assign', 'status'] },
      writes: ['r4a', 'r4b', 'r6'],
      entries: [],
      stamp: null,
      done: 'released',
    },
  });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'released');
  assert.deepEqual(w.gh.writes(), []);
});

// ---- persistence, guards and recovery (Critical 2, Important 9, 13, 16) ----

test('Critical 2: a progress the record will not take stops the release before any write', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { runThread: null } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const record = recordOf(factsOf(board), { acquired: ['assign', 'status'], claim: 'partial' });
  // The stored record is malformed, so the required write refuses it: nothing may be released.
  w.store.values.set(RECORD_KEY, { board: BOARD });
  const ctx = ctxFor(w, board, [readOf(board, record)]);

  const outcome = (await driveScript(w, leftoverRelease(ctx, 'run-1', record))).value;

  assert.equal(outcome, 'pending');
  assert.deepEqual(w.gh.writes(), []);
});

test('Important 9: a competing edit between the started entry and the write releases nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { runThread: null } })]);
  // The mutation step's own read is the third reread of the release; the owner moves the item to Backlog there.
  let reads = 0;
  w.state.hooks = {
    reread: (s) => {
      reads += 1;
      if (reads === 3) s.item.fields.status = { name: 'Backlog', updatedAt: LATER };
    },
  };
  const board = await readBoardItems(w.deps, BOARD);
  const record = recordOf(factsOf(board), { acquired: ['assign', 'status', 'attempt', 'phase'] });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'kept');
  assert.deepEqual(w.gh.writes(), []);
});

test('Important 13: a kept later write keeps the progress already made', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] } })]);
  // After the Run phase and the Attempt writes, the owner moves the item to Backlog: the Status write keeps the claim.
  w.state.hooks = {
    reread: (s) => {
      if (w.gh.writes().length === 2) s.item.fields.status = { name: 'Backlog', updatedAt: LATER };
    },
  };
  const board = await readBoardItems(w.deps, BOARD);
  const record = recordOf(factsOf(board), { acquired: ['status', 'attempt', 'phase'] });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'kept');
  const saved = storedRecord(w).release;
  assert.equal(saved?.done, 'kept');
  assert.deepEqual(
    saved?.entries.filter((e) => e.state === 'done').map((e) => e.write),
    ['r2', 'r3'],
  );
  assert.deepEqual(await shapesOf(w), ['clear run phase', 'clear attempt']);
});

test('Important 16: an empty branch beyond the default is deleted first', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [], linkedBranches: [BRANCH] }, fields: { runThread: null } })]);
  w.state.heads[BRANCH] = 'sha-branch';
  w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
  const board = await readBoardItems(w.deps, BOARD);
  const record = recordOf(factsOf(board), {
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    claim: 'complete',
  });

  const outcome = await releaseOf(w, record);

  assert.equal(outcome, 'released');
  assert.equal(w.gh.writes()[0], `api -X DELETE repos/${REPO}/git/refs/heads/${BRANCH}`);
  assert.deepEqual(w.state.item.issue.linkedBranches, []);
});

test('Important 16: a started r4b with Status still empty is written again', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { status: null, attempt: null, runPhase: null } })]);
  const board = await readBoardItems(w.deps, BOARD);
  const facts = factsOf(board);
  const progress: ReleaseProgress = {
    baseline: {
      snapshot: expectedSnapshot(facts, [{ t: 'status' }, { t: 'attempt' }, { t: 'phase' }]),
      acquired: ['status', 'attempt', 'phase'],
    },
    writes: ['r2', 'r3', 'r4a', 'r4b'],
    entries: [
      { write: 'r2', state: 'done', at: '2026-12-13T06:00:00.000Z' },
      { write: 'r3', state: 'done', at: '2026-12-13T06:00:01.000Z' },
      { write: 'r4a', state: 'done', at: '2026-12-13T06:00:02.000Z' },
      { write: 'r4b', state: 'started', at: '2026-12-13T06:59:58.000Z' },
    ],
    stamp: null,
  };

  const outcome = await releaseOf(w, recordOf(facts, { acquired: ['status', 'attempt', 'phase'], release: progress }));

  assert.equal(outcome, 'released');
  // The started write found its field still at the before-state, so it was made again and read back.
  assert.deepEqual(await shapesOf(w), ['set Ready']);
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.equal(storedRecord(w).release?.stamp, '2026-12-13T07:00:02Z');
});
