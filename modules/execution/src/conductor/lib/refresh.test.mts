import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  boardWorld,
  driveScript,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakeItem, type FakeItemOver } from '../../../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type {
  BoardRead,
  IssueComment,
  ItemRead,
  LabelEvent,
  Op,
  RunEnd,
  RunInfo,
  RunRecord,
  TickCtx,
} from './conductor.types.mts';
import { cellOf, refresh } from './refresh.mts';
import { readRecord, recordKey } from './run-record.mts';
import { launchKey } from './run-key.mts';
import { parseSettings } from './settings.mts';
import { TASK_WORKFLOW } from './server.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const ISSUE = 1;
const READY = '2026-12-13T04:19:46Z';
const AGENT = 'agent-bot';
const BRANCH = 'feat/1-greet';
const KEY = launchKey(REPO, ISSUE, 1);
const PROJECT_KEY = `project-conductor/project/${REPO}`;
const OLD_CELL = 'claudeAgent/claude-opus-5-5#high';
const NEW_CELL = 'c/d#low';
const RUN = 'run-1';
const RESTART_HEAD = 'Run restarted by the conductor.';

/** One claimed issue, assigned to the agent in Run phase plan at attempt 1. */
function claimed(n = ISSUE, over: FakeItemOver = {}): FakeItem {
  return fakeItem(n, {
    ...over,
    issue: { author: 'o', body: `<!-- task: o/rfc/${n} -->`, assignees: [AGENT], ...over.issue },
    fields: {
      status: { name: 'In progress', updatedAt: READY },
      attempt: { number: 1 },
      runPhase: { name: 'plan' },
      runThread: { text: 'thread-1' },
      ...over.fields,
    },
  });
}

function seed(w: BoardWorld, items: FakeItem[]): void {
  w.state.boards[0]!.items = items;
  w.state.item = items[0]!;
}

function runIn(w: BoardWorld, over: Partial<FakeRun> = {}): FakeRun {
  const run: FakeRun = {
    id: RUN,
    workflow: TASK_WORKFLOW,
    key: `${KEY} ready ${READY}`,
    title: KEY,
    status: 'running',
    tags: [BOARD],
    startedAt: READY,
    end: null,
    ...over,
  };
  w.runs.set(run.id, run);
  return run;
}

const info = (run: FakeRun): RunInfo => ({
  id: run.id,
  key: run.key,
  title: run.title,
  status: run.status,
  tags: [...run.tags],
  startedAt: run.startedAt,
});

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
    told: OLD_CELL,
    ...over,
  };
}

/** The world with the board's review cell changed to `cell`, or removed for `none`. */
function worldWithReview(cell: string = NEW_CELL): BoardWorld {
  const w = boardWorld();
  w.state.readme =
    cell === 'none'
      ? README.replace(`model.review: ${OLD_CELL}\n`, '')
      : README.replace(`model.review: ${OLD_CELL}`, `model.review: ${cell}`);
  w.state.now = '2026-12-13T07:00:02Z';
  w.store.values.set(PROJECT_KEY, { folder: '/work/r' });
  return w;
}

interface SetupOver {
  cell?: string;
  item?: FakeItem;
  threadId?: string;
  threadTitle?: string;
  runThread?: { text: string } | null;
  fields?: FakeItemOver['fields'];
  labels?: string[];
  activeRunId?: string | null;
  pendingBackgroundTasks?: number;
  pendingRequestCount?: number;
  run?: Partial<FakeRun>;
  record?: Partial<RunRecord>;
  comments?: IssueComment[];
  labelEvents?: LabelEvent[];
  stuck?: () => 'ok' | 'dead' | 'unknown';
  threadRead?: boolean;
}

interface Setup {
  w: BoardWorld;
  board: BoardRead;
  item: FakeItem;
  run: FakeRun;
  record: RunRecord;
  read: ItemRead;
  ctx: TickCtx;
}

async function setup(over: SetupOver = {}): Promise<Setup> {
  const w = worldWithReview(over.cell);
  const threadId = over.threadId ?? 'thread-1';
  const item =
    over.item ??
    claimed(ISSUE, {
      fields: {
        runThread: over.runThread === undefined ? { text: threadId } : over.runThread,
        ...over.fields,
      },
      issue: { labels: over.labels ?? [] },
    });
  seed(w, [item]);
  if (over.threadRead !== false) {
    w.threads.set(
      threadId,
      fakeThread({
        id: threadId,
        title: over.threadTitle ?? KEY,
        branch: BRANCH,
        activeRunId: over.activeRunId === undefined ? 'turn-1' : over.activeRunId,
        pendingBackgroundTasks: over.pendingBackgroundTasks ?? 0,
        pendingRequestCount: over.pendingRequestCount ?? 0,
      }),
    );
  }
  const run = runIn(w, over.run);
  const record = recordOf(over.record);
  const board = await readBoardItems(w.deps, BOARD);
  const read: ItemRead = {
    item: board.items[0]!,
    comments: over.comments ?? [],
    labelEvents: over.labelEvents ?? [],
    runs: [info(run)],
    records: [{ runId: run.id, record }],
    thread: null,
    agent: AGENT,
    restartDecisions: [],
  };
  const ctx: TickCtx = {
    deps: w.deps,
    runId: 'tick-1',
    input: { trigger: 'timer' },
    board: { ...board, items: [read.item] },
    settings: parseSettings(w.state.readme).settings,
    boardGaps: [],
    gapped: [],
    repoGaps: [],
    items: [read],
    gate: function* () {},
    stuck: over.stuck ?? (() => 'ok'),
  };
  w.store.values.set(recordKey(run.id), record);
  return { w, board, item, run, record, read, ctx };
}

const tick = (w: BoardWorld, ctx: TickCtx) =>
  driveScript(
    w,
    (function* (): Generator<Op, RunEnd, unknown> {
      yield* refresh(ctx);
      return { outcome: 'completed', issueState: 'OPEN', pullRequest: '' };
    })(),
  );

test('cellOf returns the model.review cell as written, or none', () => {
  const base = parseSettings(README).settings;
  assert.equal(cellOf({ ...base, model: { ...base.model, review: OLD_CELL } }), OLD_CELL);
  assert.equal(cellOf({ ...base, model: { ...base.model, review: null } }), 'none');
});

test('Review model changed during planning: one refresh during one busy turn, the new told cell, and a second tick sends none', async () => {
  const { w, ctx } = await setup();

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0]!.thread, 'thread-1');
  const text = w.sent[0]!.text;
  assert.ok(text.includes(`Run: ${RUN}\n`), text);
  assert.ok(text.includes(`Launch key: ${KEY}\n`), text);
  assert.ok(text.includes('Phase: plan\n'), text);
  assert.ok(text.includes(`Review model: ${NEW_CELL}\n`), text);
  assert.ok(text.includes(` Use ${NEW_CELL} for review.`), text);
  const thread = w.threads.get('thread-1')!;
  assert.deepEqual(thread.messages, []);
  assert.equal(thread.queued?.length, 1);
  const record = await readRecord(w.store, RUN);
  assert.equal(record?.told, NEW_CELL);
  assert.equal(record?.refreshing, 'sent');
  assert.deepEqual(w.gh.writes(), []);

  await tick(w, ctx);
  assert.equal(w.sent.length, 1);
  assert.equal((await readRecord(w.store, RUN))?.told, NEW_CELL);
});

test('Review model removed: the refresh holds Review model: none', async () => {
  const { w, ctx } = await setup({ cell: 'none' });

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  assert.ok(w.sent[0]!.text.includes('Review model: none\n'), w.sent[0]!.text);
  assert.ok(!w.sent[0]!.text.includes('for review'));
  assert.equal((await readRecord(w.store, RUN))?.told, 'none');
  assert.equal((await readRecord(w.store, RUN))?.refreshing, 'sent');
});

test('First planning turn: an empty Run thread finds the one live launch-key thread', async () => {
  const { w, ctx } = await setup({ runThread: null });

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0]!.thread, 'thread-1');
  const record = await readRecord(w.store, RUN);
  assert.equal(record?.told, NEW_CELL);
});

test('Restarted first planning turn: the restart’s own blocked label does not stop the refresh', async () => {
  const key2 = launchKey(REPO, ISSUE, 2);
  const item = claimed(ISSUE, {
    fields: {
      attempt: { number: 2 },
      runThread: null,
      status: { name: 'In progress', updatedAt: READY },
      runPhase: { name: 'plan' },
    },
    issue: { labels: ['blocked'] },
  });
  const threadId = 'thread-2';
  const comments: IssueComment[] = [
    {
      id: 555,
      author: AGENT,
      body: [RESTART_HEAD, 'Attempt: 2', 'Previous thread: thread-1.', 'Reason: dead'].join('\n'),
      createdAt: '2026-12-13T06:00:00Z',
    },
  ];
  const labelEvents: LabelEvent[] = [
    { actor: AGENT, label: 'blocked', action: 'labeled', createdAt: '2026-12-13T05:59:00Z' },
  ];
  const { w, ctx } = await setup({
    item,
    threadId,
    threadTitle: key2,
    run: { key: `${key2} restart 555 try 1`, title: key2 },
    record: { attempt: 2, launchKey: key2 },
    comments,
    labelEvents,
  });

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0]!.thread, threadId);
  assert.ok(w.sent[0]!.text.includes(`Launch key: ${key2}\n`), w.sent[0]!.text);
  assert.equal((await readRecord(w.store, RUN))?.told, NEW_CELL);
});

test('Planning item: the refresh is sent like a task’s', async () => {
  const { w, ctx } = await setup({
    item: claimed(ISSUE, { fields: { phase: { name: 'Planning' }, runThread: { text: 'thread-1' } } }),
  });

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0]!.thread, 'thread-1');
});

for (const [label, over] of [
  ['Run phase implement', { fields: { runPhase: { name: 'implement' } } }],
  ['Run phase care', { fields: { runPhase: { name: 'care' } } }],
  ['the thread is idle', { activeRunId: null }],
  ['the thread waits on a request', { pendingRequestCount: 1 }],
  ['the owner blocked the issue', { labels: ['blocked'] }],
] as const) {
  test(`No refresh when ${label}`, async () => {
    const { w, ctx } = await setup(over as SetupOver);

    await tick(w, ctx);

    assert.deepEqual(w.sent, []);
    const record = await readRecord(w.store, RUN);
    assert.equal(record?.told, OLD_CELL);
    assert.equal(record?.refreshing, undefined);
  });
}

test('No refresh when Stuck judged the item dead', async () => {
  const { w, ctx } = await setup({ stuck: () => 'dead' });

  await tick(w, ctx);

  assert.deepEqual(w.sent, []);
});

test('Plan ended between the read and the send: no told cell on the fresh read sends nothing', async () => {
  const { w, ctx } = await setup();
  w.store.values.set(recordKey(RUN), recordOf({ told: undefined }));

  await tick(w, ctx);

  assert.deepEqual(w.sent, []);
  assert.equal((await readRecord(w.store, RUN))?.refreshing, undefined);
});

test('Several matches of the launch search send nothing', async () => {
  const { w, ctx } = await setup({ runThread: null });
  w.threads.set('thread-2', fakeThread({ id: 'thread-2', title: KEY, branch: BRANCH, activeRunId: 'turn-2' }));

  await tick(w, ctx);

  assert.deepEqual(w.sent, []);
  assert.equal((await readRecord(w.store, RUN))?.told, OLD_CELL);
});

test('A failed launch search sends nothing', async () => {
  const { w, ctx } = await setup({ runThread: null });
  const inner = w.deps.t3;
  w.deps.t3 = async (args, opts) => {
    if (args[0] === 'thread' && args[1] === 'list') {
      return { code: 1, stdout: '', stderr: 'unavailable', timedOut: false };
    }
    return inner(args, opts);
  };

  await tick(w, ctx);

  assert.deepEqual(w.sent, []);
});

test('A failed send is retried on the next tick', async () => {
  const { w, ctx } = await setup();
  const inner = w.deps.t3;
  let attempts = 0;
  w.deps.t3 = async (args, opts) => {
    if (args[0] === 'thread' && args[1] === 'send') {
      attempts += 1;
      if (attempts === 1) return { code: 1, stdout: '', stderr: 'unavailable', timedOut: false };
    }
    return inner(args, opts);
  };

  await tick(w, ctx);

  assert.equal(w.sent.length, 0);
  const afterFirst = await readRecord(w.store, RUN);
  assert.equal(afterFirst?.told, OLD_CELL);
  assert.equal(afterFirst?.refreshing, undefined);

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  const afterSecond = await readRecord(w.store, RUN);
  assert.equal(afterSecond?.told, NEW_CELL);
  assert.equal(afterSecond?.refreshing, 'sent');
});

test('A failed write of the new told cell lets the next tick send the same message again', async () => {
  const { w, ctx } = await setup();
  const update = w.store.update;
  let failed = false;
  w.store.update = (key, fn) => {
    if (failed) return update(key, fn);
    return update(key, (prev) => {
      const next = fn(prev);
      if (
        typeof next === 'object' &&
        next !== null &&
        (next as Partial<RunRecord>).told === NEW_CELL &&
        (next as Partial<RunRecord>).refreshing === 'sent'
      ) {
        failed = true;
        throw new Error('told write failed');
      }
      return next;
    });
  };

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  const afterFirst = await readRecord(w.store, RUN);
  assert.equal(afterFirst?.told, OLD_CELL);
  assert.equal(afterFirst?.refreshing, 'sent');

  await tick(w, ctx);

  assert.equal(w.sent.length, 2);
  const afterSecond = await readRecord(w.store, RUN);
  assert.equal(afterSecond?.told, NEW_CELL);
  assert.equal(afterSecond?.refreshing, 'sent');
});

test('A failed later refresh keeps the earlier sent mark', async () => {
  const { w, ctx } = await setup();
  await tick(w, ctx);
  assert.equal((await readRecord(w.store, RUN))?.refreshing, 'sent');
  w.state.readme = w.state.readme.replace(NEW_CELL, 'e/f#high');
  const inner = w.deps.t3;
  w.deps.t3 = async (args, opts) => {
    if (args[0] === 'thread' && args[1] === 'send') {
      return { code: 1, stdout: '', stderr: 'unavailable', timedOut: false };
    }
    return inner(args, opts);
  };
  await tick(w, ctx);
  const record = await readRecord(w.store, RUN);
  assert.equal(record?.refreshing, 'sent');
  assert.equal(record?.refreshPrior, undefined);
  assert.equal(record?.told, NEW_CELL);
});

test('A failed send records a redacted, cut failure and no token', async () => {
  const { w, ctx } = await setup();
  const inner = w.deps.t3;
  const token = 'https://user:secret-token@example.test/x';
  w.deps.t3 = async (args, opts) => {
    if (args[0] === 'thread' && args[1] === 'send') {
      return {
        code: 1,
        stdout: '',
        stderr: `cannot send to ${token} (${'x'.repeat(400)})`,
        timedOut: false,
      };
    }
    return inner(args, opts);
  };

  const result = await tick(w, ctx);

  const step = result.journal.get(`refresh ${REPO}#${ISSUE} ${BOARD} send`) as { failed?: string };
  assert.ok(typeof step?.failed === 'string', String(step));
  assert.ok(step.failed.includes('t3 thread send: exit 1:'), step.failed);
  assert.ok(step.failed.includes('[redacted]'), step.failed);
  assert.ok(!step.failed.includes('secret-token'), step.failed);
  assert.ok(step.failed.length < 350, String(step.failed.length));
  assert.equal(w.sent.length, 0);
  const record = await readRecord(w.store, RUN);
  assert.equal(record?.refreshing, undefined);
  assert.equal(record?.told, OLD_CELL);
});

test('A failed send leaves told and lets the next item go on', async () => {
  const w = worldWithReview();
  const first = claimed(1, { fields: { runThread: { text: 'thread-1' } } });
  const second = claimed(2, {
    fields: { runThread: { text: 'thread-2' } },
    issue: { body: '<!-- task: o/rfc/2 -->' },
  });
  seed(w, [first, second]);
  const key2 = launchKey(REPO, 2, 1);
  w.threads.set('thread-1', fakeThread({ id: 'thread-1', title: KEY, branch: BRANCH, activeRunId: 'turn-1' }));
  w.threads.set('thread-2', fakeThread({ id: 'thread-2', title: key2, branch: BRANCH, activeRunId: 'turn-2' }));
  const run1 = runIn(w, { id: RUN });
  w.runs.set('run-2', {
    ...run1,
    id: 'run-2',
    key: `${key2} ready ${READY}`,
    title: key2,
  });
  const board = await readBoardItems(w.deps, BOARD);
  const read1: ItemRead = {
    item: board.items[0]!,
    comments: [],
    labelEvents: [],
    runs: [info(run1)],
    records: [{ runId: RUN, record: recordOf() }],
    thread: null,
    agent: AGENT,
    restartDecisions: [],
  };
  const read2: ItemRead = {
    item: board.items[1]!,
    comments: [],
    labelEvents: [],
    runs: [info(w.runs.get('run-2')!)],
    records: [
      {
        runId: 'run-2',
        record: recordOf({ issue: 2, launchKey: key2 }),
      },
    ],
    thread: null,
    agent: AGENT,
    restartDecisions: [],
  };
  w.store.values.set(recordKey(RUN), recordOf());
  w.store.values.set(recordKey('run-2'), recordOf({ issue: 2, launchKey: key2 }));
  const ctx: TickCtx = {
    deps: w.deps,
    runId: 'tick-1',
    input: { trigger: 'timer' },
    board: { ...board, items: [read1.item, read2.item] },
    settings: parseSettings(w.state.readme).settings,
    boardGaps: [],
    gapped: [],
    repoGaps: [],
    items: [read1, read2],
    gate: function* () {},
    stuck: () => 'ok',
  };
  const inner = w.deps.t3;
  w.deps.t3 = async (args, opts) => {
    if (args[0] === 'thread' && args[1] === 'send' && args[2] === 'thread-1') {
      return { code: 1, stdout: '', stderr: 'refused', timedOut: false };
    }
    return inner(args, opts);
  };

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0]!.thread, 'thread-2');
  const failed = await readRecord(w.store, RUN);
  assert.equal(failed?.told, OLD_CELL);
  assert.equal(failed?.refreshing, undefined);
  const sent = await readRecord(w.store, 'run-2');
  assert.equal(sent?.told, NEW_CELL);
  assert.equal(sent?.refreshing, 'sent');
});

for (const [label, patch] of [
  ['the thread is archived', { archived: true }],
  ['the thread has another title', { title: 'renamed by the owner' }],
] as const) {
  test(`No refresh when ${label}`, async () => {
    const { w, ctx } = await setup();
    Object.assign(w.threads.get('thread-1')!, patch);

    await tick(w, ctx);

    assert.deepEqual(w.sent, []);
    assert.equal((await readRecord(w.store, RUN))?.told, OLD_CELL);
  });
}

test('a thread with only background work is working, so the refresh is sent', async () => {
  const { w, ctx } = await setup({ activeRunId: null, pendingBackgroundTasks: 1 });

  await tick(w, ctx);

  assert.equal(w.sent.length, 1);
});
