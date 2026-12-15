import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  anyAgent,
  boardWorld,
  driveBoard,
  driveScript,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakeItem, type FakeItemOver } from '../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './lib/board.mts';
import type {
  BoardItem,
  BoardRead,
  ClaimFacts,
  ClaimSnapshot,
  FieldIds,
  ItemRead,
  Op,
  RunEnd,
  RunInfo,
  RunRecord,
  TickCtx,
} from './lib/conductor.types.mts';
import { endedRuns } from './lib/ended.mts';
import { leftoverRelease } from './lib/leftover.mts';
import { reconcile } from './lib/reconcile.mts';
import { start } from './lib/ready.mts';
import { repair } from './lib/repair.mts';
import { launchKey } from './lib/run-key.mts';
import { settle } from './lib/settle.mts';
import { parseSettings } from './lib/settings.mts';
import { TASK_WORKFLOW } from './lib/server.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const LATER = '2026-12-13T09:00:00Z';
const AGENT = 'agent-bot';
const KEY = launchKey(REPO, ISSUE, 1);
const BRANCH = 'feat/1-greet';
const BLOCKED = 'blocked';
const PROJECT_KEY = `project-conductor/project/${REPO}`;
const KEEPER_KEY = 'project-conductor/keeper';
const RECORD_KEY = 'project-conductor/run/run-1';
/** The readme of a board that names another server: what a rename leaves. */
const OTHER_SERVER = README.replace('server:env-1', 'server:env-2');

/** A board this server conducts, with the keeper folder and the project entry recorded. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  w.store.values.set(PROJECT_KEY, { folder: '/work/r' });
  // The stamp the board writes is newer than the tick's clock, as GitHub's is: the renewed Ready is the release's own.
  w.state.now = '2026-12-13T07:00:02Z';
  // The keeper turn settles or archives the world's threads, as the real `t3_thread_organize` call does.
  w.answers.agent = anyAgent(() => {
    for (const t of w.threads.values()) t.settled = true;
    return { outcome: 'done', value: { done: true } };
  });
  return w;
}

/** The board stops naming this server just before it is read again: a rename between the decision and the write. */
function renamed(w: BoardWorld): void {
  w.state.hooks = { 'readme-node': (s) => (s.readme = OTHER_SERVER) };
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

/** One Ready task of the repository, by the owner. */
function ready(n = ISSUE, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: { author: 'raidenyn-shadow', body: `<!-- task: o/rfc/${n} -->`, ...over.issue },
    fields: { status: { name: 'Ready', updatedAt: READY }, ...over.fields },
  });
}

/** Puts `items` on the world's only board, the first item being the one the fake reports for its issue. */
function seed(w: BoardWorld, items: FakeItem[]): void {
  w.state.boards[0]!.items = items;
  w.state.item = items[0]!;
}

/** A thread of the world, live and idle unless `over` says otherwise. */
function thread(w: BoardWorld, over: { id: string; title?: string }): void {
  w.threads.set(over.id, fakeThread({ id: over.id, title: over.title ?? over.id, branch: BRANCH }));
}

/** A run of the item in the world's run list, running unless `over` says otherwise. */
function runIn(w: BoardWorld, over: Partial<FakeRun> = {}): FakeRun {
  const stored: FakeRun = {
    id: 'run-1',
    workflow: TASK_WORKFLOW,
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status: 'running',
    tags: [BOARD],
    startedAt: READY,
    end: null,
    ...over,
  };
  w.runs.set(stored.id, stored);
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

/** The tick's `ctx` over the one board read and its reads, with `gate` and `stuck` as the later phases give them. */
function ctxFor(w: BoardWorld, board: BoardRead, reads: ItemRead[]): TickCtx {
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
    gate: function* (): Generator<Op, void, unknown> {},
    stuck: () => 'unknown',
  };
}

/** Drives one phase of the world as a script and answers its value. */
async function driven<T>(w: BoardWorld, gen: Generator<Op, T, unknown>): Promise<T> {
  const board = await driveBoard(w, [() => gen as unknown as Generator<Op, RunEnd, unknown>]);
  return board.scripts[0]?.end as unknown as T;
}

const cancelEntry = (w: BoardWorld): unknown => w.store.values.get('project-conductor/cancel/run-1');

// ---- section 5: the start of a task run ----

test('a Ready task is started after its fresh check', async () => {
  const w = world();
  seed(w, [ready()]);
  const board = await boardOf(w);

  const value = await driven(w, start(ctxFor(w, board, [])));

  assert.equal(w.runs.size, 1);
  assert.deepEqual((value as { started: unknown[] }).started.length, 1);
});

test('Board renamed before a start: no run is started', async () => {
  const w = world();
  seed(w, [ready()]);
  const board = await boardOf(w);
  renamed(w);

  await driven(w, start(ctxFor(w, board, [])));

  assert.equal(w.runs.size, 0);
  assert.deepEqual(w.gh.writes(), []);
});

// ---- section 6: Repair's record, release and stop ----

test('Repair records a discovered thread after its check', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: '' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const read = readOf(board, { runs: [], records: [] });

  await driven(w, repair(ctxFor(w, board, [read])));

  assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
});

test('Board renamed between read and write: the discovered thread is not recorded', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: '' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  renamed(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board, { runs: [], records: [] })])));

  assert.equal(w.state.item.fields.runThread?.text, '');
  assert.deepEqual(w.gh.writes(), []);
});

test('Repair releases an empty claim after its check', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: null } })]);
  const board = await boardOf(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.deepEqual(w.state.item.issue.assignees, []);
});

test('Board renamed between read and write: the release writes nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: null } })]);
  const board = await boardOf(w);
  renamed(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.state.item.fields.status?.name, 'In progress');
});

test("Repair's stop writes the label and the comment after its check", async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: 'another title' });
  const board = await boardOf(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.deepEqual(
    w.gh
      .writes()
      .map((line) =>
        line.startsWith('issue comment')
          ? 'comment'
          : line.startsWith('label create')
            ? 'create label'
            : line.includes('--add-label')
              ? 'label'
              : line,
      ),
    ['create label', 'label', 'comment'],
  );
});

test('Board renamed between read and write: the stop writes nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: 'another title' });
  const board = await boardOf(w);
  renamed(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(w.state.item.issue.labels, []);
});

// ---- section 6: Settle's write ----

test('Settle settles a closed item\u2019s thread after its check', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);

  await driven(w, settle(ctxFor(w, board, [readOf(board)])));

  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('Board renamed between read and write: the thread is not settled', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: LATER },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  renamed(w);

  await driven(w, settle(ctxFor(w, board, [readOf(board)])));

  assert.equal(w.threads.get('thread-1')?.settled, false);
});

// ---- section 6: reconcile's cancel entry, cancel and hold signal ----

test('reconcile writes the cancel entry and cancels after its check', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER } } })]);
  const open = runIn(w);
  const board = await boardOf(w);

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] })]),
    ),
  );

  assert.deepEqual(cancelEntry(w), { purpose: 'released', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
});

test('Board renamed between read and write: no cancel entry and no cancel', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  renamed(w);

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] })]),
    ),
  );

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'running');
});

test('reconcile signals a held run after its check', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w);
  const board = await boardOf(w);

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [
        readOf(board, {
          runs: [info(open)],
          records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'hold' } }) }],
          labelEvents: [{ actor: 'o', label: BLOCKED, action: 'unlabeled', createdAt: LATER }],
        }),
      ]),
    ),
  );

  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/hold', value: null }]);
});

test('a competing label add before the signal writes nothing', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w);
  const board = await boardOf(w);
  w.state.issueComments = {};
  w.state.hooks = { 'issue-labels': (s) => (s.item.issue.labels = [BLOCKED]) };

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [
        readOf(board, {
          runs: [info(open)],
          records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'hold' } }) }],
          labelEvents: [{ actor: 'o', label: BLOCKED, action: 'unlabeled', createdAt: LATER }],
        }),
      ]),
    ),
  );

  assert.deepEqual(w.signals, []);
});

// ---- section 6: reconcile's care signal ----

test('reconcile signals a run waiting in care after its check', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' } } })]);
  const open = runIn(w);
  const board = await boardOf(w);

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [
        readOf(board, {
          runs: [info(open)],
          records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'care', pr: 9 } }) }],
        }),
      ]),
    ),
  );

  assert.deepEqual(w.signals, [{ workflow: TASK_WORKFLOW, channel: 'run-1/care', value: null }]);
});

test('Board renamed before the signal: no care signal is sent', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  renamed(w);

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [
        readOf(board, {
          runs: [info(open)],
          records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'care', pr: 9 } }) }],
        }),
      ]),
    ),
  );

  assert.deepEqual(w.signals, []);
});

test('a record that no longer waits in care before the signal check is not signalled', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, {
      runs: [info(open)],
      records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'care', pr: 9 } }) }],
    }),
  ]);
  w.store.values.set(RECORD_KEY, recordOf({ waiting: { kind: 'checks', pr: 9 } }));

  await driven(w, reconcile(ctx));

  assert.deepEqual(w.signals, []);
});

for (const state of ['paused', 'queued'] as const) {
  test(`a run that is ${state} before the care signal check is not signalled`, async () => {
    const w = world();
    seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' } } })]);
    const open = runIn(w);
    const board = await boardOf(w);
    const read = readOf(board, {
      runs: [info(open)],
      records: [{ runId: 'run-1', record: recordOf({ waiting: { kind: 'care', pr: 9 } }) }],
    });
    const ctx = ctxFor(w, board, [read]);
    open.status = state === 'paused' ? 'paused' : 'waiting';
    open.detail = state === 'paused' ? 'care-1: the pull request read failed' : 'queue project-conductor/board/board';

    await driven(w, reconcile(ctx));

    assert.deepEqual(w.signals, []);
  });
}

// ---- section 6: the leftover release ----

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

/** The item's claim facts, whose before-state is the claim's own. */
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
    fields: fieldsOf(board),
    revision: { bodySha256: 'sha', lastEditId: null },
    before: before(),
  };
}

/** A partial-claim record with a release still to make. */
function recordWithRelease(facts: ClaimFacts): RunRecord {
  return recordOf({
    facts,
    acquired: ['assign', 'status', 'attempt', 'phase'],
    claim: 'partial',
    outcome: 'stopped',
    stopCode: 'guard',
  });
}

/** The leftover release of the world's item, driven as a script. */
async function leftoverOf(w: BoardWorld): Promise<unknown> {
  const board = await boardOf(w);
  const facts = factsOf(board);
  const record = recordWithRelease(facts);
  w.store.values.set(RECORD_KEY, record);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], records: [{ runId: 'run-1', record }] })]);
  return (await driveScript(w, leftoverRelease(ctx, 'run-1', record))).value;
}

test('the leftover release writes after its check', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { runThread: null } })]);

  const outcome = await leftoverOf(w);

  assert.equal(outcome, 'released');
  assert.ok(w.gh.writes().length > 0);
});

test('Board renamed between read and write: the leftover release writes nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { runThread: null } })]);
  renamed(w);

  const outcome = await leftoverOf(w);

  assert.equal(outcome, 'kept');
  assert.deepEqual(w.gh.writes(), []);
});

// ---- section 6: the tick's notices ----

/** The board thread the notices reach. */
function noticed(w: BoardWorld): void {
  w.state.readme = README.replace(
    'model.switch: claudeAgent/claude-haiku-5-5#low',
    'model.switch: claudeAgent/claude-haiku-5-5#low\nboardThread: thread-a',
  );
  w.threads.set('thread-a', fakeThread({ id: 'thread-a' }));
}

test('the stopped notice is sent after its fresh check', async () => {
  const w = world();
  noticed(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'stopped', end: { outcome: 'stopped', reason: 'x' } });
  const board = await boardOf(w);

  await driven(
    w,
    endedRuns(
      ctxFor(w, board, [
        readOf(board, {
          runs: [info(w.runs.get('run-1')!)],
          records: [{ runId: 'run-1', record: recordOf({ stopCode: 'turn-failed' }) }],
        }),
      ]),
    ),
  );

  assert.equal(w.sent.length, 1);
});

test('Board renamed between read and write: no notice is sent', async () => {
  const w = world();
  noticed(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'stopped', end: { outcome: 'stopped', reason: 'x' } });
  const board = await boardOf(w);
  renamed(w);

  await driven(
    w,
    endedRuns(
      ctxFor(w, board, [
        readOf(board, {
          runs: [info(w.runs.get('run-1')!)],
          records: [{ runId: 'run-1', record: recordOf({ stopCode: 'turn-failed' }) }],
        }),
      ]),
    ),
  );

  assert.deepEqual(w.sent, []);
  assert.equal(w.store.values.get('project-conductor/notice/run-1'), undefined);
});

// ---- a competing change between individual writes (Important 8, 16) ----

/** The shapes of one world's gh writes, against its own board's field ids. */
const shapesOf = (w: BoardWorld, board: BoardRead): string[] => {
  const f = fieldsOf(board);
  return w.gh.writes().map((line) => {
    if (line.includes('--remove-assignee')) return 'unassign';
    if (line.endsWith(`--field-id ${f.status} --clear`)) return 'clear status';
    if (line.endsWith(`--field-id ${f.status} --single-select-option-id 0b1d4ace`)) return 'set Ready';
    if (line.endsWith(`--field-id ${f.attempt} --clear`)) return 'clear attempt';
    if (line.endsWith(`--field-id ${f.runPhase} --clear`)) return 'clear run phase';
    if (line.endsWith(`--field-id ${f.runThread} --clear`)) return 'clear run thread';
    if (line.startsWith('api -X DELETE')) return 'delete branch';
    return line;
  });
};

test('a competing unassignment before the label write leaves the stop half-written and posts no comment', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: 'another title' });
  // Once the label is on the issue, the next fresh check is the comment's: the owner changes "Run thread" there.
  let changed = false;
  w.state.hooks = {
    reread: (s) => {
      if (changed || !w.gh.writes().some((line) => line.includes('--add-label'))) return;
      changed = true;
      s.item.fields.runThread = { text: 'thread-9' };
    },
  };
  const board = await boardOf(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  const shapes = w.gh
    .writes()
    .map((line) =>
      line.startsWith('issue comment') ? 'comment' : line.startsWith('label create') ? 'create label' : 'label',
    );
  assert.deepEqual(shapes, ['create label', 'label']);
});

test('a competing change before the label creation creates no label', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: 'another title' });
  // The stop's pre-check is the first reread, the label creation's check the second: the owner changes the thread.
  let reads = 0;
  w.state.hooks = {
    reread: (s) => {
      reads += 1;
      if (reads === 2) s.item.fields.runThread = { text: 'thread-9' };
    },
  };
  const board = await boardOf(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.ok(!w.gh.writes().some((line) => line.startsWith('label create')), w.gh.writes().join('\n'));
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('a competing change between two release writes stops the release at that write', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: 'another title' });
  const board = await boardOf(w);
  // After the label and the comment, nothing else of the stop is missing; the fixture is only here to be driven.
  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  const other = world();
  seed(other, [claimed(ISSUE, { fields: { runThread: null } })]);
  // The first write's read-back is the second reread; the owner moves the item to Backlog there, so the Status write
  // finds its target field changed and refuses, and nothing after it runs.
  let rereads = 0;
  other.state.hooks = {
    reread: (s) => {
      rereads += 1;
      if (rereads === 2) s.item.fields.status = { name: 'Backlog', updatedAt: LATER };
    },
  };
  const board2 = await boardOf(other);

  await driven(other, repair(ctxFor(other, board2, [readOf(board2)])));

  const shapes = shapesOf(other, board2);
  assert.deepEqual(shapes, ['clear run phase', 'clear attempt']);
  assert.equal(other.state.item.fields.status?.name, 'Backlog');
});

test('a competing edit before the cancel call cancels nothing and drops the entry', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  // The recheck is the cancel's own fresh read: the owner moves the item back to In progress there.
  w.state.hooks = {
    reread: (s) => {
      s.item.fields.status = { name: 'In progress', updatedAt: LATER };
    },
  };

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] })]),
    ),
  );

  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'running');
});

// ---- the re-review's remaining guard boundaries (Important 8, 16) ----

test('a replaced Attempt stops the release before the Attempt write', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: null } })]);
  const board = await boardOf(w);
  // After the Run phase write landed, a restart advances the Attempt: the release must not clear the new one.
  w.state.hooks = {
    reread: (s) => {
      if (w.gh.writes().length === 1) s.item.fields.attempt = { number: 2 };
    },
  };

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.deepEqual(shapesOf(w, board), ['clear run phase']);
  assert.deepEqual(w.state.item.fields.attempt, { number: 2 });
});

test('a branch that moved after the decision is not deleted', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: [BRANCH] }, fields: { runThread: null } })]);
  w.state.heads[BRANCH] = 'sha-branch';
  w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
  const board = await boardOf(w);
  // The decision reads the head first; the delete's own read sees a moved branch.
  let heads = 0;
  w.state.hooks = {
    ref: (s) => {
      heads += 1;
      if (heads === 2) s.heads[BRANCH] = 'sha-moved';
    },
  };

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.ok(!w.gh.writes().some((line) => line.startsWith('api -X DELETE')), w.gh.writes().join('\n'));
});

test('Important 16: the cancel recheck runs after the entry is written and drops it on a rename', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: LATER } } })]);
  const open = runIn(w);
  const board = await boardOf(w);
  let entryAtCheck: boolean | null = null;
  let reads = 0;
  w.state.hooks = {
    'readme-node': (s) => {
      reads += 1;
      if (reads !== 2) return;
      entryAtCheck = w.store.values.get('project-conductor/cancel/run-1') !== undefined;
      s.readme = OTHER_SERVER;
    },
  };

  await driven(
    w,
    reconcile(
      ctxFor(w, board, [readOf(board, { runs: [info(open)], records: [{ runId: 'run-1', record: recordOf() }] })]),
    ),
  );

  assert.equal(entryAtCheck, true);
  assert.equal(cancelEntry(w), undefined);
  assert.equal(open.status, 'running');
});

test('Important 8: a push between the comparison and the delete refuses the branch deletion', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: [BRANCH] }, fields: { runThread: null } })]);
  w.state.heads[BRANCH] = 'sha-branch';
  w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
  const board = await boardOf(w);
  // The head is read before the comparison; a push seen at the comparison is a moved branch.
  w.state.hooks = {
    compare: (s) => {
      s.heads[BRANCH] = 'sha-pushed';
    },
  };

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.ok(!w.gh.writes().some((line) => line.startsWith('api -X DELETE')), w.gh.writes().join('\n'));
});

test('Important 8: a thread someone else recorded is not overwritten', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: '' } } })]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  // The record step's own reread finds "Run thread" already written by another writer.
  let reads = 0;
  w.state.hooks = {
    reread: (s) => {
      reads += 1;
      if (reads === 1) s.item.fields.runThread = { text: 'thread-2' };
    },
  };

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.equal(w.state.item.fields.runThread?.text, 'thread-2');
  assert.deepEqual(w.gh.writes(), []);
});

test('Important 8: Repair does not release a claim with a replacement Run thread', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: null } })]);
  const board = await boardOf(w);
  const record = recordOf({ threadId: 'thread-old', outcome: 'stopped' });
  const read = readOf(board, { records: [{ runId: 'run-1', record }] });
  // The replacement appears after the search found no live thread, before the first release write.
  w.state.hooks = {
    reread: (s) => {
      s.item.fields.runThread = { text: 'thread-replacement' };
    },
  };

  await driven(w, repair(ctxFor(w, board, [read])));

  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-replacement');
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
});

test('New Important 3: a deleted branch with an open pull request keeps its claim', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: [BRANCH] }, fields: { runThread: null } })]);
  w.state.prs.push({
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: '',
    url: `https://github.com/${REPO}/pull/9`,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: false,
  });
  const board = await boardOf(w);

  await driven(w, repair(ctxFor(w, board, [readOf(board)])));

  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
});
