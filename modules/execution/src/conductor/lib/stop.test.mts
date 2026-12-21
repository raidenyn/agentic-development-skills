import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  boardWorld,
  driveBoard,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakeItem, type FakeItemOver } from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type { BoardItem, BoardRead, ItemRead, Op, RunEnd, RunInfo, TickCtx } from './conductor.types.mts';
import { parseSettings } from './settings.mts';
import { stopExhausted, writeStop } from './stop.mts';
import { TASK_WORKFLOW } from './server.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const AGENT = 'agent-bot';
const BLOCKED = 'blocked';

/** A board this server conducts, with the keeper folder recorded. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
  return w;
}

/** One claimed issue, assigned to the agent in Run phase plan. */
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

/** A run of the item's `attempt`, running unless `over` says otherwise, stored in the world's run list. */
function run(w: BoardWorld, id: string, attempt = 1, over: Partial<FakeRun> = {}): FakeRun {
  const key = `${REPO}#${ISSUE} attempt ${attempt}`;
  const run: FakeRun = {
    id,
    workflow: TASK_WORKFLOW,
    key: `${key} ready ${READY}`,
    title: key,
    status: 'running',
    tags: [BOARD],
    startedAt: READY,
    end: null,
    ...over,
  };
  w.runs.set(id, run);
  return run;
}

const info = (r: FakeRun): RunInfo => ({
  id: r.id,
  key: r.key,
  title: r.title,
  status: r.status,
  tags: [...r.tags],
  startedAt: r.startedAt,
});

/** The tick's `ctx` over one board read and one read per item. */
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

/** One item read of the board's item `id`, with the run list and the rest the tick read. */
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

/** The board a world reads, with its item edited by `seed`. */
async function boardOf(w: BoardWorld): Promise<BoardRead> {
  return readBoardItems(w.deps, BOARD);
}

/** Drives one `writeStop` as a script of the world, whose handler set runs a cancel for real, and answers its value. */
async function stopOf(w: BoardWorld, gen: Generator<Op, 'written' | 'refused', unknown>): Promise<string> {
  const driven = await driveBoard(w, [() => gen as unknown as Generator<Op, RunEnd, unknown>]);
  return driven.scripts[0]?.end as unknown as string;
}

/** The agent's stop comment of one step. */
const stopBody = (reason: string, step = 'Repair'): string =>
  `Run stopped by the conductor.\nStep: ${step}.\nReason: ${reason}.\n`;

/** The shapes of the gh writes, in order, so a test names what it checks and not the whole command line. */
function shapes(lines: string[]): string[] {
  return lines.map((line) => {
    if (line.includes('--add-label')) return `label ${line.slice(line.lastIndexOf(' ') + 1)}`;
    if (line.startsWith('issue comment')) return 'comment';
    if (line.startsWith('label create')) return 'create label';
    if (line.includes('--remove-assignee')) return 'unassign';
    return line;
  });
}

test('Attempts used up with an open run: the run is cancelled with stopped, the claim kept and the stop written', async () => {
  const w = world();
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 2');
  // Attempt 2 of `maxAttempts: 2` is the exhausted attempt the gate stops, and its run is the one that must be cancelled.
  seed(w, [claimed(ISSUE, { fields: { attempt: { number: 2 } } })]);
  const open = run(w, 'run-open', 2);
  // The first stop write is the label's creation (the repository has none yet), and it must already see the run
  // cancelled: the fake records the run's state before that write.
  const seenAtWrite: string[] = [];
  w.state.hooks = { 'label-create': () => seenAtWrite.push(w.runs.get('run-open')?.status ?? 'none') };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id, { runs: [info(open)] })]);
  const used = ctx.items[0]!.item.attempt?.number ?? 1;
  const max = ctx.settings.maxAttempts ?? used;

  const value = await stopOf(w, writeStop(ctx, ctx.items[0]!.item, `attempts used up: ${used} of ${max}`));

  assert.equal(value, 'written');
  assert.equal(open.title, `${REPO}#${ISSUE} attempt 2`);
  assert.deepEqual(seenAtWrite, ['cancelled']);
  // The cancel entry is written and read back, and the cancel names its purpose and nonce.
  assert.deepEqual(w.store.values.get('project-conductor/cancel/run-open'), {
    purpose: 'stopped',
    nonce: 'nonce-1',
  });
  assert.equal(open.status, 'cancelled');
  assert.equal(open.end?.outcome, 'cancelled');
  assert.equal((open.end as { reason?: string }).reason, 'project-conductor stopped nonce-1');
  // The claim itself is kept: nothing of the board's claim fields changes.
  assert.deepEqual(w.state.item.fields.status, { name: 'In progress', updatedAt: READY });
  assert.deepEqual(w.state.item.fields.attempt, { number: 2 });
  assert.deepEqual(w.state.item.issue.assignees, [AGENT]);
  // The label is created first because the repository has none, then added, then the comment is posted.
  assert.deepEqual(shapes(w.gh.writes()), ['create label', `label ${BLOCKED}`, 'comment']);
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.deepEqual(
    comments.map((c) => c.body),
    [stopBody('attempts used up: 2 of 2')],
  );
});

test('Attempts used up with a running open run cancels it and writes the stop', async () => {
  const w = world();
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 1');
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  w.threads.set('thread-1', fakeThread({ id: 'thread-1', title: `${REPO}#${ISSUE} attempt 1`, archived: true }));
  const open = run(w, 'run-open');
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id, { runs: [info(open)], thread: 'archived' })]);

  const value = await stopOf(w, stopExhausted(ctx, ctx.items[0]!.item));

  assert.equal(value, 'written');
  assert.equal(open.status, 'cancelled');
  assert.deepEqual(open.end, { outcome: 'cancelled', reason: 'project-conductor stopped nonce-1' });
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.deepEqual(
    comments.map((c) => c.body),
    [stopBody('attempts used up: 1 of 1', 'Restart')],
  );
});

test('Attempts used up with an ended run writes the stop and leaves the run ended', async () => {
  const w = world();
  w.state.readme = README.replace('conductor: server:env-1', 'conductor: server:env-1\nmaxAttempts: 1');
  seed(w, [claimed(ISSUE, { fields: { runThread: { text: 'thread-1' } } })]);
  const ended = run(w, 'run-ended', 1, {
    status: 'stopped',
    end: { outcome: 'stopped', reason: 'the turn failed' },
  });
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id, { runs: [info(ended)] })]);

  const value = await stopOf(w, stopExhausted(ctx, ctx.items[0]!.item));

  assert.equal(value, 'written');
  assert.equal(ended.status, 'stopped');
  assert.deepEqual(w.state.item.issue.labels, [BLOCKED]);
  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.deepEqual(
    comments.map((c) => c.body),
    [stopBody('attempts used up: 1 of 1', 'Restart')],
  );
});

test('a stop with an open run cancels before it writes, and one without a run does not cancel', async () => {
  const w = world();
  seed(w, [claimed()]);
  const open = run(w, 'run-open');
  const board = await boardOf(w);
  const withRun = ctxFor(w, board, [readOf(board, board.items[0]!.id, { runs: [info(open)] })]);
  await stopOf(w, writeStop(withRun, withRun.items[0]!.item, 'Run thread thread-1 is missing'));

  const none = world();
  seed(none, [claimed()]);
  const plain = await boardOf(none);
  const ctx = ctxFor(none, plain, [readOf(plain, plain.items[0]!.id)]);
  await stopOf(none, writeStop(ctx, ctx.items[0]!.item, 'Run thread thread-1 is missing'));

  assert.equal(none.store.values.get('project-conductor/cancel/run-open'), undefined);
  assert.notEqual(w.store.values.get('project-conductor/cancel/run-open'), undefined);
  assert.equal(none.runs.size, 0);
});

test('the label blocked is created once before the first stop and is not created again', async () => {
  const w = world();
  seed(w, [claimed()]);
  w.state.labels[REPO] = [];
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  await stopOf(w, writeStop(ctx, ctx.items[0]!.item, 'several linked branches: a b'));
  await stopOf(w, writeStop(ctx, ctx.items[0]!.item, 'several linked branches: a b'));

  // The label is in the repository now, so the second stop reads it there and creates nothing.
  assert.deepEqual(shapes(w.gh.writes()), [
    'create label',
    `label ${BLOCKED}`,
    'comment',
    `label ${BLOCKED}`,
    'comment',
  ]);
});

test('a refused label creation refuses the stop and posts no comment', async () => {
  const w = world();
  seed(w, [claimed()]);
  w.state.labels[REPO] = [];
  const inner = w.deps.gh;
  w.deps.gh = async (args, opts) => {
    const line = args.join(' ');
    if (line.startsWith('label create')) return { code: 1, stdout: '', stderr: 'HTTP 403', timedOut: false };
    return inner(args, opts);
  };
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  const value = await stopOf(w, writeStop(ctx, ctx.items[0]!.item, 'several linked branches: a b'));

  assert.equal(value, 'refused');
  assert.deepEqual(w.state.item.issue.labels, []);
  assert.deepEqual(w.state.issueComments[`${REPO}#${ISSUE}`] ?? [], []);
});

test('a Settle stop names its step', async () => {
  const w = world();
  seed(w, [claimed()]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  await stopOf(w, writeStop(ctx, ctx.items[0]!.item, 'merged without closing its issue', undefined, 'Settle'));

  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.deepEqual(
    comments.map((c) => c.body),
    [stopBody('merged without closing its issue', 'Settle')],
  );
});

test('a stop with a resume command names it in the reason, with quotes and the last full stop normalized', async () => {
  const w = world();
  seed(w, [claimed()]);
  const board = await boardOf(w);
  const ctx = ctxFor(w, board, [readOf(board, board.items[0]!.id)]);

  await stopOf(w, writeStop(ctx, ctx.items[0]!.item, 'it is the owner’s.', 'restart o/r#7 attempt 2'));

  const comments = w.state.issueComments[`${REPO}#${ISSUE}`] ?? [];
  assert.equal(
    comments[0]?.body,
    'Run stopped by the conductor.\nStep: Repair.\nReason: it is the owner’s, to restart again: `restart o/r#7 attempt 2`.\n',
  );
});
