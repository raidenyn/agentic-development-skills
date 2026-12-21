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
import {
  fakeItem,
  type FakeItem,
  type FakeItemOver,
  type FakePr,
} from '../../../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  FieldIds,
  ItemRead,
  Op,
  RepairResult,
  RunInfo,
  RunRecord,
  TickCtx,
} from './conductor.types.mts';
import { repair } from './repair.mts';
import { parseSettings } from './settings.mts';
import { settle } from './settle.mts';
import { writeStop } from './stop.mts';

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
const TEN_MINUTES_AGO = '2026-12-13T06:50:00.000Z';

/** A board this server conducts, with the keeper folder and, unless `project` is false, the project entry recorded. */
function world(project = true): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  if (project) w.store.values.set(PROJECT_KEY, { folder: '/work/r' });
  return w;
}

/** One claimed issue, assigned to the agent in Run phase plan at attempt 1. */
function claimed(n = ISSUE, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: {
      author: 'o',
      body: `<!-- task: o/rfc/${n} -->`,
      assignees: [AGENT],
      ...over.issue,
    },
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

const info = (r: {
  id: string;
  key: string;
  title: string;
  status: string;
  tags: string[];
  startedAt: string;
}): RunInfo => ({ id: r.id, key: r.key, title: r.title, status: r.status, tags: [...r.tags], startedAt: r.startedAt });

/** The board a world reads, after its items were seeded. */
async function boardOf(w: BoardWorld): Promise<BoardRead> {
  return readBoardItems(w.deps, BOARD);
}

/** One item read of the board's item `id`, with the run list, record and the rest the tick read. */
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

/** A record of the item's current claim: an ended attempt 1 that recorded a claim intent. */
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
    outcome: 'stopped',
    ...over,
  };
}

/** One ended run of the item as the run list reports it, stopped by default. */
function endedRun(over: Partial<RunInfo> = {}): RunInfo {
  return {
    id: 'run-1',
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status: 'stopped',
    tags: [BOARD],
    startedAt: READY,
    ...over,
  };
}

/** The tick's `ctx` over one board read and one read per item, with `gate` as the restart gate. */
function ctxFor(w: BoardWorld, board: BoardRead, reads: ItemRead[], gate = noGate): TickCtx {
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
    stuck: () => 'unknown',
  };
}

/** A restart gate that writes nothing; a test that expects a dead item uses its own. */
const noGate: TickCtx['gate'] = function* (): Generator<Op, void, unknown> {};

/** A gate that records what it was handed, and writes nothing. */
function recorder(): { gate: TickCtx['gate']; seen: string[] } {
  const seen: string[] = [];
  const gate: TickCtx['gate'] = function* (item: BoardItem): Generator<Op, void, unknown> {
    seen.push(item.id);
    // No item has an empty id, so the gate yields nothing in a test; the branch keeps the generator a generator.
    if (item.id === '') yield { op: 'sleep', name: 'never', duration: '0 seconds' };
  };
  return { gate, seen };
}

/** One item-edit command of the fake. */
const edit = (board: BoardRead, itemId: string, field: string, tail: string): string =>
  `project item-edit --id ${itemId} --project-id ${board.ref.id} --field-id ${field} ${tail}`;

const fieldsOf = (board: BoardRead): FieldIds => board.fields as FieldIds;

/** The actions of a repair report, one per item. */
const actions = (results: RepairResult[]): string[][] => results.map((r) => [r.issue, r.action]);

test('Claim of a live run: Repair leaves the claim alone', async () => {
  const w = world();
  seed(w, [claimed()]);
  w.runs.set('run-live', {
    id: 'run-live',
    workflow: 'project-conductor-task',
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status: 'running',
    tags: [BOARD],
    startedAt: READY,
    end: null,
  });
  const board = await boardOf(w);
  const run: RunInfo = info(w.runs.get('run-live')!);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id, { runs: [run] })]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(done.value, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('Half-made claim with no run: it is released in the release order and is Ready again', async () => {
  const w = world();
  seed(w, [claimed()]);
  const board = await boardOf(w);
  const item = board.items[0]!;
  const ctx = ctxFor(w, board, [readOf(board, item.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(done.value, [{ issue: `${REPO}#1`, action: 'released', detail: 'released' }]);
  const f = fieldsOf(board);
  assert.deepEqual(w.gh.writes(), [
    edit(board, item.id, f.runPhase, '--clear'),
    edit(board, item.id, f.attempt, '--clear'),
    edit(board, item.id, f.status, `--single-select-option-id 0b1d4ace`),
    edit(board, item.id, f.runThread, '--clear'),
    `issue edit 1 --repo ${REPO} --remove-assignee ${AGENT}`,
  ]);
  assert.deepEqual(w.state.item.fields.status, { name: 'Ready', updatedAt: w.state.now });
  assert.equal(w.state.item.fields.attempt, null);
  assert.equal(w.state.item.fields.runPhase, null);
  assert.equal(w.state.item.fields.runThread, null);
  assert.deepEqual(w.state.item.issue.assignees, []);
  // Repair starts no thread of its own.
  assert.equal(w.runs.size, 0);
});

test('Labelled issue skipped: an assigned issue labelled blocked is listed and nothing is written', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { labels: [BLOCKED] } })]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(done.value, [{ issue: `${REPO}#1`, action: 'skipped', detail: 'blocked' }]);
  assert.deepEqual(w.gh.writes(), []);
});

test('Claimed plan item: Repair repairs the assigned plan item, skips the blocked one and leaves a keyless issue out', async () => {
  const w = world();
  const assignedPlan = claimed(1, {
    issue: { body: '<!-- plan: rfc/m1 -->\nPlan.' },
    fields: { runThread: { text: 'thread-plan' } },
  });
  const blockedPlan = claimed(2, {
    issue: { body: '<!-- plan: rfc/m1 -->\nPlan.', labels: [BLOCKED] },
    fields: { runThread: { text: 'thread-blocked' } },
  });
  const keyless = claimed(3, { issue: { body: 'No key here.' } });
  seed(w, [assignedPlan, blockedPlan, keyless]);
  thread(w, { id: 'thread-plan', title: `${REPO}#1 attempt 1` });
  const board = await boardOf(w);
  const reads = [
    readOf(board, board.items[0]!.id),
    readOf(board, board.items[1]!.id),
    readOf(board, board.items[2]!.id),
  ];

  const done = await driveScript(w, repair(ctxFor(w, board, reads)));

  assert.deepEqual(actions(done.value), [
    [`${REPO}#1`, 'ok'],
    [`${REPO}#2`, 'skipped'],
  ]);
  assert.equal(done.value[1]?.detail, 'blocked');
  assert.deepEqual(w.gh.writes(), []);
});

test('Planning thread that has not pushed: a live thread titled with the launch key needs nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY, branch: BRANCH });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(done.value, [{ issue: `${REPO}#1`, action: 'ok' }]);
  assert.deepEqual(w.gh.writes(), []);
});

test('Run thread with another title: the item is stopped with Step: Repair.', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: 'another title' });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'stopped']]);
  assert.equal(done.value[0]?.detail, `Run thread thread-1 is titled another title, not ${KEY}`);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.deepEqual(
    comments.map((c) => c.body),
    [
      `Run stopped by the conductor.\nStep: Repair.\nReason: Run thread thread-1 is titled another title, not ${KEY}.\n`,
    ],
  );
});

test('Run thread archived under the launch key: the item is dead and goes to the gate', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY, archived: true });
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'dead']]);
  assert.deepEqual(seen, [board.items[0]!.id]);
  assert.equal(done.value[0]?.detail, 'Run thread thread-1 is archived');
  assert.deepEqual(w.gh.writes(), []);
});

test('Run thread missing with attempts left: the item is dead and goes to the gate', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'dead']]);
  assert.equal(done.value[0]?.detail, 'Run thread thread-1 is missing');
  assert.deepEqual(seen, [board.items[0]!.id]);
});

test('Run thread missing with the attempts used up: the gate stops the item with Step: Repair. and attempts used up', async () => {
  const w = world();
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 2');
  // Attempt 2 of `maxAttempts: 2` is what "attempts used up" means; the launch key names attempt 2.
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 }, runThread: { text: 'thread-1' } } })]);
  const board = await boardOf(w);
  let ctx: TickCtx;
  const gate: TickCtx['gate'] = function* (item: BoardItem): Generator<Op, void, unknown> {
    const used = item.attempt?.number ?? 1;
    const max = ctx.settings.maxAttempts ?? used;
    yield* writeStop(ctx, item, `Run thread thread-1 is missing; attempts used up: ${used} of ${max}`);
  };
  ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'dead']]);
  assert.equal(done.value[0]?.detail, 'Run thread thread-1 is missing');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.match(comments[0]?.body ?? '', /Step: Repair\./);
  assert.match(comments[0]?.body ?? '', /attempts used up: 2 of 2/);
  // The stop keeps the exhausted claim: no claim field was cleared and the thread is still named.
  assert.deepEqual(w.state.item.fields.attempt, { number: 2 });
  assert.deepEqual(w.state.item.fields.runThread, { text: 'thread-1' });
});

test('a closed claim is left to Settle: Repair writes nothing and Settle settles its thread', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { state: 'CLOSED', closedAt: TEN_MINUTES_AGO },
      fields: { runThread: { text: 'thread-1' } },
    }),
  ]);
  thread(w, { id: 'thread-1', title: KEY });
  const board = await boardOf(w);
  const read = readOf(board, board.items[0]!.id);
  const ctx = ctxFor(w, board, [read]);

  const repaired = await driveScript(w, repair(ctx));
  const settled = await driveScript(w, settle(ctx), {
    agent: anyAgent(() => {
      for (const shown of w.threads.values()) shown.settled = true;
      return { outcome: 'done', value: { done: true } };
    }),
  });

  // Repair's scope is open issues only: the closed claim keeps its branch, Status and assignment.
  assert.deepEqual(repaired.value, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.state.item.fields.status?.name, 'In progress');
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  // Settle, whose scope the closed issue is in, settles the thread with no trusted merge.
  assert.deepEqual(
    settled.value.map((line) => [line.issue, line.action]),
    [[`${REPO}#1`, 'cancelled']],
  );
  assert.equal(w.threads.get('thread-1')?.settled, true);
});

test('Thread launched, Run thread empty: the one exact match is recorded and no second thread starts', async () => {
  const w = world();
  seed(w, [claimed()]);
  thread(w, { id: 'thread-2', title: KEY });
  const board = await boardOf(w);
  const item = board.items[0]!;
  // A record of the current claim puts the item in row 4; the launch-key search still records the thread.
  const ctx = ctxFor(w, board, [readOf(board, item.id, { records: [{ runId: 'run-1', record: recordOf() }] })]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(done.value, [{ issue: `${REPO}#1`, action: 'recorded', detail: 'thread-2' }]);
  assert.deepEqual(w.gh.writes(), [edit(board, item.id, fieldsOf(board).runThread, '--text thread-2')]);
  assert.deepEqual(w.state.item.fields.runThread, { text: 'thread-2' });
  assert.equal(w.runs.size, 0);
});

test('Two threads with the launch key: the item is stopped and neither is chosen', async () => {
  const w = world();
  seed(w, [claimed()]);
  thread(w, { id: 'thread-a', title: KEY });
  thread(w, { id: 'thread-b', title: KEY });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'stopped']]);
  assert.match(done.value[0]?.detail ?? '', /several threads have the launch key/);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.deepEqual(w.state.item.fields.runThread, { text: '' });
});

test('Branch with commits and no thread: it is dead, not released', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: [BRANCH] } })]);
  w.state.heads[BRANCH] = 'sha-branch';
  w.state.compare[BRANCH] = { aheadBy: 1, files: [] };
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'dead']]);
  assert.equal(done.value[0]?.detail, 'work without a thread');
  assert.deepEqual(seen, [board.items[0]!.id]);
  assert.deepEqual(w.gh.writes(), []);
});

test('Issue assigned by hand with no thread: the empty branch is deleted first and the claim released', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: [BRANCH] } })]);
  w.state.heads[BRANCH] = 'sha-branch';
  const board = await boardOf(w);
  const item = board.items[0]!;
  const ctx = ctxFor(w, board, [readOf(board, item.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(done.value, [{ issue: `${REPO}#1`, action: 'released', detail: 'released' }]);
  const f = fieldsOf(board);
  assert.deepEqual(w.gh.writes(), [
    `api -X DELETE repos/${REPO}/git/refs/heads/${BRANCH}`,
    edit(board, item.id, f.runPhase, '--clear'),
    edit(board, item.id, f.attempt, '--clear'),
    edit(board, item.id, f.status, `--single-select-option-id 0b1d4ace`),
    edit(board, item.id, f.runThread, '--clear'),
    `issue edit 1 --repo ${REPO} --remove-assignee ${AGENT}`,
  ]);
  assert.deepEqual(w.state.item.issue.linkedBranches, []);
});

test('No linked branch but a closing pull request: the item is dead, work without a thread', async () => {
  const w = world();
  seed(w, [claimed()]);
  const pr: FakePr = {
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: 'Closes #1',
    url: `https://github.com/${REPO}/pull/9`,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
  };
  w.state.prs.push(pr);
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'dead']]);
  assert.equal(done.value[0]?.detail, 'work without a thread');
  assert.deepEqual(seen, [board.items[0]!.id]);
});

test('Repository without a T3 project: Repair reports the item and makes no write', async () => {
  const w = world(false);
  seed(w, [claimed()]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'report-only']]);
  assert.match(done.value[0]?.detail ?? '', /no verified T3 project/);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.store.values.has(PROJECT_KEY), false);
});

test('Wake dies during a release: the next Repair finishes the remaining writes', async () => {
  const w = world();
  // The wake died after clearing "Attempt": Status is still In progress, the agent is still assigned.
  seed(w, [claimed(ISSUE, { fields: { attempt: null } })]);
  const board = await boardOf(w);
  const item = board.items[0]!;
  const ctx = ctxFor(w, board, [readOf(board, item.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'released']]);
  const f = fieldsOf(board);
  assert.deepEqual(w.gh.writes(), [
    edit(board, item.id, f.runPhase, '--clear'),
    edit(board, item.id, f.status, `--single-select-option-id 0b1d4ace`),
    edit(board, item.id, f.runThread, '--clear'),
    `issue edit 1 --repo ${REPO} --remove-assignee ${AGENT}`,
  ]);
  assert.deepEqual(w.state.item.issue.assignees, []);
});

test('a closing pull request list cut by its page cannot establish that no pull request holds the work', async () => {
  const w = world();
  seed(w, [claimed()]);
  // Ten cross-repository pull requests fill the capped closing list; the eleventh, of this repository, is not read.
  for (let number = 1; number <= 10; number++) {
    w.state.prs.push({
      number,
      state: 'OPEN',
      headRefName: `other/${number}`,
      headRepository: 'other/repository',
      isCrossRepository: true,
      body: '',
      url: `https://github.com/other/repository/pull/${number}`,
      author: { login: 'stranger' },
      authorAssociation: 'NONE',
      mergedAt: null,
      closes: true,
    });
  }
  w.state.prs.push({
    number: 11,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: '',
    url: `https://github.com/${REPO}/pull/11`,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'unknown']]);
  assert.equal(done.value[0]?.detail, 'the closing pull requests overflow their page');
  // Nothing is released: the cut list may hide the pull request that holds the work.
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.state.item.fields.status?.name, 'In progress');
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
});

test('a claimed planning item with a dead thread goes to the gate like a task', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { body: '<!-- task: o/rfc/1 -->' },
      fields: { phase: { name: 'Planning' }, runThread: { text: 'thread-1' } },
    }),
  ]);
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'dead']]);
  assert.equal(done.value[0]?.detail, 'Run thread thread-1 is missing');
  assert.deepEqual(seen, [board.items[0]!.id]);
  assert.deepEqual(w.gh.writes(), []);
});

test('an unknown thread read or thread search is reported and nothing is written', async () => {
  const readUnknown = world();
  seed(readUnknown, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  readUnknown.deps.t3 = fakeCaller([[/^thread show/, { code: 1, stderr: 'gh: Server Error (HTTP 503)' }]]);
  const readBoard = await boardOf(readUnknown);
  const readCtx = ctxFor(readUnknown, readBoard, [readOf(readBoard, readBoard.items[0]!.id)]);
  const first = await driveScript(readUnknown, repair(readCtx));

  const searchUnknown = world();
  seed(searchUnknown, [claimed()]);
  searchUnknown.deps.t3 = fakeCaller([[/^thread list/, { code: 1, stderr: 'gh: Server Error (HTTP 503)' }]]);
  const searchBoard = await boardOf(searchUnknown);
  const searchCtx = ctxFor(searchUnknown, searchBoard, [readOf(searchBoard, searchBoard.items[0]!.id)]);
  const second = await driveScript(searchUnknown, repair(searchCtx));

  assert.deepEqual(actions(first.value), [[`${REPO}#1`, 'unknown']]);
  assert.deepEqual(actions(second.value), [[`${REPO}#1`, 'unknown']]);
  assert.deepEqual(readUnknown.gh.writes(), []);
  assert.deepEqual(searchUnknown.gh.writes(), []);
});

test('more than one linked branch stops the item, whatever the thread search would find', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: ['feat/1-a', 'feat/1-b'] } })]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'stopped']]);
  assert.equal(done.value[0]?.detail, 'several linked branches: feat/1-a feat/1-b');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.deepEqual(w.state.item.issue.linkedBranches, ['feat/1-a', 'feat/1-b']);
});

test('a failed stop write reports that item failed and Repair goes on with the next', async () => {
  const w = world();
  const stopping = claimed(1, { fields: { runThread: { text: 'thread-1' } } });
  const releasing = claimed(2);
  seed(w, [stopping, releasing]);
  thread(w, { id: 'thread-1', title: 'another title' });
  const inner = w.deps.gh;
  w.deps.gh = async (args, opts) =>
    args.join(' ').includes('--add-label')
      ? { code: 1, stdout: '', stderr: 'gh: Server Error', timedOut: false }
      : inner(args, opts);
  const board = await boardOf(w);
  const reads = [readOf(board, board.items[0]!.id), readOf(board, board.items[1]!.id)];

  const done = await driveScript(w, repair(ctxFor(w, board, reads)));

  assert.deepEqual(actions(done.value), [
    [`${REPO}#1`, 'failed'],
    [`${REPO}#2`, 'released'],
  ]);
  // The first item keeps its claim, and the second one's release still runs.
  assert.deepEqual(w.state.item.fields.status, { name: 'In progress', updatedAt: READY });
  const second = w.state.boards[0]!.items[1]!;
  assert.equal(second.fields.status?.name, 'Ready');
  assert.deepEqual(second.issue.assignees, []);
});

// ---- Critical 3: Repair never sends an ended run the ended-run rules explain to the gate ----

function deadCase(over: { status?: string; stopCode?: RunRecord['stopCode']; archived?: boolean }) {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: over.status === undefined ? {} : {},
      fields: {
        runThread: { text: 'thread-1' },
        ...(over.status === undefined ? {} : { status: { name: over.status, updatedAt: READY } }),
      },
    }),
  ]);
  if (over.archived === true) thread(w, { id: 'thread-1', title: KEY, archived: true });
  return w;
}

function deadRead(board: BoardRead, stopCode: RunRecord['stopCode']): ItemRead {
  const record = recordOf({
    claim: 'complete',
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    ...(stopCode === undefined ? {} : { stopCode }),
  });
  return readOf(board, board.items[0]!.id, { runs: [endedRun()], records: [{ runId: 'run-1', record }] });
}

test('Critical 3: owner-stop with a missing thread writes nothing and starts no restart', async () => {
  const w = deadCase({ stopCode: 'owner-stop' });
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [deadRead(board, 'owner-stop')], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(done.value[0]?.action, 'skipped');
});

test('Critical 3: owner-stop with an archived thread never goes to the gate either', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  thread(w, { id: 'thread-1', title: KEY, archived: true });
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [deadRead(board, 'owner-stop')], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(done.value[0]?.action, 'skipped');
});

test('Critical 3: a failed turn moved to Backlog with a missing thread starts no restart and writes nothing', async () => {
  const w = deadCase({ status: 'Backlog' });
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [deadRead(board, 'turn-failed')], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(done.value[0]?.action, 'skipped');
});

test('Critical 3: an unreadable stop reason with a missing thread writes nothing and starts no restart', async () => {
  const w = deadCase({});
  const board = await boardOf(w);
  const { gate, seen } = recorder();
  const ctx = ctxFor(w, board, [deadRead(board, undefined)], gate);

  const done = await driveScript(w, repair(ctx));

  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(done.value[0]?.action, 'skipped');
});

test('linked branches that overflow their page leave the item unknown, and nothing is written', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: [BRANCH] } })]);
  const board = await boardOf(w);
  const read = readOf(board, board.items[0]!.id);
  read.item.content.linkedBranches.totalCount = 2;

  const done = await driveScript(w, repair(ctxFor(w, board, [read])));

  assert.deepEqual(actions(done.value), [[`${REPO}#1`, 'unknown']]);
  assert.equal(done.value[0]?.detail, 'the linked branches overflow their page');
  assert.deepEqual(w.gh.writes(), []);
});
