import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardWorld,
  driveBoard,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakeItem, type FakeItemOver } from '../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import { classify } from './classify.mts';
import type { BoardItem, BoardRead, ItemRead, Op, RunEnd, RunRecord, ThreadShow, TickCtx } from './conductor.types.mts';
import { parseSettings } from './settings.mts';
import { TASK_WORKFLOW } from './server.mts';
import { restart, restartGate, stuckAndRestart } from './restart.mts';
import { judgeStuck } from './stuck.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const STAMP = '2026-12-13T07:00:00.000Z';
const AGENT = 'agent-bot';
const KEY = `${REPO}#${ISSUE} attempt 1`;
const BLOCKED = 'blocked';
const PROJECT = 'project-conductor/project/';
const KEEPER = 'project-conductor/keeper';
const RESTART_HEAD = 'Run restarted by the conductor.';
const DONE_HEAD = 'Run restart complete.';

/** A board this server conducts, with a verified keeper folder and project entry. */
function world(over: { maxParallel?: number; boardThread?: string } = {}): BoardWorld {
  const w = boardWorld();
  const lines = ['conductor: server:env-1', 'model.plan: claudeAgent/claude-opus-5-5#high'];
  lines.push('model.implement: claudeAgent/claude-opus-5-5#high', 'model.switch: claudeAgent/claude-haiku-5-5#low');
  if (over.boardThread !== undefined) lines.push(`boardThread: ${over.boardThread}`);
  if (over.maxParallel !== undefined) lines.push(`maxParallel: ${over.maxParallel}`);
  w.state.readme = `<!-- project-conductor -->\n\`\`\`text\n${lines.join('\n')}\n\`\`\``;
  w.store.values.set(KEEPER, { folder: '/keeper' });
  w.store.values.set(`${PROJECT}${REPO}`, { folder: '/work/r' });
  return w;
}

/** One claimed issue in Run phase implement, assigned to the agent, naming `thread-1`. */
function claimed(n = ISSUE, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: { author: 'o', body: `<!-- task: o/rfc/${n} -->`, assignees: [AGENT], ...over.issue },
    fields: {
      status: { name: 'In progress', updatedAt: READY },
      attempt: { number: 1 },
      runPhase: { name: 'implement' },
      runThread: { text: 'thread-1' },
      ...over.fields,
    },
  });
}

function seed(w: BoardWorld, items: FakeItem[]): void {
  w.state.boards[0]!.items = items;
  w.state.item = items[0]!;
}

/** A run of the item, stopped unless `over` says otherwise. */
function runIn(w: BoardWorld, over: Partial<FakeRun> = {}): FakeRun {
  const stored: FakeRun = {
    id: 'run-1',
    workflow: TASK_WORKFLOW,
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status: 'stopped',
    tags: [BOARD],
    startedAt: '2026-12-13T05:00:00.000Z',
    end: { outcome: 'stopped', reason: 'the turn failed' },
    ...over,
  };
  w.runs.set(stored.id, stored);
  return stored;
}

/** A thread of the world; idle and live unless `over` says otherwise. */
function threadIn(w: BoardWorld, id: string, title: string, over = {}): void {
  w.threads.set(id, fakeThread({ id, title, branch: 'feat/1-task', ...over }));
}

/** The thread as `t3 thread show` reports it, for a tick read the test builds itself. */
function showOf(w: BoardWorld, id: string): ThreadShow {
  const t = w.threads.get(id)!;
  return {
    id: t.id,
    title: t.title,
    branch: t.branch,
    archived: t.archived,
    settled: t.settled,
    status: t.status,
    worktreePath: t.worktreePath,
    projectId: t.projectId,
    providerInstanceId: t.providerInstanceId,
    model: t.model,
    activeRunId: t.activeRunId,
    pendingBackgroundTasks: t.pendingBackgroundTasks ?? 0,
    pendingRequestCount: t.pendingRequestCount ?? 0,
    messages: [],
  };
}

/** An agent script that runs `onCall` on every keeper turn and reports success. */
function keeperScript(w: BoardWorld, calls: string[], onCall: (name: string) => void = () => {}): void {
  w.answers.agent = new Proxy({} as Record<string, never>, {
    get: (_target, name) => {
      const text = String(name);
      calls.push(text);
      onCall(text);
      return { outcome: 'done', value: { done: true } };
    },
    has: () => true,
  }) as never;
}

const boardOf = (w: BoardWorld): Promise<BoardRead> => readBoardItems(w.deps, BOARD);

/** A gate that does nothing, for a phase whose own items never reach it. */
function* quietGate(item: BoardItem): Generator<Op, void, unknown> {
  if (item.id === '') yield { op: 'sleep', name: 'never', duration: '0 seconds' };
}

/** A gate that records the item it was handed and writes nothing. */
function* recordGate(item: BoardItem, seen: string[]): Generator<Op, void, unknown> {
  seen.push(item.id);
  if (item.id === '') yield { op: 'sleep', name: 'never', duration: '0 seconds' };
}

/** The tick's `ctx` over one board read and its item reads. */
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
    gate: (item) => quietGate(item),
    stuck: (item) => {
      const found = reads.find((entry) => entry.item.id === item.id);
      return found === undefined ? 'unknown' : judgeStuck(found, w.deps.now());
    },
    reports: [],
    notes: [],
  };
}

/** The item read of the board's first item, with the runs and comments the tick read. */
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

/** Drives one phase of the world as a script and answers its value. */
async function driven<T>(w: BoardWorld, gen: Generator<Op, T, unknown>): Promise<T> {
  const board = await driveBoard(w, [() => gen as unknown as Generator<Op, RunEnd, unknown>]);
  return board.scripts[0]?.end as unknown as T;
}

/** Drives one phase and answers its value with the ops it made, for a test that reads a start's payload. */
async function drivenWith<T>(w: BoardWorld, gen: Generator<Op, T, unknown>): Promise<{ value: T; ops: Op[] }> {
  const board = await driveBoard(w, [() => gen as unknown as Generator<Op, RunEnd, unknown>]);
  return { value: board.scripts[0]?.end as unknown as T, ops: board.scripts[0]?.ops ?? [] };
}

/** The one start op of a drive, with its key and payload. */
function startOp(ops: Op[]): { key: string; payload: Record<string, unknown> } {
  const found = ops.find((op) => op.op === 'start');
  assert.ok(found !== undefined, 'no run was started');
  const start = found as Extract<Op, { op: 'start' }>;
  return { key: start.key, payload: start.payload as Record<string, unknown> };
}

/** The agent comments now on the issue. */
const commentsOf = (w: BoardWorld): { id: number; body: string }[] => w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];

/** The restart run the world started, if any. */
function restartedRun(w: BoardWorld): FakeRun | undefined {
  return [...w.runs.values()].find((run) => run.key.includes(' restart '));
}

// ---- the gate and a fresh restart ----

test('Automatic restart: a dead thread in implement makes steps 1 to 10 and starts the restart run', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const calls: string[] = [];
  keeperScript(w, calls, () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const read1 = readOf(board, { runs: [], thread: showOf(w, 'thread-1') });
  const ctx = ctxFor(w, board, [read1]);

  const { value: report, ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  // The label and the restart comment, the claim reset, and the run started with the resume phase.
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const comment = commentsOf(w)[0]!;
  assert.equal(comment.body, `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: error`);
  assert.equal(w.state.item.fields.attempt?.number, 2);
  assert.equal(w.state.item.fields.runPhase?.name, 'implement');
  assert.equal(w.state.item.fields.runThread, null);
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  assert.equal(w.threads.get('thread-1')?.archived, true);
  const started = startOp(ops);
  assert.equal(started.key, `${REPO}#${ISSUE} attempt 2 restart ${comment.id} try 1`);
  assert.deepEqual(started.payload, {
    board: BOARD,
    repo: REPO,
    issue: ISSUE,
    attempt: 2,
    project: '/work/r',
    resume: 'implement',
    restart: comment.id,
    branch: 'feat/1-task-1',
    admittedBy: 'run-1',
  });
  void report;
  assert.deepEqual(
    ctx.reports?.map((entry) => entry.outcome),
    ['restarted'],
  );
});

test('the restart’s ten steps are each their own guarded step', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  const names = w.cos.get('script-1')?.names ?? [];
  for (const step of [1, 2]) {
    const name = `restart ${REPO}#${ISSUE} attempt 2 step${step}`;
    assert.ok(names.includes(name), `${name} is not a step of its own: ${names.join(', ')}`);
  }
  for (const step of [4, 5, 6, 7, 8, 9, 10]) {
    const name = `restart ${REPO}#${ISSUE} attempt 2 again step${step}`;
    assert.ok(names.includes(name), `${name} is not a step of its own: ${names.join(', ')}`);
  }
  // Step 3's own parts: the old thread read, its worktree found and its archive, each a step of its own.
  assert.ok(names.includes(`restart ${REPO}#${ISSUE} attempt 2 again old-thread`), names.join(', '));
  assert.ok(names.includes(`restart ${REPO}#${ISSUE} attempt 2 again worktrees`), names.join(', '));
  assert.ok(names.includes('organize archive thread-1 turn'), names.join(', '));
});

test('Once per attempt: a dead attempt 2 with maxAttempts 2 is stopped, and starts no run', async () => {
  const w = world({ maxParallel: 1 });
  w.state.readme = w.state.readme.replace(
    'model.switch: claudeAgent/claude-haiku-5-5#low',
    'model.switch: claudeAgent/claude-haiku-5-5#low\nmaxAttempts: 2',
  );
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } } })]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  runIn(w, { key: `${REPO}#${ISSUE} attempt 2 ready ${READY}`, title: `${REPO}#${ISSUE} attempt 2` });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-2') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(restartedRun(w), undefined);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const stop = commentsOf(w).at(-1)!;
  assert.match(stop.body, /^Run stopped by the conductor\.\nStep: Restart\.\nReason: attempts used up: 2 of 2/);
});

test('the restart gap: no keeper folder reports the item and writes nothing', async () => {
  const w = world();
  w.store.values.delete(KEEPER);
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 1);
  assert.equal(ctx.reports?.[0]?.outcome, 'reported');
  assert.match(ctx.reports?.[0]?.reason ?? '', /no keeper project/);
});

test('the restart gap keeps the attempts-used-up stop: step 5 comes before step 7', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace(
    'model.switch: claudeAgent/claude-haiku-5-5#low',
    'model.switch: claudeAgent/claude-haiku-5-5#low\nmaxAttempts: 1',
  );
  w.store.values.delete(KEEPER);
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  const stop = commentsOf(w).at(-1)!;
  assert.match(stop.body, /Step: Restart\.\nReason: attempts used up: 1 of 1/);
  assert.equal(restartedRun(w), undefined);
});

test('a claimed planning item is reported as skipped by Stuck and gets no restart write', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { phase: { name: 'Planning' } } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);

  await driven(w, stuckAndRestart(ctx));

  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 1);
  assert.equal(ctx.reports?.length, 0);
  assert.match(ctx.notes?.join('\n') ?? '', /skipped by Stuck/);
});

test('Stuck sends an idle thread past the limit to the gate, and a waiting one nowhere', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY, { status: 'idle' });
  const open = runIn(w, { status: 'running', end: null });
  const board = await boardOf(w);
  const read1 = readOf(board, { runs: [open], thread: showOf(w, 'thread-1') });
  const ctx = ctxFor(w, board, [read1]);
  const gated: string[] = [];
  ctx.gate = (item) => recordGate(item, gated);

  await driven(w, stuckAndRestart(ctx));
  assert.deepEqual(gated, [board.items[0]!.id]);

  w.threads.get('thread-1')!.pendingRequestCount = 2;
  const ctx2 = ctxFor(w, board, [readOf(board, { runs: [open], thread: showOf(w, 'thread-1') })]);
  const gated2: string[] = [];
  ctx2.gate = (item) => recordGate(item, gated2);
  await driven(w, stuckAndRestart(ctx2));
  assert.deepEqual(gated2, []);
});

test('an unfinished restart is only reported while blocked is set', async () => {
  const w = world();
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  seed(w, [claimed(ISSUE, { issue: { labels: [BLOCKED] }, fields: { attempt: { number: 1 } } })]);
  threadIn(w, 'thread-1', KEY, { status: 'idle' });
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, {
      comments: [restartComment],
      runs: [runIn(w)],
      thread: showOf(w, 'thread-1'),
    }),
  ]);

  await driven(w, stuckAndRestart(ctx));

  assert.deepEqual(w.gh.writes(), []);
  assert.match(ctx.notes?.join('\n') ?? '', /the restart of attempt 2 is unfinished/);
  assert.equal(ctx.reports?.length, 0);
});

// ---- the restart notices ----

test('the restart notice is sent once', async () => {
  const w = world({ boardThread: 'thread-a' });
  threadIn(w, 'thread-a', 'board');
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const record = { runId: 'run-1', record: recordOfRun() };
  const ctx = ctxFor(w, board, [readOf(board, { runs: [runIn(w)], records: [record], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));
  const board2 = await boardOf(w);
  const comments = commentsOf(w).map((comment) => ({ ...comment, author: AGENT, createdAt: STAMP }));
  const second = ctxFor(w, board2, [
    readOf(board2, { comments, runs: [runIn(w)], records: [record], thread: showOf(w, 'thread-1') }),
  ]);
  await driven(w, restartGate(second, board2.items[0]!));

  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /Reason: restart\./);
});

test('the failed-restart notice is sent once', async () => {
  const w = world({ boardThread: 'thread-a' });
  threadIn(w, 'thread-a', 'board');
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  // The label write is refused: the repository answers every label write with a failure.
  w.state.hooks = { 'label-read': () => undefined };
  const board = await boardOf(w);
  const record = { runId: 'run-1', record: recordOfRun() };
  const first = readOf(board, { runs: [runIn(w)], records: [record], thread: showOf(w, 'thread-1') });
  const ctx = ctxFor(w, board, [first]);
  w.state.hooks = {
    'label-create': () => {
      throw new Error('label create failed');
    },
  };

  await driven(w, restartGate(ctx, board.items[0]!));
  await driven(w, restartGate(ctxFor(w, board, [first]), board.items[0]!));

  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /Reason: failed-restart\./);
});

/** A record of attempt 1 that ended stopped, so a notice has a run to name. */
function recordOfRun(): RunRecord {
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
    stopCode: 'turn-failed',
  };
}

// ---- the stops of step 3 and the board's slots ----

test('Old run does not end: the claim is not reset and the report names the restart command', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY, { status: 'running' });
  const open = runIn(w, { status: 'running', end: null });
  w.failures.add('cancel-late');
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [open], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(restartedRun(w), undefined);
  const report = ctx.reports?.[0];
  assert.equal(report?.outcome, 'stopped');
  assert.match(report?.reason ?? '', /did not end within 10 minutes/);
  assert.equal(report?.command, `cli.mjs restart --board ${BOARD} ${REPO}#${ISSUE} attempt 2`);
});

test('Ended run, thread still running: the thread is interrupted, waited for and archived', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY, { status: 'running' });
  runIn(w, { status: 'stopped' });
  const calls: string[] = [];
  keeperScript(w, calls, (name) => {
    if (name.includes('interrupt')) w.threads.get('thread-1')!.status = 'idle';
    if (name.includes('organize')) w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(calls.length, 2, calls.join(', '));
  assert.match(calls[0]!, /interrupt turn$/);
  assert.match(calls[1]!, /^organize archive thread-1 turn$/);
  assert.equal(w.threads.get('thread-1')?.archived, true);
  void ctx;
});

test('a thread still running after its interrupt stops the restart after step 2', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY, { status: 'running' });
  runIn(w, { status: 'stopped' });
  keeperScript(w, []);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /still running after the interrupt/);
});

test('Owner restart with the board full: no write and no free slot', async () => {
  const w = world({ maxParallel: 1 });
  const other = claimed(2, { issue: { assignees: [AGENT], body: '<!-- task: o/rfc/2 -->' } });
  seed(w, [claimed(), other]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'no-slot');
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(restartedRun(w), undefined);
});

test('Interrupted restart with the board full: nothing is cancelled, archived or reset', async () => {
  const w = world({ maxParallel: 1 });
  const other = claimed(2, { issue: { assignees: [AGENT], body: '<!-- task: o/rfc/2 -->' } });
  seed(w, [claimed(), other]);
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  const open = runIn(w, { status: 'running', end: null });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [restartComment], runs: [open], thread: 'archived' })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'no-slot');
  assert.equal(open.status, 'running');
  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.deepEqual(w.gh.writes(), []);
});

// ---- the finish rows ----

test('Tick kept the label: a newer stop keeps blocked and the decision is recorded', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  runIn(w, { key: `${REPO}#${ISSUE} attempt 2 restart 901 try 1`, title: `${REPO}#${ISSUE} attempt 2` });
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  const stop = {
    id: 950,
    author: AGENT,
    body: 'Run stopped by the conductor.\nStep: Repair.\nReason: no thread.',
    createdAt: '2026-12-13T06:30:00Z',
  };
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.item.fields.runThread = { text: 'thread-2' };
  const board = await boardOf(w);
  const read1 = readOf(board, {
    comments: [restartComment, done, stop],
    thread: showOf(w, 'thread-2'),
    item: { ...board.items[0]!, runThread: { text: 'thread-2' } },
  });
  const ctx = ctxFor(w, board, [read1]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished');
  assert.equal(report.thread, 'thread-2');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(w.store.values.get('project-conductor/restart/901'), 'kept');
  // The next tick sees the decision, so the restart is not reported as unfinished and writes nothing more.
  const next = { ...read1, restartDecisions: [{ comment: 901, decision: 'kept' as const }] };
  assert.notEqual(classify(next).row, 3);
  assert.deepEqual(w.gh.writes(), []);
});

test('Restart run cancelled, then restarted by the owner: the takeover is seen and the next try starts', async () => {
  const w = world();
  seed(w, [claimed()]);
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  const takeover = {
    id: 903,
    author: AGENT,
    body: 'Taken over by the owner.\nAttempt: 2.\nRun: run-cancelled.',
    createdAt: '2026-12-13T06:20:00Z',
  };
  const cancelled: FakeRun = {
    id: 'run-cancelled',
    workflow: TASK_WORKFLOW,
    key: `${REPO}#${ISSUE} attempt 2 restart 901 try 1`,
    title: `${REPO}#${ISSUE} attempt 2`,
    status: 'cancelled',
    tags: [BOARD],
    startedAt: '2026-12-13T06:00:00.000Z',
    end: { outcome: 'cancelled', reason: 'the owner cancelled it' },
  };
  w.runs.set(cancelled.id, cancelled);
  w.state.issueComments[`${REPO}#${ISSUE}`] = [restartComment, takeover];
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, { comments: [restartComment, takeover], runs: [cancelled], thread: 'archived' }),
  ]);

  const { value: report, ops } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'restarted', JSON.stringify(report));
  const started = startOp(ops);
  assert.equal(started.key, `${REPO}#${ISSUE} attempt 2 restart 901 try 2`);
  assert.deepEqual(started.payload.takeoversSeen, [903]);
});

test('Recorded replacement the search missed: row 5 records the thread and launches nothing', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  runIn(w, {
    key: `${REPO}#${ISSUE} attempt 2 restart 901 try 1`,
    title: `${REPO}#${ISSUE} attempt 2`,
    status: 'stopped',
  });
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  // "Run thread" names the live replacement; the launch-key search returns nothing for it.
  w.state.item.fields.runThread = { text: 'thread-2' };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [restartComment];
  const noSearch = w.t3;
  w.t3 = (async (args: readonly string[]) =>
    args.join(' ') === 'thread list --project /work/r --json'
      ? { code: 0, stdout: '[]', stderr: '', timedOut: false }
      : noSearch(args)) as never;
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, {
      comments: [restartComment],
      runs: [runIn(w)],
      thread: showOf(w, 'thread-2'),
      item: { ...board.items[0]!, runThread: { text: 'thread-2' } },
    }),
  ]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.equal(w.runs.size, 1);
  assert.match(commentsOf(w).at(-1)!.body, /^Run restart complete\.\nAttempt: 2\nThread: thread-2/);
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.equal(w.store.values.get('project-conductor/restart/901'), 'removed');
});

// ---- guard pairs ----

test('step 5 is refused when "Run thread" changed after the restart decided', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);
  // Someone else writes another thread to "Run thread" between the decisions and step 5.
  w.state.hooks = {
    'readme-node': () => {
      w.state.item.fields.runThread = { text: 'thread-9' };
    },
  };

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.runThread?.text, 'thread-9');
  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(restartedRun(w), undefined);
  assert.equal(ctx.reports?.[0]?.outcome, 'stopped');
});

test('the Run thread write is refused when another thread was recorded meanwhile', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 }, runThread: null }, issue: { labels: [BLOCKED] } })]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [restartComment], thread: showOf(w, 'thread-2') })]);
  w.state.hooks = {
    reread: () => {
      w.state.item.fields.runThread = { text: 'thread-8' };
    },
  };

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'stopped');
  assert.equal(w.state.item.fields.runThread?.text, 'thread-8');
  assert.equal(commentsOf(w).length, 0);
});

test('the completion comment is skipped when it is already on the issue', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [restartComment, done];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [restartComment, done], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished');
  assert.equal(commentsOf(w).length, 2);
});

test('the label decision keeps the label when the events cannot be read', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [restartComment, done];
  w.state.labelEventsBroken = [`${REPO}#${ISSUE}`];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, {
      comments: [restartComment, done],
      thread: showOf(w, 'thread-2'),
      item: { ...board.items[0]!, runThread: { text: 'thread-2' } },
    }),
  ]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(w.store.values.get('project-conductor/restart/901'), 'kept');
});

test('a hand tick carries the owner’s restart request to the item it names', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);
  ctx.input = { trigger: 'hand', board: BOARD, restart: { repo: REPO, issue: ISSUE, attempt: 2 } };

  const { ops } = await drivenWith(w, stuckAndRestart(ctx));

  const started = startOp(ops);
  assert.deepEqual([started.key, started.payload.resume], [`${REPO}#${ISSUE} attempt 2 restart 1 try 1`, 'implement']);
  assert.deepEqual(
    ctx.reports?.map((entry) => [entry.issue, entry.attempt, entry.outcome]),
    [[`${REPO}#${ISSUE}`, 2, 'restarted']],
  );
});

test('an unfinished restart that lost its label is stopped with its restart command', async () => {
  const w = world();
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY, { status: 'idle' });
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, { comments: [restartComment], runs: [runIn(w)], thread: showOf(w, 'thread-1') }),
  ]);

  await driven(w, stuckAndRestart(ctx));

  const stop = commentsOf(w).at(-1)!;
  assert.match(
    stop.body,
    /^Run stopped by the conductor\.\nStep: Restart\.\nReason: the restart of attempt 2 is unfinished/,
  );
  assert.match(stop.body, /cli\.mjs restart --board .* attempt 2/);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(restartedRun(w), undefined);
});

test('Search finds the replacement: "Run thread" is written from the search and nothing is launched', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 }, runThread: null }, issue: { labels: [BLOCKED] } })]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  runIn(w, {
    key: `${REPO}#${ISSUE} attempt 2 restart 901 try 1`,
    title: `${REPO}#${ISSUE} attempt 2`,
    status: 'stopped',
  });
  const restartComment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [restartComment];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [restartComment], runs: [runIn(w)], thread: null })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.equal(report.thread, 'thread-2');
  assert.equal(w.state.item.fields.runThread?.text, 'thread-2');
  assert.equal(w.runs.size, 1);
  assert.match(commentsOf(w).at(-1)!.body, /^Run restart complete\.\nAttempt: 2\nThread: thread-2/);
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.equal(w.store.values.get('project-conductor/restart/901'), 'removed');
});
