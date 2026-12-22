import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  boardWorld,
  driveBoard,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakeItem, type FakeItemOver } from '../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  ClaimFacts,
  FieldIds,
  ItemRead,
  Op,
  PauseInfo,
  RunEnd,
  RunInfo,
  RunRecord,
  TickCtx,
} from './conductor.types.mts';
import { endedRuns, judgeEnded } from './ended.mts';
import { sweepRecords } from './reconcile.mts';
import { parseSettings } from './settings.mts';
import { TASK_WORKFLOW } from './server.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const STAMP = '2026-12-13T07:00:00.000Z';
const AGENT = 'agent-bot';
const KEY = `${REPO}#${ISSUE} attempt 1`;
const NOW = new Date(STAMP);
const BLOCKED = 'blocked';

function connection<T>(nodes: T[]): { totalCount: number; nodes: T[] } {
  return { totalCount: nodes.length, nodes };
}

/** What a test replaces of the claimed item; the rest is an established attempt-1 claim in Run phase plan. */
interface ItemOver {
  state?: 'OPEN' | 'CLOSED';
  status?: string | null;
  attempt?: number | null;
  runPhase?: string | null;
  runThread?: string | null;
  labels?: string[];
  assignees?: string[];
}

/** One issue item of the board, claimed and assigned by default. */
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
      body: '<!-- task: o/rfc/1 -->\nGoal: greet.',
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

/** One run of the item as the board's run list reports it; attempt 1 and finished, unless `over` says otherwise. */
function run(over: Partial<RunInfo> = {}): RunInfo {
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

/** A run record of the item; an established attempt-1 claim that ended stopped, unless `over` says otherwise. */
function record(over: Partial<RunRecord> = {}): RunRecord {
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
    outcome: 'stopped',
    ...over,
  };
}

/** The item read: the row-4 read of an ended run of the current claim, unless `over` says otherwise. */
function read(over: Partial<ItemRead> = {}): ItemRead {
  const rec = record();
  return {
    item: item(),
    comments: [],
    labelEvents: [],
    runs: [run()],
    records: [{ runId: 'run-1', record: rec }],
    thread: null,
    agent: AGENT,
    restartDecisions: [],
    ...over,
  };
}

/** The pause facts of a run whose last failed attempt was `minutes` ago. */
function pause(minutes: number, over: Partial<PauseInfo> = {}): PauseInfo {
  return {
    pauses: 3,
    resumesAt: null,
    failedAt: new Date(NOW.getTime() - minutes * 60 * 1000).toISOString(),
    ...over,
  };
}

const verdictOf = (over: Partial<ItemRead> = {}, now: Date = NOW): string => judgeEnded(read(over), now);

test('an ended completed run is settled', () => {
  assert.equal(verdictOf({ records: [{ runId: 'run-1', record: record({ outcome: 'completed' }) }] }), 'settle');
});

test('a closed issue is settled before its stop code', () => {
  assert.equal(
    verdictOf({
      item: item({ state: 'CLOSED' }),
      records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
    }),
    'settle',
  );
});

test('an item the owner moved to Backlog follows the release rules and is never restarted', () => {
  assert.equal(
    verdictOf({
      item: item({ status: 'Backlog' }),
      records: [{ runId: 'run-1', record: record({ stopCode: 'guard' }) }],
    }),
    'release',
  );
});

test('an unassigned item follows the release rules, whatever its stop code', () => {
  assert.equal(
    verdictOf({
      item: item({ assignees: [] }),
      records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
    }),
    'release',
  );
});

test('a cancelled run is judged by its recorded purpose', () => {
  const cancelled = (over: Partial<RunRecord>) =>
    verdictOf({ records: [{ runId: 'run-1', record: record({ outcome: 'cancelled', ...over }) }] });
  assert.equal(cancelled({ cancelPurpose: 'released' }), 'leftover');
  assert.equal(cancelled({ cancelPurpose: 'restart' }), 'nothing');
  assert.equal(cancelled({ cancelPurpose: 'stopped' }), 'nothing');
  assert.equal(cancelled({ cancelPurpose: 'settled' }), 'nothing');
});

test("the owner's cancel explains the claim", () => {
  assert.equal(
    verdictOf({
      records: [{ runId: 'run-1', record: record({ outcome: 'cancelled', ownerCancel: true }) }],
    }),
    'explained',
  );
});

test('a stopped run whose reason is unreadable gets the notice only', () => {
  assert.equal(verdictOf(), 'notice-only');
  assert.equal(
    verdictOf({ records: [{ runId: 'run-1', record: record({ stopCode: 'unknown-code' as never }) }] }),
    'notice-only',
  );
});

test("the owner's own stop and a takeover are explained", () => {
  assert.equal(verdictOf({ records: [{ runId: 'run-1', record: record({ stopCode: 'owner-stop' }) }] }), 'explained');
  assert.equal(verdictOf({ records: [{ runId: 'run-1', record: record({ stopCode: 'takeover' }) }] }), 'explained');
});

test('a failed turn goes to the restart gate at once', () => {
  assert.equal(verdictOf({ records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }] }), 'gate');
});

test('a failed turn, then moved to Backlog: no restart starts', () => {
  assert.equal(
    verdictOf({
      item: item({ status: 'Backlog' }),
      records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
    }),
    'release',
  );
});

test('a stopped thread, a withdrawn question, a failed switch, a closed pull request and a failed check are judged like an idle thread', () => {
  for (const code of ['thread-stopped', 'question-withdrawn', 'switch-failed', 'check-failed', 'guard'] as const) {
    assert.equal(verdictOf({ records: [{ runId: 'run-1', record: record({ stopCode: code }) }] }), 'stuck', code);
  }
});

test('a stop in Run phase care is not restarted, since Stuck judges plan and implement only', () => {
  assert.equal(
    verdictOf({
      item: item({ runPhase: 'care' }),
      records: [{ runId: 'run-1', record: record({ stopCode: 'pr-closed' }) }],
    }),
    'nothing',
  );
});

test('a blocked item starts no automatic restart', () => {
  assert.equal(
    verdictOf({
      item: item({ labels: [BLOCKED] }),
      records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
    }),
    'nothing',
  );
});

test('a run cancelled before its first claim write writes nothing', () => {
  assert.equal(
    verdictOf({
      records: [
        {
          runId: 'run-1',
          record: record({ outcome: 'stopped', stopCode: 'before-claim', claim: 'none', acquired: [] }),
        },
      ],
    }),
    'nothing',
  );
});

test('a stopped run with a partial claim is left to the leftover release', () => {
  assert.equal(
    verdictOf({ records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed', claim: 'partial' }) }] }),
    'leftover',
  );
});

test('an ended run of an earlier attempt decides nothing', () => {
  assert.equal(verdictOf({ item: item({ attempt: 2 }) }), 'nothing');
});

test('an open run is not judged by the ended rules', () => {
  assert.equal(verdictOf({ runs: [run({ status: 'running' })] }), 'nothing');
});

/** A paused run of the current claim, by its pause facts and the record it left. */
function paused(
  over: Partial<RunRecord> = {},
  info: Partial<PauseInfo> | null = {},
  runOver: Partial<RunInfo> = {},
): Partial<ItemRead> {
  return {
    runs: [run({ status: 'paused', detail: 'claim-branch: the branch could not be created', ...runOver })],
    records: [{ runId: 'run-1', record: record({ outcome: undefined, ...over }) }],
    ...(info === null ? {} : { pause: pause(61, info) }),
  };
}

test('a paused run is noticed and left alone before the pause limit', () => {
  assert.equal(verdictOf({ ...paused({ claim: 'complete' }), pause: pause(30) }), 'nothing');
  assert.equal(verdictOf({ ...paused({ claim: 'partial', acquired: ['assign'] }), pause: pause(1) }), 'nothing');
});

test('a paused run with a retry left is never dead', () => {
  assert.equal(verdictOf({ ...paused({ claim: 'complete' }), pause: pause(61, { resumesAt: STAMP }) }), 'nothing');
});

test('Paused past the limit with the claim established: the item is dead with reason error', () => {
  assert.equal(verdictOf(paused({ claim: 'complete' })), 'gate');
});

test('Paused between two claim writes: the tick releases the claim', () => {
  assert.equal(verdictOf(paused({ claim: 'partial', acquired: ['assign'] })), 'release');
});

test('a paused run before its first claim write is released too', () => {
  assert.equal(verdictOf(paused({ claim: 'none', acquired: [] })), 'release');
});

test('a pause the engine does not report a failure time for is never counted', () => {
  assert.equal(verdictOf(paused({ claim: 'complete' }, null)), 'nothing');
});

test('a pause from Workflows switched off is never counted as dead', () => {
  assert.equal(
    verdictOf(paused({ claim: 'complete' }, {}, { detail: 'Workflows are switched off, so every run paused' })),
    'nothing',
  );
});

// ---- endedRuns: the notice and the dispatch ----

/** A board this server conducts, whose board thread is `thread-a`. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README.replace(
    'model.switch: claudeAgent/claude-haiku-5-5#low',
    'model.switch: claudeAgent/claude-haiku-5-5#low\nboardThread: thread-a',
  );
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

/** A run of the item in the world's run list, stopped unless `over` says otherwise. */
function runIn(w: BoardWorld, over: Partial<FakeRun> = {}): FakeRun {
  const stored: FakeRun = {
    id: 'run-1',
    workflow: TASK_WORKFLOW,
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status: 'stopped',
    tags: [BOARD],
    startedAt: READY,
    end: { outcome: 'stopped', reason: 'the turn failed' },
    ...over,
  };
  w.runs.set(stored.id, stored);
  return stored;
}

/** The board a world reads, after its items were seeded. */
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

/** The tick's `ctx` over the one board read and its reads, with `gate` as the restart gate. */
function ctxFor(
  w: BoardWorld,
  board: BoardRead,
  reads: ItemRead[],
  gate = noGate,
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

/** A restart gate that writes nothing. */
const noGate: TickCtx['gate'] = function* (): Generator<Op, void, unknown> {};

/** A gate that records what it was handed. */
function recorder(): { gate: TickCtx['gate']; seen: string[] } {
  const seen: string[] = [];
  const gate: TickCtx['gate'] = function* (taken: BoardItem): Generator<Op, void, unknown> {
    seen.push(taken.id);
    if (taken.id === '') yield { op: 'sleep', name: 'never', duration: '0 seconds' };
  };
  return { gate, seen };
}

/** Drives one phase of the world as a script and answers what it returned. */
async function driven<T>(w: BoardWorld, gen: Generator<Op, T, unknown>): Promise<T> {
  const board = await driveBoard(w, [() => gen as unknown as Generator<Op, RunEnd, unknown>]);
  return board.scripts[0]?.end as unknown as T;
}

/** The board thread the notices reach. */
function withThread(w: BoardWorld): void {
  w.threads.set('thread-a', fakeThread({ id: 'thread-a' }));
}

test('a failed turn sends one notice and reaches the restart gate', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w);
  const { gate, seen } = recorder();
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /Reason: stopped\./);
  assert.deepEqual(seen, [board.items[0]!.id]);
  assert.deepEqual(w.gh.writes(), []);
});

test('the stopped notice is not sent after the board stopped naming this server', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w);
  const board = await boardOf(w);
  w.state.hooks = { 'readme-node': (s) => (s.readme = README.replace('server:env-1', 'server:env-2')) };
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], recorder().gate)));

  assert.deepEqual(w.sent, []);
  assert.equal(w.store.values.get('project-conductor/notice/run-1'), undefined);
});

test('the stopped notice is not sent when the run started running again', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'running', end: null });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], recorder().gate)));

  assert.deepEqual(w.sent, []);
});

test('a paused run sends the paused notice once and writes nothing else before the limit', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'paused', detail: 'claim-branch: the branch could not be created', end: null });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: 'claim-branch: the branch could not be created' })],
    records: [{ runId: 'run-1', record: record({ outcome: undefined, claim: 'complete' }) }],
    pause: pause(30),
  });
  const { gate, seen } = recorder();

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /Reason: paused\./);
  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('a takeover comment protects the item: no notice and no restart', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w);
  const { gate, seen } = recorder();
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
    comments: [
      { id: 101, author: AGENT, body: 'Taken over by the owner.\nAttempt: 1.\nRun: run-1.', createdAt: READY },
    ],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.deepEqual(seen, []);
  assert.deepEqual(w.sent, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('attempts used up: the dead item is noticed as attempts used up and stopped by the gate', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 1');
  withThread(w);
  seed(w, [claimed()]);
  runIn(w);
  const { gate, seen } = recorder();
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.deepEqual(seen, [board.items[0]!.id]);
  assert.deepEqual(
    w.sent.map((s) => /Reason: (\S+)\./.exec(s.text)?.[1]),
    ['stopped', 'attempts-used-up'],
  );
});

test('the paused notice is not sent after the board stopped naming this server', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'paused', detail: 'claim-branch: the branch could not be created', end: null });
  const board = await boardOf(w);
  w.state.hooks = { 'readme-node': (s) => (s.readme = README.replace('server:env-1', 'server:env-2')) };
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: 'claim-branch: the branch could not be created' })],
    records: [{ runId: 'run-1', record: record({ outcome: undefined, claim: 'complete' }) }],
    pause: pause(30),
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.deepEqual(w.sent, []);
  assert.equal(w.store.values.get('project-conductor/notice/run-1'), undefined);
});

test('the attempts-used-up notice is not sent when the run moved on', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 1');
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'running', end: null });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], recorder().gate)));

  assert.deepEqual(w.sent, []);
});

// ---- the release, the settle dispatch and the paused cancel (Critical 1, Important 1, 5, 6, 10, 11) ----

/** A record whose claim is established and whose release has already begun, with the fields the release clears. */
function begunRecord(over: Partial<RunRecord> = {}): RunRecord {
  return record({
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'turn-failed',
    release: {
      baseline: {
        snapshot: {
          assignees: [AGENT],
          status: 'In progress',
          statusStamp: READY,
          attempt: 1,
          runPhase: 'plan',
          runThread: null,
          branches: [],
        },
        acquired: ['assign', 'status', 'attempt', 'phase'],
      },
      writes: ['r2', 'r3', 'r4a', 'r4b', 'r6'],
      entries: [],
      stamp: null,
    },
    ...over,
  });
}

/** The claim fields the release's own facts must match, built from the board of the world. */
function factsOfBoard(board: BoardRead): ClaimFacts {
  const item = board.items[0]!;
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
    branch: 'feat/1-greet',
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

test('Critical 1: a cancel whose end is not confirmed releases nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { runPhase: { name: 'plan' } } })]);
  const open = runIn(w, {
    status: 'paused',
    detail: 'claim-branch: the branch could not be created',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  w.failures.add('cancel-late');
  const board = await boardOf(w);
  const record1 = record({
    outcome: undefined,
    claim: 'partial',
    acquired: ['assign', 'status'],
    facts: factsOfBoard(board),
  });
  w.store.values.set('project-conductor/run/run-1', record1);
  const read1 = readOf(board, {
    runs: [run({ id: 'run-1', status: 'paused', detail: open.detail })],
    records: [{ runId: 'run-1', record: record1 }],
    pause: pause(61),
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  // The cancel reached the run, but the run has not ended: no field is released and no progress is stored.
  assert.equal(open.status, 'paused');
  assert.deepEqual(w.gh.writes(), []);
  assert.equal((w.store.values.get('project-conductor/run/run-1') as RunRecord).release, undefined);
});

test('Important 5: a begun release is resumed before the stop code decides', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runThread: null } })]);
  runIn(w, { status: 'stopped' });
  const board = await boardOf(w);
  const record1 = begunRecord({ facts: factsOfBoard(board) });
  w.store.values.set('project-conductor/run/run-1', record1);
  w.state.now = '2026-12-13T07:00:02Z';
  const read1 = readOf(board, { runs: [run({ status: 'stopped' })], records: [{ runId: 'run-1', record: record1 }] });
  const { gate, seen } = recorder();

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  // The begun release goes on: its Status is cleared and renewed, and the dead item reaches no gate.
  assert.deepEqual(seen, []);
  assert.ok(w.gh.writes().length > 0, 'the release wrote nothing');
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.equal((w.store.values.get('project-conductor/run/run-1') as RunRecord).release?.done, 'released');
});

test('Important 6: a paused cancel is not issued once the run resumed', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] } })]);
  runIn(w, {
    status: 'running',
    detail: undefined,
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  const board = await boardOf(w);
  const record1 = record({ outcome: undefined, claim: 'partial', acquired: ['assign'], facts: factsOfBoard(board) });
  w.store.values.set('project-conductor/run/run-1', record1);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: 'claim-branch: the branch could not be created' })],
    records: [{ runId: 'run-1', record: record1 }],
    pause: pause(61),
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.equal(w.store.values.get('project-conductor/cancel/run-1'), undefined);
  assert.equal(w.runs.get('run-1')?.status, 'running');
});

test('Important 6: a paused run with no record is still cancelled with released', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { assignees: [] },
      fields: { status: { name: 'Ready', updatedAt: READY }, attempt: null, runPhase: null },
    }),
  ]);
  const open = runIn(w, {
    status: 'paused',
    detail: 'claim-assign: the agent could not be assigned',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: open.detail })],
    records: [],
    pause: pause(61),
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.deepEqual(w.store.values.get('project-conductor/cancel/run-1'), { purpose: 'released', nonce: 'nonce-1' });
  assert.equal(open.status, 'cancelled');
  assert.deepEqual(w.gh.writes(), []);
});

test('Important 10: a stopped run with no record still gets its notice only', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'stopped' });
  const board = await boardOf(w);
  const read1 = readOf(board, { runs: [run({ status: 'stopped' })], records: [] });
  const { gate, seen } = recorder();

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /Reason: stopped\./);
  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('Important 11: a guard stop\u2019s notice names the fact that differed', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'stopped' });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [
      {
        runId: 'run-1',
        record: record({ stopCode: 'guard', stopReason: 'Run thread thread-1 is titled something else' }),
      },
    ],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /Run thread thread-1 is titled something else/);
});

test('Important 15: a stopped thread whose blocked label is gone and whose Stuck verdict is dead reaches the gate', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'stopped' });
  const { gate, seen } = recorder();
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'thread-stopped' }) }],
    labelEvents: [{ actor: 'o', label: BLOCKED, action: 'unlabeled', createdAt: '2026-12-13T08:00:00Z' }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate, () => 'dead')));

  assert.deepEqual(seen, [board.items[0]!.id]);
});

test('Important 15: the paused notice is not sent once the run started running again', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'running', end: null });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: 'claim-branch: the branch could not be created' })],
    records: [{ runId: 'run-1', record: record({ outcome: undefined, claim: 'complete' }) }],
    pause: pause(30),
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.deepEqual(w.sent, []);
});

test('Important 15: the attempts-used-up notice is not sent after a board rename', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 1');
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { status: 'stopped' });
  const board = await boardOf(w);
  w.state.hooks = { 'readme-node': (s) => (s.readme = README.replace('server:env-1', 'server:env-2')) };
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], recorder().gate)));

  assert.deepEqual(w.sent, []);
});

// ---- the re-review's remaining boundaries (Important 5, 6, 10, 15) ----

test('Important 5: a begun release whose Attempt was cleared resumes from the authoritative record', async () => {
  const w = world();
  // `r3` cleared the Attempt: the item has none, while the record is attempt 2 with its release begun.
  seed(w, [
    claimed(ISSUE, {
      fields: { status: { name: 'In progress', updatedAt: READY }, attempt: null, runPhase: null, runThread: null },
    }),
  ]);
  const open = runIn(w, { status: 'stopped', endedAt: READY });
  open.title = `${REPO}#${ISSUE} attempt 2`;
  w.state.now = '2026-12-13T07:00:02Z';
  const board = await boardOf(w);
  const record1 = record({
    attempt: 2,
    facts: { ...factsOfBoard(board), attempt: 2 } as never,
    claim: 'complete',
    outcome: 'stopped',
    stopCode: 'guard',
    release: {
      baseline: {
        snapshot: {
          assignees: [AGENT],
          status: 'In progress',
          statusStamp: READY,
          attempt: null,
          runPhase: null,
          runThread: null,
          branches: [],
        },
        acquired: ['status'],
      },
      writes: ['r4a', 'r4b'],
      entries: [],
      stamp: null,
    },
  });
  w.store.values.set('project-conductor/run/run-1', record1);
  const read1 = readOf(board, { runs: [run({ status: 'stopped' })], records: [{ runId: 'run-1', record: record1 }] });
  const { gate, seen } = recorder();

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.deepEqual(seen, []);
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.equal((w.store.values.get('project-conductor/run/run-1') as RunRecord).release?.done, 'released');
});

test('Important 6: a paused cancel is refused once the claim is established', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] } })]);
  const open = runIn(w, {
    status: 'paused',
    detail: 'claim-branch: the branch could not be created',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: open.detail })],
    records: [{ runId: 'run-1', record: record({ outcome: undefined, claim: 'partial', acquired: ['assign'] }) }],
    pause: pause(61),
  });
  // The run established its claim between the tick's read and the cancel: the gate's, never a `released` cancel.
  w.store.values.set('project-conductor/run/run-1', record({ outcome: undefined, claim: 'complete' }));

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.equal(w.store.values.get('project-conductor/cancel/run-1'), undefined);
  assert.equal(open.status, 'paused');
});

test('Important 10: a stopped recordless run is not masked by a completed or skipped one', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w, { id: 'run-done', status: 'completed', endedAt: READY });
  runIn(w, { id: 'run-skip', status: 'skipped', endedAt: READY });
  runIn(w, { id: 'run-stop', status: 'stopped', endedAt: READY });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [
      run({ id: 'run-done', status: 'completed' }),
      run({ id: 'run-skip', status: 'skipped' }),
      run({ id: 'run-stop', status: 'stopped' }),
    ],
    records: [],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.equal(w.sent.length, 1);
  assert.deepEqual(w.store.values.get('project-conductor/notice/run-stop'), ['run-stop/stopped']);
});

test('Important 15: a paused partial claim is cancelled, then the release removes the assignment and renews Ready', async () => {
  const w = world();
  w.state.now = '2026-12-13T07:00:02Z';
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'plan' }, runThread: null } })]);
  const open = runIn(w, {
    status: 'paused',
    detail: 'claim-assign: the agent could not be assigned',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  const board = await boardOf(w);
  const facts = factsOfBoard(board);
  const acquired = ['assign', 'status', 'attempt', 'phase'];
  const record1 = record({ outcome: undefined, claim: 'partial', acquired, facts });
  w.store.values.set('project-conductor/run/run-1', record1);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: open.detail })],
    records: [{ runId: 'run-1', record: record1 }],
    pause: pause(61),
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  // The cancel is `released` and the leftover release finishes the partial claim in the same tick.
  assert.equal(open.status, 'cancelled');
  assert.deepEqual(w.store.values.get('project-conductor/cancel/run-1'), { purpose: 'released', nonce: 'nonce-1' });
  assert.deepEqual(w.state.item.issue.assignees, []);
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.notEqual(w.state.item.fields.status?.updatedAt, READY);
  assert.equal((w.store.values.get('project-conductor/run/run-1') as RunRecord).release?.done, 'released');
});

test('Important 6: a failed record read authorizes no paused cancellation', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [] }, fields: { runThread: null } })]);
  const open = runIn(w, {
    status: 'paused',
    detail: 'claim-assign: the agent could not be assigned',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  const board = await boardOf(w);
  const record1 = record({ outcome: undefined, claim: 'partial', acquired: ['assign'], facts: factsOfBoard(board) });
  // The stored record cannot be used (it names no repository): the claim may be anything, so nothing is cancelled.
  w.store.values.set('project-conductor/run/run-1', { board: BOARD });
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: open.detail })],
    records: [{ runId: 'run-1', record: record1 }],
    pause: pause(61),
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  assert.equal(w.store.values.get('project-conductor/cancel/run-1'), undefined);
  assert.equal(open.status, 'paused');
});

test('Stop older than a week: the claim still on the board is not announced twice', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed()]);
  runIn(w);
  // The stop's notice was sent when it happened; eight days later the item still holds the claim.
  w.deps.now = () => new Date('2026-12-21T07:00:00.000Z');
  w.store.values.set('project-conductor/notice/run-1', ['run-1/stopped']);
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record({ stopCode: 'turn-failed' }) }],
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], recorder().gate)));

  assert.deepEqual(w.sent, []);
});

test('Minor 1: a swept closed task record never sends a second stopped notice with an unreadable reason', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed(ISSUE, { issue: { state: 'CLOSED', closedAt: '2026-12-13T06:50:00.000Z' } })]);
  runIn(w, { status: 'stopped' });
  const board = await boardOf(w);
  const record1 = record({
    claim: 'complete',
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    outcome: 'stopped',
    stopCode: 'turn-failed',
  });
  const settled = { id: 'thread-1', settled: true, archived: false } as never;
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [{ runId: 'run-1', record: record1 }],
    thread: settled,
  });

  await driven(w, endedRuns(ctxFor(w, board, [read1], recorder().gate)));
  assert.equal(w.sent.length, 1);
  await driven(w, sweepRecords(ctxFor(w, board, [read1])));
  assert.equal(w.store.values.get('project-conductor/run/run-1'), undefined);
  assert.equal(w.store.values.get('project-conductor/notice/run-1'), undefined);

  const read2 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [],
    thread: settled,
  });
  await driven(w, endedRuns(ctxFor(w, board, [read2], recorder().gate)));
  assert.equal(w.sent.length, 1);
});

test('Unknown reason: an open item whose Attempt is empty and whose stopped run has no record still sends one notice', async () => {
  const w = world();
  withThread(w);
  seed(w, [claimed(ISSUE, { fields: { attempt: null } })]);
  runIn(w, { status: 'stopped' });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [],
  });
  const { gate, seen } = recorder();

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /Reason: stopped\./);
  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('Round 3 low: an open item released and swept with empty Attempt sends no stopped notice', async () => {
  const w = world();
  withThread(w);
  seed(w, [
    claimed(ISSUE, {
      issue: { assignees: [] },
      fields: {
        status: { name: 'Ready', updatedAt: STAMP },
        attempt: null,
        runPhase: null,
        runThread: { text: '' },
      },
    }),
  ]);
  runIn(w, { status: 'stopped' });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'stopped' })],
    records: [],
  });
  const { gate, seen } = recorder();

  await driven(w, endedRuns(ctxFor(w, board, [read1], gate)));

  assert.deepEqual(w.sent, []);
  assert.deepEqual(seen, []);
  assert.deepEqual(w.gh.writes(), []);
});

test('Head review 3: a failed reread after a released cancel leaves the partial record and the next tick releases its claim', async () => {
  const w = world();
  w.state.now = '2026-12-13T07:00:02Z';
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'plan' }, runThread: null } })]);
  const open = runIn(w, {
    status: 'paused',
    detail: 'claim-branch: the branch could not be created',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  const board = await boardOf(w);
  const facts = factsOfBoard(board);
  const acquired = ['assign', 'status', 'attempt', 'phase'];
  const record1 = record({ outcome: undefined, claim: 'partial', acquired, facts });
  w.store.values.set('project-conductor/run/run-1', record1);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: open.detail })],
    records: [{ runId: 'run-1', record: record1 }],
    pause: pause(61),
  });
  let rereads = 0;
  w.state.hooks = {
    reread: () => {
      rereads += 1;
      if (rereads === 3) throw new Error('GitHub unavailable');
    },
  };

  await driven(w, endedRuns(ctxFor(w, board, [read1])));

  // The cancel happened, but the failed reread wrote nothing: the partial record and claim are unchanged.
  assert.equal(open.status, 'cancelled');
  assert.equal(rereads, 3);
  assert.deepEqual(w.store.values.get('project-conductor/run/run-1'), record1);
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  assert.equal(w.state.item.fields.status?.name, 'In progress');

  // The next tick sees the cancelled run and its intact partial record: the leftover release finishes the claim.
  w.state.hooks = {};
  const read2 = readOf(board, {
    runs: [run({ status: 'cancelled' })],
    records: [{ runId: 'run-1', record: record1 }],
  });
  await driven(w, endedRuns(ctxFor(w, board, [read2])));

  assert.deepEqual(w.state.item.issue.assignees, []);
  assert.equal(w.state.item.fields.status?.name, 'Ready');
  assert.notEqual(w.state.item.fields.status?.updatedAt, READY);
  assert.equal((w.store.values.get('project-conductor/run/run-1') as RunRecord).release?.done, 'released');
});

test('Head review 3 minor: a failed minimal record write is reported as a note', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { assignees: [] },
      fields: { status: { name: 'Ready', updatedAt: READY }, attempt: null, runPhase: null },
    }),
  ]);
  const open = runIn(w, {
    status: 'paused',
    detail: 'claim-assign: the agent could not be assigned',
    end: null,
    pauses: 3,
    resumesAt: null,
    updatedAt: pause(61).failedAt,
  });
  const board = await boardOf(w);
  const read1 = readOf(board, {
    runs: [run({ status: 'paused', detail: open.detail })],
    records: [],
    pause: pause(61),
  });
  const update = w.store.update;
  w.store.update = async (key, fn) =>
    key === 'project-conductor/run/run-1' ? { failed: 'store down' } : update(key, fn);
  const ctx = ctxFor(w, board, [read1]);
  ctx.notes = [];

  await driven(w, endedRuns(ctx));

  assert.equal(open.status, 'cancelled');
  assert.equal(w.store.values.get('project-conductor/run/run-1'), undefined);
  assert.match(ctx.notes.join('\n'), /minimal record could not be written: store down/);
});
