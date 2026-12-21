import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardWorld,
  carePr,
  driveBoard,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { fakeItem, type FakeItem, type FakeItemOver } from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import { classify } from './classify.mts';
import type { BoardItem, BoardRead, ItemRead, Op, RunEnd, RunRecord, ThreadShow, TickCtx } from './conductor.types.mts';
import { parseSettings } from './settings.mts';
import { TASK_WORKFLOW } from './server.mts';
import { itemResume, restart, restartGate, stuckAndRestart } from './restart.mts';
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
  // The claimed branch of the fixture, its remote head and the one change folder the branch adds.
  w.state.heads['feat/1-task'] = 'sha-branch';
  w.state.compare['feat/1-task'] = {
    aheadBy: 1,
    files: [{ filename: 'openspec/changes/greet/proposal.md', status: 'added' }],
    mergeBase: 'sha-base',
  };
  return w;
}

/** One claimed issue in Run phase implement, assigned to the agent, naming `thread-1`. */
function claimed(n = ISSUE, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: {
      author: 'o',
      body: `<!-- task: o/rfc/${n} -->`,
      assignees: [AGENT],
      linkedBranches: ['feat/1-task'],
      ...over.issue,
    },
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

/** A thread of the world; idle, live and last active two hours ago unless `over` says otherwise. */
const OLD_ACTIVITY = '2026-12-13T05:00:00.000Z';
function threadIn(w: BoardWorld, id: string, title: string, over = {}): void {
  w.threads.set(id, fakeThread({ id, title, branch: 'feat/1-task', activity: [OLD_ACTIVITY], ...over }));
}

/** The newest of the thread's activity items and turn times, as `t3 thread show` reports them. */
function activityOf(t: { activity?: string[]; turns?: { startedAt?: string; endedAt?: string }[] }): string | null {
  const times = [
    ...(t.activity ?? []),
    ...(t.turns ?? []).flatMap((turn) => [turn.startedAt ?? '', turn.endedAt ?? '']),
  ].filter((at) => at !== '' && Number.isFinite(Date.parse(at)));
  return times.length === 0 ? null : times.sort().at(-1)!;
}

/** The state of a thread's newest turn, as the tool's read maps it. */
function newestTurnOf(t: {
  turns?: { status: 'done' | 'failed' | 'running' | 'stopped' }[];
}): ThreadShow['newestTurn'] {
  return t.turns?.at(-1)?.status ?? null;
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
    lastActivityAt: activityOf(t),
    newestTurn: newestTurnOf(t),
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
const commentsOf = (w: BoardWorld): { id: number; author: string; body: string }[] =>
  w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];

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
  assert.equal(comment.body, `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: stuck`);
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
    branch: 'feat/1-task',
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

test('I1: attempts used up with a running open run cancels it and reports the stop', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace('model.switch:', 'maxAttempts: 1\nmodel.switch:');
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY, { archived: true });
  const open = runIn(w, { status: 'running', end: null });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [open], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(open.status, 'cancelled');
  assert.deepEqual(open.end, { outcome: 'cancelled', reason: 'project-conductor stopped nonce-1' });
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.match(commentsOf(w).at(-1)?.body ?? '', /Step: Restart\.\nReason: attempts used up: 1 of 1/);
  assert.equal(ctx.reports?.[0]?.outcome, 'stopped');
  assert.equal(ctx.reports?.[0]?.reason, 'attempts used up: 1 of 1');
});

test('Stuck judges a claimed planning item like a task', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { phase: { name: 'Planning' }, runPhase: { name: 'plan' } } })]);
  threadIn(w, 'thread-1', KEY, { status: 'idle' });
  const open = runIn(w, { status: 'running', end: null });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [open], thread: showOf(w, 'thread-1') })]);
  const gated: string[] = [];
  ctx.gate = (entry) => recordGate(entry, gated);

  await driven(w, stuckAndRestart(ctx));

  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 1);
  assert.deepEqual(gated, [board.items[0]!.id]);
  assert.ok(!(ctx.notes?.join('\n') ?? '').includes('skipped by Stuck'));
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

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(restartedRun(w), undefined);
  assert.equal(report.outcome, 'stopped');
  assert.match(report.reason ?? '', /did not end within 10 minutes/);
  assert.equal(report.command, `cli.mjs restart --board ${BOARD} ${REPO}#${ISSUE} attempt 2`);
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

  await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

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

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(restartedRun(w), undefined);
  assert.match(report.reason ?? '', /still running after the interrupt/);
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
  w.state.issueComments[`${REPO}#${ISSUE}`] = [restartComment, done, stop];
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

test('the completion comment is skipped when another writer posted it before the step', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const restartComment = seedRestart(w, 2);
  // The completion comment appears after the row was read and before the completion step's own read.
  w.state.hooks = {
    'issue-comments': (s) => {
      const held = s.issueComments[`${REPO}#${ISSUE}`] ?? [];
      if (!held.some((c) => c.body.startsWith(DONE_HEAD))) {
        s.issueComments[`${REPO}#${ISSUE}`] = [
          ...held,
          {
            id: 902,
            author: AGENT,
            body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
            createdAt: '2026-12-13T06:10:00Z',
          },
        ];
      }
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [restartComment], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.equal(commentsOf(w).filter((c) => c.body.startsWith(DONE_HEAD)).length, 1);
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

// ---- the review round: competing decisions, guards and every row ----

/** A takeover record the agent posted for `attempt`, naming `runId`. */
function takeoverComment(attempt: number, runId: string, id = 950) {
  return {
    id,
    author: AGENT,
    body: `Taken over by the owner.\nAttempt: ${attempt}.\nRun: ${runId}.`,
    createdAt: STAMP,
  };
}

/** One restart comment for `attempt`, seeded in the world's issue as well as the tick's read. */
function seedRestart(w: BoardWorld, attempt: number, id = 901) {
  const comment = {
    id,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: ${attempt}\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [...(w.state.issueComments[`${REPO}#${ISSUE}`] ?? []), comment];
  return comment;
}

/** The start op of a drive, when there is one. */
function startOf(ops: Op[]): Extract<Op, { op: 'start' }> | undefined {
  return ops.find((op) => op.op === 'start') as Extract<Op, { op: 'start' }> | undefined;
}

/** The names of the script the drive ran, for an order the ops must keep. */
const namesOf = (w: BoardWorld): string[] => w.cos.get('script-1')?.names ?? [];

test('Critical 1: a takeover that appears after the tick began stops the restart before the claim reset', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // The competing takeover is posted while step 2's comment is read back, before the old thread is stopped.
  let served = 0;
  w.state.hooks = {
    'issue-comments': (s) => {
      served += 1;
      if (served === 1) {
        s.issueComments[`${REPO}#${ISSUE}`] = [
          ...(s.issueComments[`${REPO}#${ISSUE}`] ?? []),
          takeoverComment(2, 'run-x'),
        ];
      }
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  assert.equal(startOf(ops), undefined);
  assert.equal(w.runs.size, 1);
  assert.match(ctx.reports?.[0]?.reason ?? '', /takeover/i);
});

test('Critical 2: an open old run is ended even when its thread is already gone', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = runIn(w, { id: 'run-old', status: 'running', end: null });
  keeperScript(w, []);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [open], thread: 'archived' })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.runs.get('run-old')?.status, 'cancelled');
  assert.ok(restartedRun(w), 'the restart did not go on');
  assert.equal(w.state.item.fields.attempt?.number, 2);
});

test('Critical 3: the owner’s restart refuses an attempt the board’s Attempt cannot reach', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 9, 'owner'));

  assert.equal(report.outcome, 'reported');
  assert.match(report.reason ?? '', /Attempt 9|attempt 9/);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(restartedRun(w), undefined);
  assert.equal(w.state.item.fields.attempt?.number, 1);
});

test('Critical 3: the owner’s restart refuses an attempt beyond maxAttempts', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace('model.switch:', 'maxAttempts: 2\nmodel.switch:');
  seed(w, [claimed()]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 3, 'owner'));

  assert.equal(report.outcome, 'reported');
  assert.match(report.reason ?? '', /maxAttempts/);
  assert.deepEqual(w.gh.writes(), []);
});

test('Item run in implement: the owner’s restart is refused before any write', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { phase: { name: 'Planning' } } })]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'reported');
  assert.equal(report.reason, 'an item run resumes only in plan, not implement');
  assert.deepEqual(w.gh.writes(), []);
});

test('Item run in implement: the gate refuses before any write', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      fields: { phase: { name: 'Planning' }, runPhase: { name: 'implement' } },
      issue: { body: '<!-- task: o/rfc/1 -->' },
    }),
  ]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.size, 0);
  assert.match(ctx.notes?.join('\n') ?? '', /an item run resumes only in plan, not implement/);
  assert.equal(ctx.reports?.[0]?.reason, 'an item run resumes only in plan, not implement');
});

test('itemResume: only plan or an empty Run phase resumes an item run', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { phase: { name: 'Planning' }, runPhase: { name: 'plan' } } })]);
  const plan = (await boardOf(w)).items[0]!;
  assert.equal(itemResume(plan), null);
  const empty = { ...plan, runPhase: null } as BoardItem;
  assert.equal(itemResume(empty), null);
  for (const phase of ['implement', 'care']) {
    const item = { ...plan, runPhase: { name: phase } } as BoardItem;
    assert.equal(itemResume(item), `an item run resumes only in plan, not ${phase}`);
  }
  const task = claimed(ISSUE, { fields: { runPhase: { name: 'implement' } } });
  seed(w, [task]);
  assert.equal(itemResume((await boardOf(w)).items[0]!), null);
});

test('Critical 3: the owner’s restart is refused by the repository’s gap', async () => {
  const w = world();
  seed(w, [claimed()]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);
  ctx.repoGaps = [{ repo: REPO, gaps: ['no project'] }];
  ctx.gapped = [REPO];

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'reported');
  assert.match(report.reason ?? '', /no project/);
  assert.deepEqual(w.gh.writes(), []);
});

test('Critical 4: a failed launch-key search after the reset stops the restart without launching', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // Only the repository's own search fails; the keeper's project check still answers.
  const inner = w.deps.t3;
  w.deps.t3 = (async (args: readonly string[], opts?: { input?: string }) =>
    args.join(' ') === `thread list --project /work/r --json`
      ? { code: 1, stdout: '', stderr: 'search failed', timedOut: false }
      : inner(args, opts)) as never;
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.attempt?.number, 2);
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /search failed/);
});

test('Critical 5: step 1 rejudges the thread and refuses once it works again', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  // The thread starts a turn while the restart is about to write its first label.
  w.state.hooks = {
    reread: () => {
      w.threads.get('thread-1')!.activity = ['2026-12-13T06:59:00Z'];
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(commentsOf(w), []);
  assert.match(ctx.reports?.[0]?.reason ?? '', /works again/);
});

test('Critical 5: step 2 does not write a second restart comment', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // Another tick writes the restart comment between row 1 and step 2.
  w.state.hooks = {
    'issue-comments': (s) => {
      const held = s.issueComments[`${REPO}#${ISSUE}`] ?? [];
      if (!held.some((c) => c.body.startsWith(RESTART_HEAD))) {
        s.issueComments[`${REPO}#${ISSUE}`] = [...held, seedRestartBody()];
      }
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  const restarts = commentsOf(w).filter((c) => c.body.startsWith(RESTART_HEAD));
  assert.equal(restarts.length, 1, JSON.stringify(commentsOf(w)));
});

/** The body another tick's restart comment for attempt 2 has. */
function seedRestartBody() {
  return {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:30:00Z',
  };
}

test('Critical 5: step 8 refuses to overwrite a Status the owner changed', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // The owner moves the item to Done after the Attempt write and before the Status write.
  let edits = 0;
  w.state.hooks = {
    'item-edit': () => {
      edits += 1;
      if (edits === 2) w.state.item.fields.status = { name: 'Done', updatedAt: STAMP };
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.status?.name, 'Done');
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /refused|no longer holds/i);
});

test('Critical 5: step 10 refuses to overwrite a branch another writer linked', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // Someone links another branch while the claim is being reset: the assign step goes before step 10.
  w.state.hooks = {
    'issue-edit': (s) => {
      if (s.item.issue.assignees.includes(AGENT)) {
        s.item.issue.linkedBranches = ['feat/other'];
        s.heads['feat/other'] = 'sha-main';
      }
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.equal(restartedRun(w), undefined);
  assert.deepEqual(w.state.item.issue.linkedBranches, ['feat/other']);
});

test('Critical 5: the completion comment is refused when the fresh claim is not the restart’s', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const restartComment = seedRestart(w, 2);
  // The other live thread appears only at the completion guard's read, not during discovery.
  rereadAt(w, 6, (world) => {
    threadIn(world, 'thread-9', `${REPO}#${ISSUE} attempt 2`);
    world.state.item.fields.runThread = { text: 'thread-9' };
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [restartComment], thread: showOf(w, 'thread-2') })]);

  const { value: report, ops } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.ok(ops.some((op) => op.op === 'step' && op.name.endsWith(' step13')));
  assert.equal(w.state.item.fields.runThread?.text, 'thread-9');
  assert.equal(report.outcome, 'stopped', JSON.stringify(report));
  assert.equal(commentsOf(w).filter((c) => c.body.startsWith(DONE_HEAD)).length, 0);
});

test('Critical 5: the label decision rechecks its facts in the removal step', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [comment, done];
  // The removal itself fails: the decision is recorded as kept.
  const inner = w.deps.gh;
  w.deps.gh = (async (args: readonly string[], opts?: { input?: string }) => {
    const line = args.join(' ');
    return line.startsWith('issue edit') && line.includes('--remove-label')
      ? { code: 1, stdout: '', stderr: 'removal failed', timedOut: false }
      : inner(args, opts);
  }) as never;
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment, done], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished');
  assert.equal(w.store.values.get('project-conductor/restart/901'), 'kept');
  const names = namesOf(w);
  // The decision and its removal are one step, so no fact can change between them.
  assert.ok(
    names.some((name) => name.endsWith(' label')),
    names.join(', '),
  );
  assert.ok(!names.some((name) => name.endsWith(' remove')), names.join(', '));
});

test('Important 2: an unowned running thread is interrupted before any wait, and an unreadable one stops', async () => {
  const first = world();
  seed(first, [claimed()]);
  threadIn(first, 'thread-1', KEY, { status: 'running' });
  runIn(first, { status: 'stopped' });
  keeperScript(first, [], () => {
    first.threads.get('thread-1')!.status = 'idle';
    first.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(first);
  const ctx = ctxFor(first, board, [readOf(board, { runs: [], thread: showOf(first, 'thread-1') })]);
  await driven(first, restart(ctx, board.items[0]!, 2, 'owner'));
  const names = namesOf(first);
  const interruptAt = names.findIndex((name) => name.includes('interrupt') && name.endsWith('turn'));
  const sleepAt = names.findIndex((name) => name.includes('sleep'));
  assert.ok(interruptAt >= 0, names.join(', '));
  assert.ok(sleepAt === -1 || interruptAt < sleepAt, names.join(', '));
  assert.equal(first.threads.get('thread-1')?.archived, true);

  const second = world();
  seed(second, [claimed()]);
  threadIn(second, 'thread-1', KEY, { status: 'running', unreadable: true });
  runIn(second, { status: 'stopped' });
  keeperScript(second, []);
  const board2 = await boardOf(second);
  const ctx2 = ctxFor(second, board2, [readOf(board2, { runs: [], thread: 'unknown' })]);
  const report2 = await driven(second, restart(ctx2, board2.items[0]!, 2, 'owner'));
  assert.equal(
    namesOf(second).some((name) => name.includes('interrupt') && name.endsWith('turn')),
    false,
  );
  assert.match(report2.reason ?? '', /could not be read/);
});

test('Important 3: a fresh restart makes no launch-key search before step 10', async () => {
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

  const names = namesOf(w);
  const searchAt = names.findIndex((name) => name.endsWith(' search'));
  const step10At = names.findIndex((name) => name.endsWith(' step10'));
  assert.ok(searchAt >= 0, names.join(', '));
  assert.ok(step10At >= 0 && step10At < searchAt, names.join(', '));
});

test('Important 6: an implement restart with no remote head stops before its first write', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, []);
  w.state.heads = {};
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.gh.writes(), []);
  assert.match(ctx.reports?.[0]?.reason ?? '', /remote head/);
});

test('Important 6: a finish does not resolve the resume model', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace(
    'model.implement: claudeAgent/claude-opus-5-5#high',
    'model.implement: claudeAgent/not-a-model#high',
  );
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [comment, done];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment, done], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('Important 7: row 5 restores the claim it finds incomplete', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { assignees: [], labels: [BLOCKED] },
      fields: {
        attempt: { number: 2 },
        status: { name: 'Backlog', updatedAt: READY },
        runPhase: null,
        runThread: null,
      },
    }),
  ]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.equal(w.state.item.fields.attempt?.number, 2);
  assert.equal(w.state.item.fields.status?.name, 'In progress');
  assert.equal(w.state.item.fields.runPhase?.name, 'plan');
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-2');
  // Row 5 went straight to the reuse: step 3 never stopped an old thread.
  assert.equal(
    namesOf(w).some((name) => name.endsWith(' old-thread')),
    false,
    namesOf(w).join(', '),
  );
});

test('Important 7: row 5 replaces a stale recorded thread but keeps a live conflicting one', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { labels: [BLOCKED] },
      fields: { attempt: { number: 2 }, runThread: { text: 'thread-9' } },
    }),
  ]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment], thread: 'missing' })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.equal(w.state.item.fields.runThread?.text, 'thread-2');

  const second = world();
  seed(second, [
    claimed(ISSUE, {
      issue: { labels: [BLOCKED] },
      fields: { attempt: { number: 2 }, runThread: { text: 'thread-9' } },
    }),
  ]);
  threadIn(second, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  threadIn(second, 'thread-9', `${REPO}#${ISSUE} attempt 2`);
  const comment2 = seedRestart(second, 2);
  const board2 = await boardOf(second);
  const ctx2 = ctxFor(second, board2, [readOf(board2, { comments: [comment2], thread: showOf(second, 'thread-9') })]);
  const report2 = await driven(second, restart(ctx2, board2.items[0]!, 2, 'owner'));
  assert.equal(report2.outcome, 'stopped');
  assert.equal(second.state.item.fields.runThread?.text, 'thread-9');
});

test('Important 8: the gate explains a taken-over item and records the gap beside an exhaustion stop', async () => {
  const taken = world();
  seed(taken, [claimed()]);
  threadIn(taken, 'thread-1', KEY);
  runIn(taken);
  const board = await boardOf(taken);
  const ctx = ctxFor(taken, board, [
    readOf(board, { comments: [takeoverComment(1, 'run-1')], runs: [runIn(taken)], thread: showOf(taken, 'thread-1') }),
  ]);
  await driven(taken, restartGate(ctx, board.items[0]!));
  assert.deepEqual(taken.gh.writes(), []);
  assert.match(ctx.notes?.join('\n') ?? '', /taken over by the owner/);

  const exhausted = world();
  exhausted.state.readme = exhausted.state.readme.replace('model.switch:', 'maxAttempts: 1\nmodel.switch:');
  exhausted.store.values.delete(KEEPER);
  seed(exhausted, [claimed()]);
  threadIn(exhausted, 'thread-1', KEY);
  runIn(exhausted);
  const board2 = await boardOf(exhausted);
  const ctx2 = ctxFor(exhausted, board2, [
    readOf(board2, { runs: [runIn(exhausted)], thread: showOf(exhausted, 'thread-1') }),
  ]);
  await driven(exhausted, restartGate(ctx2, board2.items[0]!));
  assert.match(commentsOf(exhausted).at(-1)?.body ?? '', /attempts used up: 1 of 1/);
  assert.match(ctx2.notes?.join('\n') ?? '', /no keeper project/);
});

test('Important 8: the gate writes the lost-label stop of an unfinished restart', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const comment = seedRestart(w, 2);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, { comments: [comment], runs: [runIn(w)], thread: showOf(w, 'thread-1') }),
  ]);

  await driven(w, restartGate(ctx, board.items[0]!));

  const stop = commentsOf(w).at(-1)!;
  assert.match(stop.body, /Step: Restart\.\nReason: the restart of attempt 2 is unfinished/);
});

test('Important 9: the owner’s restart and its failure each send one notice', async () => {
  const success = world({ boardThread: 'thread-a' });
  threadIn(success, 'thread-a', 'board');
  seed(success, [claimed()]);
  threadIn(success, 'thread-1', KEY);
  runIn(success);
  keeperScript(success, [], () => {
    success.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(success);
  const ctx = ctxFor(success, board, [
    readOf(board, {
      runs: [],
      records: [{ runId: 'run-1', record: recordOfRun() }],
      thread: showOf(success, 'thread-1'),
    }),
  ]);
  ctx.input = { trigger: 'hand', board: BOARD, restart: { repo: REPO, issue: ISSUE, attempt: 2 } };
  await driven(success, stuckAndRestart(ctx));
  assert.equal(success.sent.length, 1, JSON.stringify(success.sent));
  assert.match(success.sent[0]!.text, /Reason: restart\./);

  const failure = world({ boardThread: 'thread-a' });
  threadIn(failure, 'thread-a', 'board');
  failure.store.values.delete(KEEPER);
  seed(failure, [claimed()]);
  threadIn(failure, 'thread-1', KEY);
  const board2 = await boardOf(failure);
  const ctx2 = ctxFor(failure, board2, [readOf(board2, { thread: showOf(failure, 'thread-1') })]);
  ctx2.input = { trigger: 'hand', board: BOARD, restart: { repo: REPO, issue: ISSUE, attempt: 2 } };
  await driven(failure, stuckAndRestart(ctx2));
  assert.equal(failure.sent.length, 1, JSON.stringify(failure.sent));
  assert.match(failure.sent[0]!.text, /Reason: failed-restart\./);
  await driven(
    failure,
    stuckAndRestart(ctxFor(failure, board2, [readOf(board2, { thread: showOf(failure, 'thread-1') })])),
  );
  assert.equal(failure.sent.length, 1, 'the failed-restart notice was sent twice');
});

test('Important 10: an interrupted reset after the Attempt write is finished by the owner', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } } })]);
  threadIn(w, 'thread-1', KEY);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const comment = seedRestart(w, 2);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment], thread: showOf(w, 'thread-1') })]);

  const { value: report, ops } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'restarted', JSON.stringify(report));
  assert.ok(startOf(ops));
  assert.equal(w.state.item.fields.runThread, null);
});

test('Important 10: a care restart resumes in care', async () => {
  const w = world();
  w.state.prs.push(carePr({ headRepository: REPO, headRefName: 'feat/1-task' }));
  seed(w, [claimed(ISSUE, { fields: { runPhase: { name: 'care' } } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w, { status: 'stopped' });
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  const start = startOf(ops);
  assert.equal(start?.payload && (start.payload as { resume?: string }).resume, 'care');
  assert.equal(w.state.item.fields.runPhase?.name, 'care');
});

test('Important 10: a fresh restart finds its replacement at step 11 and launches nothing', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  const { value: report, ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.equal(startOf(ops), undefined);
  assert.equal(w.state.item.fields.runThread?.text, 'thread-2');
  assert.equal(w.runs.size, 1);
  assert.equal(report, undefined);
  assert.equal(ctx.reports?.[0]?.outcome, 'finished');
});

/** Runs `change` at the item reread of step `call`, so the step's own guard sees the competing fact. */
function rereadAt(w: BoardWorld, call: number, change: (world: BoardWorld) => void): void {
  let seen = 0;
  w.state.hooks = {
    reread: () => {
      seen += 1;
      if (seen === call) change(w);
    },
  };
}

/** A fresh automatic restart whose steps run as in the fixture above, with `change` at the item reread `call`. */
async function guardedRestart(
  call: number,
  change: (world: BoardWorld) => void,
): Promise<{ w: BoardWorld; ctx: TickCtx }> {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);
  rereadAt(w, call, change);
  await driven(w, restartGate(ctx, board.items[0]!));
  return { w, ctx };
}

test('Critical 5 guard pair: step 4 refuses when the owner assigned another account', async () => {
  const { w, ctx } = await guardedRestart(4, (world) => {
    world.state.item.issue.assignees = [AGENT, 'other'];
  });
  assert.deepEqual(w.state.item.issue.assignees, [AGENT, 'other']);
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /refused/);
});

test('Critical 5 guard pair: step 6 refuses when Attempt changed', async () => {
  const { w, ctx } = await guardedRestart(6, (world) => {
    world.state.item.fields.attempt = { number: 3 };
  });
  assert.equal(w.state.item.fields.attempt?.number, 3);
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /refused/);
});

test('Critical 5 guard pair: step 7 refuses when the Run phase changed', async () => {
  const { w, ctx } = await guardedRestart(7, (world) => {
    world.state.item.fields.runPhase = { name: 'care' };
  });
  assert.equal(w.state.item.fields.runPhase?.name, 'care');
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /refused/);
});

test('Critical 5 guard pair: step 9 refuses when the owner assigned another account', async () => {
  const { w, ctx } = await guardedRestart(9, (world) => {
    world.state.item.issue.assignees = ['other'];
  });
  assert.deepEqual(w.state.item.issue.assignees, ['other']);
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /refused/);
});

test('Important 6: a reuse does not resolve the resume model either', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace(
    'model.implement: claudeAgent/claude-opus-5-5#high',
    'model.implement: claudeAgent/not-a-model#high',
  );
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.equal(w.state.item.fields.runThread?.text, 'thread-2');
});

test('an item with no Run phase is reset to plan and restarted in plan', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { runPhase: null } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.runPhase?.name, 'plan');
  const start = startOf(ops);
  assert.equal((start?.payload as { resume?: string } | undefined)?.resume, 'plan');
});

// ---- re-review round: competing decisions, raw facts, budgets and fixtures ----

test('Critical 1 (r2): a takeover of the current attempt during the cancellation stops the restart', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  const open = runIn(w, { id: 'run-old', status: 'running', end: null });
  w.failures.add('cancel-late');
  w.lateEnds.set('run-old', { end: { outcome: 'cancelled', reason: 'project-conductor nonce-1' }, polls: 0 });
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // The owner's takeover of the claim being ended appears after the restart comment's read-back.
  let served = 0;
  w.state.hooks = {
    'issue-comments': (s) => {
      served += 1;
      if (served === 2) {
        s.issueComments[`${REPO}#${ISSUE}`] = [
          ...(s.issueComments[`${REPO}#${ISSUE}`] ?? []),
          takeoverComment(1, 'run-old'),
        ];
      }
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [open], thread: showOf(w, 'thread-1') })]);

  const { ops } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(w.runs.get('run-old')?.status, 'cancelled');
  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(startOf(ops), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /takeover/i);
});

test('Critical 1 (r2): an owner mark recorded after the read stops a restart whose old run already ended', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w, { id: 'run-old', status: 'stopped' });
  const record: RunRecord = {
    ...recordOfRun(),
    launchKey: KEY,
    ready: READY,
    outcome: 'stopped',
    stopCode: 'turn-failed',
  };
  w.store.values.set('project-conductor/run/run-old', record);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // The owner marks the old run after the tick read it, while the restart is ending the old run's step.
  let served = 0;
  w.state.hooks = {
    'issue-comments': () => {
      served += 1;
      if (served === 1) w.store.values.set('project-conductor/run/run-old', { ...record, takeover: true });
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, {
      runs: [runIn(w, { id: 'run-old', status: 'stopped' })],
      records: [{ runId: 'run-old', record }],
      thread: showOf(w, 'thread-1'),
    }),
  ]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(startOf(ops), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /took the old run over|takeover/i);
});

test('Critical 3 (r2): an assigned item with no Attempt gets no owner restart', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: null } })]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'reported', JSON.stringify(report));
  assert.match(report.reason ?? '', /Attempt is empty/);
  assert.deepEqual(w.gh.writes(), []);
});

test('Critical 5 (r2): step 4 compares assignee identities, not their count', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { assignees: [AGENT, 'owner-helper'] } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);
  rereadAt(w, 4, (world) => {
    world.state.item.issue.assignees = [AGENT, 'another-helper'];
  });

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.state.item.issue.assignees, [AGENT, 'another-helper']);
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /refused/);
});

test('Critical 5 (r2): step 7 does not replace a phase the owner cleared meanwhile', async () => {
  const { w, ctx } = await guardedRestart(7, (world) => {
    world.state.item.fields.runPhase = null;
  });
  assert.equal(w.state.item.fields.runPhase, null);
  assert.equal(restartedRun(w), undefined);
  assert.match(ctx.reports?.[0]?.reason ?? '', /refused/);
});

test('Critical 5 (r2): step 10 does not create a branch whose verified branch disappeared', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);
  rereadAt(w, 10, (world) => {
    world.state.item.issue.linkedBranches = [];
  });

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.state.item.issue.linkedBranches, []);
  assert.equal(
    w.gh.calls.some((call) => call.includes('createLinkedBranch')),
    false,
  );
  assert.equal(restartedRun(w), undefined);
});

test('Critical 5 (r2): the label decision sees an ownership change made before its own reads', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [comment, done];
  // Another account takes the label over just before the decision's reads start.
  w.state.hooks = {
    'issue-comments': (s) => {
      s.item.issue.labels = [];
      s.labelEvents[`${REPO}#${ISSUE}`] = [
        ...(s.labelEvents[`${REPO}#${ISSUE}`] ?? []),
        { actor: 'owner', label: BLOCKED, action: 'unlabeled', createdAt: '2026-12-13T06:30:00Z' },
      ];
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment, done], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished');
  assert.equal(w.store.values.get('project-conductor/restart/901'), 'kept');
  assert.equal(
    w.gh.writes().some((call) => call.includes('--remove-label')),
    false,
  );
});

test('Important 2 (r2): the old run and its thread share one ten minute budget, and a cancel rechecks the thread', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  const open = runIn(w, { id: 'run-old', status: 'running', end: null });
  w.failures.add('cancel-late');
  w.lateEnds.set('run-old', { end: { outcome: 'cancelled', reason: 'project-conductor nonce-1' }, polls: 0 });
  keeperScript(w, []);
  // The thread looks idle before the cancel and runs afterwards: step 3 must check it again.
  const inner = w.deps.t3;
  let shown = 0;
  w.deps.t3 = (async (args: readonly string[], opts?: { input?: string }) => {
    const answer = await inner(args, opts);
    if (args.join(' ').startsWith('thread show thread-1')) {
      shown += 1;
      if (shown === 1) w.threads.get('thread-1')!.status = 'running';
    }
    return answer;
  }) as never;
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [open], thread: showOf(w, 'thread-1') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.match(report.reason ?? '', /still running/);
  assert.equal(w.threads.get('thread-1')?.archived, false);
  assert.equal(namesOf(w).filter((name) => name.includes('sleep')).length <= 10, true, namesOf(w).join(', '));
});

test('Important 8 (r2): a missing keeper does not suppress the precondition stop', async () => {
  const w = world();
  w.store.values.delete(KEEPER);
  seed(w, [claimed(ISSUE, { fields: { attempt: null } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [runIn(w)], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  const stop = commentsOf(w).at(-1)!;
  assert.match(stop.body, /Step: Restart\.\nReason: Attempt is empty/);
  assert.match(ctx.notes?.join('\n') ?? '', /no keeper project/);
});

test('Important 8 (r2): a run under the new launch key is reported as pending with its run', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  // A run of attempt 2 under the new launch key finishes the restart.
  const next = runIn(w, {
    id: 'run-next',
    key: `${REPO}#${ISSUE} attempt 2 restart 901 try 1`,
    title: `${REPO}#${ISSUE} attempt 2`,
    status: 'running',
    end: null,
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [runIn(w), next], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.gh.writes(), []);
  assert.equal(ctx.reports?.[0]?.outcome, 'pending');
  assert.equal(ctx.reports?.[0]?.runId, 'run-next');
});

test('Important 7 (r2): a live replacement recorded after discovery is not overwritten', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { labels: [BLOCKED] },
      fields: { attempt: { number: 2 }, runThread: { text: 'thread-9' } },
    }),
  ]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  threadIn(w, 'thread-9', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment], thread: 'missing' })]);
  // Another writer records the live thread-9 before the "Run thread" write.
  rereadAt(w, 5, (world) => {
    world.state.item.fields.runThread = { text: 'thread-9' };
  });

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'stopped', JSON.stringify(report));
  assert.equal(w.state.item.fields.runThread?.text, 'thread-9');
});

test('New Important 1 (r2): an item with no phase recovers in plan without a linked branch', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { issue: { linkedBranches: [] }, fields: { runPhase: null } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.equal(w.state.item.fields.runPhase?.name, 'plan');
  assert.equal(w.state.item.issue.linkedBranches.length, 1);
  const start = startOf(ops);
  assert.equal((start?.payload as { resume?: string } | undefined)?.resume, 'plan');
  assert.equal((start?.payload as { branch?: string } | undefined)?.branch, w.state.item.issue.linkedBranches[0]);
});

test('New Important 2 (r2): another account’s restart comment does not suppress the agent’s own', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  // Another account's comment has the restart comment's exact first two lines.
  w.state.issueComments[`${REPO}#${ISSUE}`] = [
    {
      id: 901,
      author: 'someone-else',
      body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
      createdAt: '2026-12-13T06:00:00Z',
    },
  ];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  const mine = commentsOf(w).filter((c) => c.author === AGENT && c.body.startsWith(RESTART_HEAD));
  assert.equal(mine.length, 1, JSON.stringify(commentsOf(w)));
});

// ---- re-review round 3 ----

/** The position of the last call holding a fragment. */
const lastCallIndex = (calls: string[], fragment: string): number =>
  calls.reduce((found, call, at) => (call.includes(fragment) ? at : found), -1);

test('Critical 5 (r3): a foreign label event at the removal keeps the label, after a slow comments read', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const comment = seedRestart(w, 2);
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [comment, done];
  // The comments read is slow; another account removes the label while it is in flight.
  const inner = w.deps.gh;
  w.deps.gh = (async (args: readonly string[], opts?: { input?: string }) => {
    if (args.join(' ').includes('/comments')) await new Promise((resolve) => setTimeout(resolve, 5));
    return inner(args, opts);
  }) as never;
  let events = 0;
  w.state.hooks = {
    'label-events': (s) => {
      events += 1;
      if (events === 2) {
        s.item.issue.labels = [];
        s.labelEvents[`${REPO}#${ISSUE}`] = [
          ...(s.labelEvents[`${REPO}#${ISSUE}`] ?? []),
          { actor: 'owner', label: BLOCKED, action: 'unlabeled', createdAt: '2026-12-13T06:30:00Z' },
        ];
      }
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment, done], thread: showOf(w, 'thread-2') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished');
  assert.equal(w.store.values.get('project-conductor/restart/901'), 'kept');
  assert.equal(
    w.gh.writes().some((call) => call.includes('--remove-label')),
    false,
  );
  // The ownership facts are read after the comments and again right before the removal.
  const calls = (inner as unknown as { calls: string[] }).calls;
  assert.ok(lastCallIndex(calls, '/comments') < lastCallIndex(calls, '/events'), calls.join(', '));
});

test('Important 7 (r3): a live replacement recorded between discovery and the write is not overwritten', async () => {
  const w = world();
  seed(w, [
    claimed(ISSUE, {
      issue: { labels: [BLOCKED] },
      fields: { attempt: { number: 2 }, runThread: { text: 'thread-9' } },
    }),
  ]);
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  threadIn(w, 'thread-8', 'a thread of another task');
  const comment = seedRestart(w, 2);
  const board = await boardOf(w);
  // The discovery read names the missing thread-9, and the only candidate is thread-2.
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment], thread: 'missing' })]);
  // Another writer renames its live thread-8 to the new launch key and records it before the write.
  rereadAt(w, 5, (world) => {
    world.threads.get('thread-8')!.title = `${REPO}#${ISSUE} attempt 2`;
    world.state.item.fields.runThread = { text: 'thread-8' };
  });

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'stopped', JSON.stringify(report));
  assert.equal(w.state.item.fields.runThread?.text, 'thread-8');
});

async function oncePerAttemptFixture(
  thread: 'dead' | 'stuck',
  constraints: { keeper?: boolean; exhausted?: boolean; emptyAttempt?: boolean } = {},
) {
  const w = world();
  if (constraints.keeper === false) w.store.values.delete(KEEPER);
  if (constraints.exhausted) w.state.readme = w.state.readme.replace('```text\n', '```text\nmaxAttempts: 1\n');
  seed(w, [claimed(ISSUE, constraints.emptyAttempt ? { fields: { attempt: null } } : {})]);
  threadIn(w, 'thread-1', KEY, { archived: thread === 'dead' });
  const comment = seedRestart(w, 2);
  const done = {
    id: 902,
    author: AGENT,
    body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
    createdAt: '2026-12-13T06:10:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [comment, done];
  const board = await boardOf(w);
  return { w, board, comment, done, thread: thread === 'dead' ? ('archived' as const) : showOf(w, 'thread-1') };
}

for (const { state, constraints, step } of [
  { state: 'stuck', constraints: { keeper: false }, step: 'Restart' },
  { state: 'dead', constraints: {}, step: 'Repair' },
  { state: 'stuck', constraints: { exhausted: true }, step: 'Restart' },
  { state: 'stuck', constraints: { emptyAttempt: true }, step: 'Restart' },
] as const) {
  test(`once per attempt stops a ${state} item before later gate checks (${JSON.stringify(constraints)})`, async () => {
    const { w, board, comment, done, thread } = await oncePerAttemptFixture(state, constraints);
    const ctx = ctxFor(w, board, [readOf(board, { comments: [comment, done], thread })]);

    await driven(w, restartGate(ctx, board.items[0]!));

    const stop = commentsOf(w).at(-1)?.body ?? '';
    assert.ok(stop.startsWith(`Run stopped by the conductor.\nStep: ${step}.\n`), stop);
    assert.match(stop, /Reason: the restart of attempt 2 exists/);
    assert.match(stop, /cli\.mjs restart --board .* attempt 2/);
    assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
    assert.equal(restartedRun(w), undefined);
  });
}

test('once per attempt leaves an unfinished replacement run alone after the label is cleared', async () => {
  const { w, board, comment, done, thread } = await oncePerAttemptFixture('stuck');
  const replacement = runIn(w, {
    id: 'run-next',
    key: `${REPO}#${ISSUE} attempt 2 restart 901 try 1`,
    title: `${REPO}#${ISSUE} attempt 2`,
    status: 'running',
    end: null,
  });
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment, done], runs: [replacement], thread })]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.ok(!ops.some((op) => op.op === 'cancel'), JSON.stringify(ops));
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.runs.get(replacement.id)?.status, 'running');
  assert.equal(ctx.reports?.[0]?.runId, replacement.id);
});

test('once per attempt does not stop a stuck thread that recovers before the label write', async () => {
  const { w, board, comment, done, thread } = await oncePerAttemptFixture('stuck');
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment, done], thread })]);
  // The repository label lookup is part of the stop's preparation, after the initial stop check.
  const gh = w.deps.gh;
  w.deps.gh = (args, opts) => {
    if (args[1] === `repos/${REPO}/labels/blocked`) w.threads.get('thread-1')!.activity = [STAMP];
    return gh(args, opts);
  };

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(w.state.item.issue.labels, []);
});

test('New Important (r3): an unknown row writes nothing, not even a stop', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: null } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  // The comments could not be read: the row is unknown.
  const ctx = ctxFor(w, board, [readOf(board, { comments: null, runs: [runIn(w)], thread: showOf(w, 'thread-1') })]);

  await driven(w, restartGate(ctx, board.items[0]!));

  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(commentsOf(w), []);
  assert.match(ctx.notes?.join('\n') ?? '', /decided nothing|could not be read/);
});

// ---- Critical 3: the gate rechecks Status and the stop code ----

test('Critical 3: the gate writes a Status precondition stop and starts nothing when the item moved to Backlog', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { status: { name: 'Backlog', updatedAt: READY } } })]);
  threadIn(w, 'thread-1', KEY);
  runIn(w);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.equal(startOpOrNull(ops), undefined);
  assert.equal(restartedRun(w), undefined);
  assert.match(commentsOf(w).at(-1)?.body ?? '', /Reason: Status is Backlog, not In progress/);
  assert.equal(w.state.item.fields.status?.name, 'Backlog');
});

function startOpOrNull(ops: Op[]): unknown {
  return ops.find((op) => op.op === 'start') ?? undefined;
}

test('Critical 3: the gate refuses an owner-stop record and an unreadable stop code, writing nothing', async () => {
  for (const [label, stopCode] of [
    ['owner-stop', 'owner-stop'],
    ['unreadable', undefined],
  ] as const) {
    const w = world();
    seed(w, [claimed()]);
    threadIn(w, 'thread-1', KEY);
    const { stopCode: _dropped, ...base } = recordOfRun();
    const record: RunRecord = {
      ...base,
      claim: 'complete',
      acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
      outcome: 'stopped',
      ...(stopCode === undefined ? {} : { stopCode }),
    };
    w.store.values.set('project-conductor/run/run-1', record);
    runIn(w, { status: 'stopped', end: { outcome: 'stopped', reason: 'x' } });
    const board = await boardOf(w);
    const ctx = ctxFor(w, board, [
      readOf(board, {
        runs: [runIn(w, { status: 'stopped' })],
        records: [{ runId: 'run-1', record }],
        thread: 'missing',
      }),
    ]);

    const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

    assert.equal(startOpOrNull(ops), undefined, label);
    assert.deepEqual(w.gh.writes(), [], label);
    assert.equal(w.runs.size, 1, label);
    assert.match(ctx.notes?.join('\n') ?? '', /no automatic restart/, label);
  }
});

test('Critical 3: step 1 rechecks Status and the stop code on its fresh read', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  const record: RunRecord = {
    ...recordOfRun(),
    claim: 'complete',
    acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    outcome: 'stopped',
    stopCode: 'turn-failed',
  };
  w.store.values.set('project-conductor/run/run-1', record);
  runIn(w, { status: 'stopped', end: { outcome: 'stopped', reason: 'the turn failed' } });
  w.state.hooks = {
    reread: () => {
      w.store.values.set('project-conductor/run/run-1', { ...record, stopCode: 'owner-stop' });
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, {
      runs: [runIn(w, { status: 'stopped' })],
      records: [{ runId: 'run-1', record }],
      thread: showOf(w, 'thread-1'),
    }),
  ]);

  const { ops } = await drivenWith(w, restartGate(ctx, board.items[0]!));

  assert.equal(startOpOrNull(ops), undefined);
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.equal(ctx.reports?.[0]?.outcome, 'stopped');
  assert.match(ctx.reports?.[0]?.reason ?? '', /owner ended this run/);
});

// ---- Important 4: restart comment re-reads keep only the agent's own comments ----

test('Important 4: a foreign completion comment does not finish the restart or stop the launch', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  runIn(w, { status: 'stopped', end: { outcome: 'stopped', reason: 'x' } });
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  w.state.issueComments[`${REPO}#${ISSUE}`] = [
    {
      id: 777,
      author: 'stranger',
      body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
      createdAt: STAMP,
    },
  ];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [
    readOf(board, { runs: [runIn(w, { status: 'stopped' })], thread: showOf(w, 'thread-1') }),
  ]);

  const { value: report, ops } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'restarted', JSON.stringify(report));
  assert.ok(startOf(ops), 'the foreign completion comment stopped the launch');
  assert.equal(
    commentsOf(w).some((c) => c.author === 'stranger'),
    true,
  );
});

test('Important 4: a foreign completion comment at step 13 does not suppress the agent completion comment', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } }, issue: { labels: [BLOCKED] } })]);
  w.state.item.fields.runThread = { text: 'thread-2' };
  threadIn(w, 'thread-2', `${REPO}#${ISSUE} attempt 2`);
  const restartComment = seedRestart(w, 2);
  w.state.hooks = {
    'issue-comments': (s) => {
      const held = s.issueComments[`${REPO}#${ISSUE}`] ?? [];
      if (!held.some((c) => c.author === 'stranger' && c.body.startsWith(DONE_HEAD))) {
        s.issueComments[`${REPO}#${ISSUE}`] = [
          ...held,
          {
            id: 777,
            author: 'stranger',
            body: `${DONE_HEAD}\nAttempt: 2\nThread: thread-2`,
            createdAt: '2026-12-13T06:10:00Z',
          },
        ];
      }
    },
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [restartComment], thread: showOf(w, 'thread-2') })]);

  const { value: report } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'finished', JSON.stringify(report));
  assert.equal(commentsOf(w).filter((c) => c.author === AGENT && c.body.startsWith(DONE_HEAD)).length, 1);
});

// ---- the gate's fact check, the attempt's form and the resume phase ----

const CHANGES: [string, (item: FakeItem) => void][] = [
  ['the issue was labelled blocked', (i) => i.issue.labels.push(BLOCKED)],
  ['the recorded thread was replaced', (i) => (i.fields.runThread = { text: 'thread-owner' })],
  ['the board item was archived', (i) => (i.isArchived = true)],
  ['the Phase changed', (i) => (i.fields.phase = { name: 'Planning' })],
  ['the task identity changed', (i) => (i.issue.body = '<!-- task: o/rfc/99 -->')],
  ['an open blocker appeared', (i) => (i.issue.blockedBy = [{ number: 9, state: 'OPEN' }])],
  ['the issue was closed', (i) => (i.issue.state = 'CLOSED')],
];

for (const [name, change] of CHANGES) {
  test(`the gate writes nothing when ${name} since the board read`, async () => {
    const w = world();
    seed(w, [claimed()]);
    threadIn(w, 'thread-1', KEY);
    runIn(w);
    keeperScript(w, []);
    const board = await boardOf(w);
    const ctx = ctxFor(w, board, [readOf(board, { runs: [], thread: showOf(w, 'thread-1') })]);
    change(w.state.item);

    await driven(w, restartGate(ctx, board.items[0]!));

    assert.deepEqual(w.gh.writes(), []);
    assert.equal(restartedRun(w), undefined);
  });
}

for (const attempt of [0, 1.5, -1]) {
  test(`the gate stops an item whose Attempt ${attempt} is not a positive whole number`, async () => {
    const w = world();
    seed(w, [claimed(ISSUE, { fields: { attempt: { number: attempt } } })]);
    threadIn(w, 'thread-1', KEY, { archived: true });
    keeperScript(w, []);
    const board = await boardOf(w);
    const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);

    await driven(w, restartGate(ctx, board.items[0]!));

    assert.match(commentsOf(w).at(-1)?.body ?? '', /Attempt is not a positive whole number/);
    assert.equal(restartedRun(w), undefined);
    assert.equal(w.state.item.fields.attempt?.number, attempt);
  });
}

test('the owner’s restart refuses a fractional board Attempt', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 1.5 } } })]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(report.outcome, 'reported');
  assert.deepEqual(w.gh.writes(), []);
});

test('a resume reads the old thread from a restart comment without a Reason line', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY);
  threadIn(w, 'thread-0', KEY);
  keeperScript(w, [], () => {
    w.threads.get('thread-0')!.archived = true;
  });
  const legacy = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-0\n`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [legacy];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [legacy] })]);

  await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.equal(w.threads.get('thread-0')!.archived, true);
  assert.equal(w.threads.get('thread-1')!.archived, false);
});

for (const [name, fields, branches, reason] of [
  ['Run phase closeout', { runPhase: { name: 'closeout' } }, ['feat/1-task'], /Run phase is closeout/],
  ['no claimed branch in implement', {}, [], /no claimed branch/],
  ['two linked branches', {}, ['feat/1-a', 'feat/1-b'], /several linked branches: feat\/1-a feat\/1-b/],
] as const) {
  test(`the owner’s restart is refused with ${name}`, async () => {
    const w = world();
    seed(w, [claimed(ISSUE, { fields, issue: { linkedBranches: [...branches] } })]);
    const board = await boardOf(w);
    const ctx = ctxFor(w, board, [readOf(board, { thread: 'archived' })]);

    const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

    assert.equal(report.outcome, 'reported');
    assert.match(report.reason ?? '', reason);
    assert.deepEqual(w.gh.writes(), []);
  });
}

/** The old thread's worktree: `status --porcelain`, its HEAD, and whether that HEAD holds the remote head. */
function oldWorktree(w: BoardWorld, over: { status?: string; head?: string; holds?: boolean } = {}): void {
  w.threads.get('thread-1')!.worktreePath = OLD_TREE;
  w.deps.git = fakeCaller([
    [/remote get-url origin/, { stdout: `https://github.com/${REPO}.git\n` }],
    [/status --porcelain/, { stdout: over.status ?? '' }],
    [/rev-parse HEAD/, { stdout: `${over.head ?? 'sha-branch'}\n` }],
    [/merge-base --is-ancestor sha-branch HEAD/, { code: (over.holds ?? true) ? 0 : 1 }],
  ]);
}
const OLD_TREE = '/work/r-1';

/** The owner's restart of one claimed item whose old thread holds a worktree. */
async function restartOver(over: Parameters<typeof oldWorktree>[1], item = claimed()) {
  const w = world();
  seed(w, [item]);
  threadIn(w, 'thread-1', KEY);
  oldWorktree(w, over);
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);
  const { value: report, ops } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));
  return { w, report, started: ops.some((op) => op.op === 'start') };
}

for (const [name, over, reason] of [
  ['has uncommitted changes', { status: ' M a.ts\n' }, /the worktree \/work\/r-1 has uncommitted changes/],
  [
    'does not hold the remote head',
    { head: 'sha-old', holds: false },
    /git -C \/work\/r-1 pull --ff-only origin feat\/1-task/,
  ],
  ['is ahead of the remote head', { head: 'sha-new' }, /git -C \/work\/r-1 push origin feat\/1-task/],
] as const) {
  test(`a restart stops at step 3, before the claim reset, when the old worktree ${name}`, async () => {
    const { w, report, started } = await restartOver(over);

    assert.equal(report.outcome, 'stopped');
    assert.match(report.reason ?? '', reason);
    assert.match(report.command, /attempt 2$/);
    assert.equal(w.threads.get('thread-1')?.archived, true);
    assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
    assert.equal(w.state.item.fields.attempt?.number, 1);
    assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
    assert.equal(w.state.item.fields.runThread?.text, 'thread-1');
    assert.equal(started, false);
  });
}

test('a restart stops at step 3 when the old worktree is the main checkout', async () => {
  const w = world();
  seed(w, [claimed()]);
  threadIn(w, 'thread-1', KEY, { worktreePath: '/work/r' });
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { thread: showOf(w, 'thread-1') })]);

  const report = await driven(w, restart(ctx, board.items[0]!, 2, 'owner'));

  assert.match(report.reason ?? '', /the worktree \/work\/r is the main checkout/);
  assert.equal(w.state.item.fields.attempt?.number, 1);
});

test('a plan restart over unpushed commits goes on', async () => {
  const item = claimed(ISSUE, { fields: { runPhase: { name: 'plan' } } });

  const { w, started } = await restartOver({ head: 'sha-new' }, item);

  assert.equal(w.state.item.fields.attempt?.number, 2);
  assert.equal(started, true);
});

test('a resume of a claim already at the attempt makes no worktree check at step 3', async () => {
  const w = world();
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 }, runThread: { text: '' } } })]);
  threadIn(w, 'thread-1', KEY);
  oldWorktree(w, { status: ' M a.ts\n' });
  keeperScript(w, [], () => {
    w.threads.get('thread-1')!.archived = true;
  });
  const comment = {
    id: 901,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: 2\nPrevious thread: thread-1\nReason: owner`,
    createdAt: '2026-12-13T06:00:00Z',
  };
  w.state.issueComments[`${REPO}#${ISSUE}`] = [comment];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, { comments: [comment], thread: showOf(w, 'thread-1') })]);

  const { ops } = await drivenWith(w, restart(ctx, board.items[0]!, 2, 'owner'));

  // The restart run's proof checks this worktree right before the launch.
  assert.equal(startOp(ops).payload.worktree, OLD_TREE);
});
