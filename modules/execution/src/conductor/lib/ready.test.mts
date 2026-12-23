import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardWorld,
  driveBoard,
  driveOps,
  fakeThread,
  type BoardWorld,
  type FakeRun,
} from '../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakeItemOver } from '../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type { BoardRead, Io, Op, RunEnd, Settings, StartResult, TickCtx, TickInput } from './conductor.types.mts';
import { readyItems, start } from './ready.mts';
import { noticeKey } from './notices.mts';
import { runKey } from './run-key.mts';
import { TASK_WORKFLOW } from './server.mts';
import { parseSettings } from './settings.mts';

const READY = '2026-12-13T04:19:46Z';
const CLOCK = '2026-12-13T07:00:00.000Z';

// ---- the Ready rule, start order and Start (tasks.md 5.5 to 5.9) ----

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
/** The name the report gives one issue. */
const at = (n: number): string => `${REPO}#${n}`;
const SETTINGS: Settings = {
  conductor: 'server:env-1',
  boardThread: null,
  maxParallel: 1,
  reviewRounds: 5,
  reconcileMinutes: 30,
  nudgeMinutes: 30,
  maxAttempts: 2,
  model: { plan: 'p', review: 'r', implement: 'i', switch: 's' },
  skill: { planning: null, outline: null, close: null },
};
const README_ONE = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'maxParallel: 1',
  'model.plan: claudeAgent/claude-opus-5-5#high',
  'model.review: claudeAgent/claude-opus-5-5#high',
  'model.implement: claudeAgent/claude-opus-5-5#high',
  'model.switch: claudeAgent/claude-haiku-5-5#low',
  'skill.Planning: my-planning',
  'skill.Outline: my-outline',
  'skill.Close: my-close',
  '```',
].join('\n');

/** A board this server conducts, one repository with a verified project and a keeper folder. */
function readyWorld(maxParallel = 1): BoardWorld {
  const w = boardWorld();
  w.state.readme = README_ONE.replace('maxParallel: 1', `maxParallel: ${maxParallel}`);
  w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
  w.store.values.set(`project-conductor/project/${REPO}`, { folder: '/work/r' });
  return w;
}

/** An item run is told by its Phase alone. */
const itemOver = (phase: string) => ({ fields: { phase: { name: phase } }, issue: { body: 'Text.' } });

/** One item on the world's board, Ready at `READY` unless `status` says otherwise; the author is the owner. */
function addItem(w: BoardWorld, n: number, over: FakeItemOver = {}, status: string | null = 'Ready'): void {
  w.state.boards[0]!.items.push(
    fakeItem(n, {
      ...over,
      issue: { author: 'raidenyn-shadow', body: `<!-- task: o/rfc/${n} -->`, ...over.issue },
      fields: {
        ...over.fields,
        status: over.fields?.status ?? (status === null ? null : { name: status, updatedAt: READY }),
      },
    }),
  );
}

const readOf = (w: BoardWorld): Promise<BoardRead> => readBoardItems(w.deps, BOARD);

/** The `ctx` of one Start over the world's board, as the tick's phase hands it. */
async function ctxOf(w: BoardWorld, input: TickInput = { trigger: 'timer' }): Promise<TickCtx> {
  return {
    deps: w.deps,
    runId: 'tick-1',
    input,
    board: await readOf(w),
    settings: parseSettings(w.state.readme).settings,
    boardGaps: [],
    gapped: [],
    repoGaps: [],
    agent: 'agent-bot',
    claimed: [],
    settled: new Set(),
  };
}

/** Drives `start(ctx)` as the run it is, and answers its result and ops. */
async function startOf(w: BoardWorld, ctx: TickCtx): Promise<{ result: StartResult; ops: Op[] }> {
  const driven = await driveBoard(w, [() => start(ctx) as unknown as Generator<Op, RunEnd, unknown>]);
  const script = driven.scripts[0]!;
  return { result: script.end as unknown as StartResult, ops: script.ops };
}

/** The start ops of one drive. */
const startOps = (ops: Op[]): Extract<Op, { op: 'start' }>[] =>
  ops.filter((op): op is Extract<Op, { op: 'start' }> => op.op === 'start');

/** One run of the world's run list, as a tick started or found it. */
function seedRun(
  w: BoardWorld,
  over: { id: string; key: string; status?: string; title?: string; endedAt?: string },
): void {
  const run: FakeRun = {
    id: over.id,
    workflow: TASK_WORKFLOW,
    key: over.key,
    title: over.title ?? 'raidenyn-shadow/conductor-workflow-scratch#1 attempt 1',
    status: over.status ?? 'waiting',
    tags: [],
    startedAt: CLOCK,
    end: null,
  };
  if (over.endedAt !== undefined) run.endedAt = over.endedAt;
  w.runs.set(run.id, run);
}

/** An item the board shows In progress, whoever works on it. */
function inProgress(w: BoardWorld, n: number, over: FakeItemOver = {}): void {
  addItem(w, n, { ...over, issue: { assignees: ['agent-bot'], ...over.issue } }, 'In progress');
}
const started = async (w: BoardWorld): Promise<string[]> =>
  startOps((await startOf(w, await ctxOf(w))).ops).map((op) => op.key);
const keyFor = (n: number): string => runKey({ repo: REPO, issue: n, attempt: 1, ready: READY });
const reasonFor = (result: StartResult, n: number): string | undefined =>
  'failed' in result ? result.failed : result.report.find((r) => r.issue === at(n))?.reason;

test('Ready items start in repository and issue order', async () => {
  const w = readyWorld();
  addItem(w, 9);
  addItem(w, 3);
  addItem(w, 5, { issue: { repository: 'a/x' } });
  const result = readyItems(await readOf(w), SETTINGS);
  assert.deepEqual(
    result.start.map((item) => `${item.content.repository.nameWithOwner}#${item.content.number}`),
    ['a/x#5', at(3), at(9)],
  );
});

test('a Ready planning item and a Ready plan item start like tasks', async () => {
  const w = readyWorld();
  addItem(w, 2);
  addItem(w, 3, itemOver('Planning'));
  addItem(w, 4, itemOver('Close'));
  const result = readyItems(await readOf(w), SETTINGS);
  assert.deepEqual(
    result.start.map((item) => item.content.number),
    [2, 3, 4],
  );
  assert.equal(
    result.skipped.some((s) => s.reason === 'skipped:item-run'),
    false,
  );
});

test('an issue without a key is Ready by its Status, also with an empty body', async () => {
  const w = readyWorld();
  addItem(w, 2, { issue: { body: '' } });
  addItem(w, 3, { issue: { body: 'Written by hand.' } });
  addItem(w, 4, { isArchived: true });
  const result = readyItems(await readOf(w), SETTINGS);
  assert.deepEqual(
    result.start.map((item) => item.content.number),
    [2, 3],
  );
  assert.equal(result.skipped.find((s) => s.item.content.number === 4)?.reason, 'not-task');
});

test('the Ready rule reports closed, blocked, not-ready and waiting, and admits an outline', async () => {
  const w = readyWorld();
  addItem(w, 2, itemOver('Outline'));
  addItem(w, 4, { issue: { state: 'CLOSED', closedAt: CLOCK } });
  addItem(w, 5, { issue: { blockedBy: [{ number: 9, state: 'OPEN' }] } });
  addItem(w, 6, {}, 'In progress');
  addItem(
    w,
    7,
    {
      issue: { body: '<!-- task: o/rfc/7 -->\n**Ready to start when:** the owner agrees.' },
    },
    'Backlog',
  );
  const reasons = new Map(readyItems(await readOf(w), SETTINGS).skipped.map((s) => [s.item.content.number, s.reason]));
  assert.equal(reasons.has(2), false);
  assert.equal(reasons.get(4), 'closed');
  assert.equal(reasons.get(5), 'blocker-open:#9');
  assert.equal(reasons.get(6), 'not-ready');
  assert.equal(reasons.get(7), 'waiting-for-ready');
});

test('the report names the open blockers and the linked branch', async () => {
  const w = readyWorld();
  addItem(w, 2, {
    issue: {
      blockedBy: [
        { number: 9, state: 'OPEN' },
        { number: 10, state: 'OPEN' },
      ],
    },
  });
  addItem(w, 3, { issue: { linkedBranches: ['feat/3-greet'] } });
  const reasons = new Map(readyItems(await readOf(w), SETTINGS).skipped.map((s) => [s.item.content.number, s.reason]));
  assert.equal(reasons.get(2), 'blocker-open:#9,#10');
  assert.equal(reasons.get(3), 'taken:branch:feat/3-greet');
});

test('a Ready item blocked only by closed issues is Ready', async () => {
  const w = readyWorld();
  addItem(w, 2, { issue: { blockedBy: [{ number: 9, state: 'CLOSED' }] } });
  assert.deepEqual(
    readyItems(await readOf(w), SETTINGS).start.map((item) => item.content.number),
    [2],
  );
});

test('an overflowing or taken item is skipped with the lists and facts that stop it', async () => {
  const w = readyWorld();
  addItem(w, 2, { issue: { labels: Array.from({ length: 21 }, (_, i) => `l${i}`) } });
  addItem(w, 3, { issue: { assignees: ['agent-bot'] } });
  const skipped = readyItems(await readOf(w), SETTINGS).skipped;
  const reasons = new Map(skipped.map((s) => [s.item.content.number, s.reason]));
  assert.equal(reasons.get(2), 'overflow:labels');
  assert.equal(reasons.get(3), 'taken:assignee');
});

test('Taken items are left alone: fork pull requests', async () => {
  const w = readyWorld();
  addItem(w, 2);
  w.state.prs.push({
    number: 11,
    state: 'OPEN',
    headRefName: 'feat/2',
    headRepository: 'fork/r',
    isCrossRepository: true,
    body: '',
    url: 'https://github.com/fork/r/pull/11',
    author: { login: 'stranger' },
    authorAssociation: 'CONTRIBUTOR',
    mergedAt: null,
    closes: true,
  });
  assert.deepEqual(
    readyItems(await readOf(w), SETTINGS).start.map((i) => i.content.number),
    [2],
  );
});

test('a pull request from the repository itself makes the item taken', async () => {
  const w = readyWorld();
  addItem(w, 2);
  w.state.prs.push({
    number: 11,
    state: 'OPEN',
    headRefName: 'feat/2',
    headRepository: REPO,
    isCrossRepository: false,
    body: '',
    url: `https://github.com/${REPO}/pull/11`,
    author: { login: 'stranger' },
    authorAssociation: 'CONTRIBUTOR',
    mergedAt: null,
    closes: true,
  });
  const reasons = new Map(readyItems(await readOf(w), SETTINGS).skipped.map((s) => [s.item.content.number, s.reason]));
  assert.equal(reasons.get(2), 'taken:pr');
});

test('Start starts a Ready task under its run key, its payload and its subject', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result), JSON.stringify(result));
  assert.deepEqual(
    result.started.map((s) => s.issue),
    [at(2)],
  );
  const op = startOps(ops)[0]!;
  assert.equal(op.workflow, TASK_WORKFLOW);
  assert.equal(op.key, runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY }));
  assert.equal(op.subject, `https://github.com/${REPO}/issues/2`);
  assert.deepEqual(op.payload, {
    board: BOARD,
    repo: REPO,
    issue: 2,
    attempt: 1,
    ready: READY,
    project: '/work/r',
    admittedBy: 'tick-1',
  });
  assert.equal(w.runs.size, 1);
});

test('Board renamed before a start: no run is started', async () => {
  const w = readyWorld();
  addItem(w, 3);
  const ctx = await ctxOf(w);
  w.state.hooks = {
    'readme-node': (state) => {
      state.readme = state.readme.replace('server:env-1', 'server:env-2');
    },
  };
  assert.deepEqual(startOps((await startOf(w, ctx)).ops), []);
  assert.deepEqual(w.gh.writes(), []);
});

test('Limit reached', async () => {
  const w = readyWorld(2);
  inProgress(w, 2);
  inProgress(w, 3);
  addItem(w, 4);
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(startOps(ops), []);
  assert.equal(reasonFor(result, 4), 'no free slot');
});

test('without maxParallel two tasks run', async () => {
  const w = readyWorld();
  w.state.readme = w.state.readme.replace('maxParallel: 1\n', '');
  inProgress(w, 2);
  addItem(w, 3);
  addItem(w, 4);
  assert.deepEqual(await started(w), [keyFor(3)]);
});

test('Task that waits for an answer keeps its slot', async () => {
  const w = readyWorld();
  inProgress(w, 2, { fields: { runThread: { text: 't2' } } });
  w.threads.set('t2', fakeThread({ id: 't2', pendingRequestCount: 1 }));
  addItem(w, 3);
  assert.deepEqual(await started(w), []);
});

test('Item moved by hand frees its slot, though its thread is open and its run unfinished', async () => {
  const w = readyWorld();
  addItem(w, 2, { issue: { assignees: ['agent-bot'] }, fields: { runThread: { text: 't2' } } }, 'Backlog');
  w.threads.set('t2', fakeThread({ id: 't2' }));
  seedRun(w, { id: 'run-2', key: keyFor(2), title: `${at(2)} attempt 1` });
  addItem(w, 3);
  assert.deepEqual(await started(w), [keyFor(3)]);
});

test('Item the owner works on takes a slot', async () => {
  const w = readyWorld();
  inProgress(w, 2, { issue: { assignees: ['raidenyn-shadow'] } });
  addItem(w, 3);
  assert.deepEqual(await started(w), []);
});

test('an item in review takes a slot', async () => {
  const w = readyWorld();
  addItem(w, 2, { issue: { assignees: ['agent-bot'] } }, 'In review');
  addItem(w, 3);
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(startOps(ops), []);
  assert.equal(reasonFor(result, 3), 'no free slot');
});

test('Merged task not moved takes no slot, and neither does an archived item', async () => {
  const w = readyWorld();
  inProgress(w, 2, { issue: { state: 'CLOSED' } });
  inProgress(w, 3, { isArchived: true });
  addItem(w, 4);
  assert.deepEqual(await started(w), [keyFor(4)]);
});

test('First Ready task cannot start here: the second starts, and the board thread gets one notice', async () => {
  const w = readyWorld();
  w.state.readme = w.state.readme.replace('maxParallel: 1', 'maxParallel: 1\nboardThread: board-1');
  w.threads.set('board-1', fakeThread({ id: 'board-1' }));
  addItem(w, 2, { issue: { title: 'Greet' } });
  addItem(w, 3);
  w.localBranches.set('feat/2-greet', '/t3/w/old');
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(
    startOps(ops).map((op) => op.key),
    [keyFor(3)],
  );
  const reason = 'the branch feat/2-greet exists on this machine already, in the worktree /t3/w/old';
  assert.equal(reasonFor(result, 2), reason);
  await startOf(w, await ctxOf(w));
  assert.equal(w.sent.length, 1);
  assert.ok(w.sent[0]!.text.includes(reason));
  assert.deepEqual(w.store.values.get(noticeKey(REPO, 2)), ['left branch feat/2-greet']);
});

for (const [name, hold, over, need] of [
  ['an item run whose board names no skill', 'no-skill', itemOver('Planning'), '`skill.Planning: <skill>`'],
  [
    'a plan item without Phase Close',
    'phase-not-close',
    { issue: { body: '<!-- plan: o/rfc -->\nPlan.' } },
    'set its Phase to `Close`',
  ],
] as const) {
  test(`${name} takes no slot, and two ticks send one notice`, async () => {
    const w = readyWorld();
    w.state.readme = w.state.readme
      .replace('maxParallel: 1', 'maxParallel: 1\nboardThread: board-1')
      .replace('skill.Planning: my-planning\n', '');
    w.threads.set('board-1', fakeThread({ id: 'board-1' }));
    addItem(w, 2, over);
    addItem(w, 3);
    const { result, ops } = await startOf(w, await ctxOf(w));
    assert.equal(reasonFor(result, 2), hold);
    assert.deepEqual(
      startOps(ops).map((op) => op.key),
      [keyFor(3)],
    );
    await startOf(w, await ctxOf(w));
    assert.equal(w.sent.length, 1);
    assert.ok(w.sent[0]!.text.includes(need), w.sent[0]!.text);
    assert.deepEqual(w.store.values.get(noticeKey(REPO, 2)), [hold]);
  });
}

test('an untrusted item run without a skill is reported as untrusted and sends no notice', async () => {
  const w = readyWorld();
  w.state.readme = w.state.readme.replace('maxParallel: 1', 'maxParallel: 1\nboardThread: board-1');
  w.threads.set('board-1', fakeThread({ id: 'board-1' }));
  w.state.readme = w.state.readme.replace('skill.Planning: my-planning\n', '');
  addItem(w, 2, { fields: { phase: { name: 'Planning' } }, issue: { author: 'stranger' } });
  const { result } = await startOf(w, await ctxOf(w));
  assert.equal(reasonFor(result, 2), 'untrusted');
  assert.equal(w.sent.length, 0);
});

test('a git call that fails holds back its own item only', async () => {
  const w = readyWorld();
  addItem(w, 2, { issue: { title: 'Greet' } });
  addItem(w, 3);
  const { git } = w;
  w.deps.git = async (args, opts) =>
    args.at(-1) === 'refs/heads/feat/2-greet'
      ? { code: 128, stdout: '', stderr: 'broken', timedOut: false }
      : git(args, opts);
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(
    startOps(ops).map((op) => op.key),
    [keyFor(3)],
  );
  assert.match(reasonFor(result, 2) ?? '', /git show-ref: exit 128/);
});

test('Refused run retried', async () => {
  const w = readyWorld();
  addItem(w, 2);
  seedRun(w, { id: 'run-refused', key: keyFor(2), status: 'skipped' });
  assert.deepEqual(await started(w), [`${keyFor(2)} try 2`]);
});

test('every ended run under the key counts as a try, and a key that only starts alike does not', async () => {
  const w = readyWorld();
  addItem(w, 2);
  seedRun(w, { id: 'run-a', key: keyFor(2), status: 'skipped' });
  seedRun(w, { id: 'run-b', key: `${keyFor(2)} try 2`, status: 'stopped' });
  seedRun(w, { id: 'run-c', key: `${keyFor(2)}0`, status: 'cancelled' });
  assert.deepEqual(await started(w), [`${keyFor(2)} try 3`]);
});

for (const status of ['waiting', 'running', 'paused', 'cancelled']) {
  test(`a ${status} second try starts nothing, whatever ended before it`, async () => {
    const w = readyWorld();
    addItem(w, 2);
    seedRun(w, { id: 'run-a', key: keyFor(2), status: 'stopped' });
    seedRun(w, { id: 'run-b', key: `${keyFor(2)} try 2`, status });
    assert.deepEqual(await started(w), []);
  });
}

/** Start runs of issue 2 that failed, each under a Ready stamp of its own, as a release leaves it. */
function failedStarts(w: BoardWorld, ...ended: string[]): void {
  ended.forEach((endedAt, i) => {
    const key = runKey({ repo: REPO, issue: 2, attempt: 1, ready: `2026-12-12T0${i}:00:00Z` });
    seedRun(w, { id: `failed-${i}`, key, status: 'stopped', endedAt });
  });
}

test('Start keeps failing: the item waits, and the next Ready task gets the slot', async () => {
  const w = readyWorld();
  addItem(w, 2);
  addItem(w, 3);
  failedStarts(w, '2026-12-13T06:50:00.000Z', '2026-12-13T06:55:00.000Z');
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(
    startOps(ops).map((op) => op.key),
    [keyFor(3)],
  );
  assert.equal(reasonFor(result, 2), '2 starts failed; the next try is after 2026-12-13T07:05:00.000Z');
});

test('the pause after failed starts grows to an hour, and one failure or an old one makes none', async () => {
  const at = (minute: number): string => new Date(Date.parse(CLOCK) - minute * 60_000).toISOString();
  for (const [ended, starts] of [
    [[at(1)], 1],
    [[at(30), at(9)], 0],
    [[at(30), at(11)], 1],
    [[at(60), at(30), at(19)], 0],
    [[at(60), at(30), at(21)], 1],
    [[at(400), at(300), at(200), at(100), at(90), at(59)], 0],
    [[at(400), at(300), at(200), at(100), at(90), at(61)], 1],
    [[at(25 * 60), at(1)], 1],
  ] as const) {
    const w = readyWorld();
    addItem(w, 2);
    failedStarts(w, ...ended);
    assert.equal((await started(w)).length, starts, ended.join(' '));
  }
});

test('Owner names the waiting item in another case: it starts at once and is reported once', async () => {
  const w = readyWorld();
  addItem(w, 2);
  failedStarts(w, '2026-12-13T06:50:00.000Z', '2026-12-13T06:55:00.000Z');
  const issue = at(2).toUpperCase();
  const { result, ops } = await startOf(w, await ctxOf(w, { trigger: 'hand', board: BOARD, issue }));
  assert.equal(startOps(ops).length, 1);
  assert.ok(!('failed' in result));
  assert.deepEqual(result.report[0], { issue: at(2), started: true });
  assert.ok(!result.report.some((line) => line.issue === issue));
});

test('Owner names the waiting item: it starts at once', async () => {
  const w = readyWorld();
  addItem(w, 2);
  failedStarts(w, '2026-12-13T06:50:00.000Z', '2026-12-13T06:55:00.000Z');
  const { ops } = await startOf(w, await ctxOf(w, { trigger: 'hand', board: BOARD, issue: at(2) }));
  assert.equal(startOps(ops).length, 1);
});

test('Cancelled before the claim: no start on the same stamp, a start on the next Ready', async () => {
  const w = readyWorld();
  addItem(w, 2);
  seedRun(w, { id: 'run-cancelled', key: keyFor(2), status: 'cancelled' });
  const first = await startOf(w, await ctxOf(w));
  assert.deepEqual(startOps(first.ops), []);
  assert.equal(reasonFor(first.result, 2), 'the owner cancelled it');
  w.state.boards[0]!.items.find((i) => i.issue.number === 2)!.fields.status = {
    name: 'Ready',
    updatedAt: '2026-12-13T05:00:00Z',
  };
  assert.equal((await started(w)).length, 1);
});

test('three Ready tasks with two slots: exactly the first two start', async () => {
  const w = readyWorld(2);
  addItem(w, 2);
  addItem(w, 3);
  addItem(w, 4);
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(
    result.started.map((s) => s.issue),
    [at(2), at(3)],
  );
  assert.equal(startOps(ops).length, 2);
  assert.equal(result.report.find((r) => r.issue === at(4))?.reason, 'no free slot');
});

test('Hint on the second Ready task: the first starts, and the result says the named one waits', async () => {
  const w = readyWorld();
  addItem(w, 2);
  addItem(w, 3);
  const { result, ops } = await startOf(w, await ctxOf(w, { trigger: 'hand', board: BOARD, issue: at(3) }));
  assert.ok(!('failed' in result));
  assert.deepEqual(
    result.started.map((s) => s.issue),
    [at(2)],
  );
  assert.deepEqual(result.report[0], { issue: at(3), started: false, reason: 'no free slot' });
  assert.equal(startOps(ops).length, 1);
});

test('Hint on a task that is not Ready: nothing starts for it and the result says why', async () => {
  const w = readyWorld();
  addItem(w, 2);
  addItem(
    w,
    3,
    {
      issue: { body: '<!-- task: o/rfc/3 -->\n**Ready to start when:** the owner agrees.' },
    },
    'Backlog',
  );
  const { result } = await startOf(w, await ctxOf(w, { trigger: 'hand', board: BOARD, issue: at(3) }));
  assert.ok(!('failed' in result));
  assert.deepEqual(result.report[0], { issue: at(3), started: false, reason: 'waiting-for-ready' });
});

test('a board with a task, a planning item and a plan item all Ready starts the first and holds the rest', async () => {
  const w = readyWorld();
  addItem(w, 2);
  addItem(w, 3, itemOver('Planning'));
  addItem(w, 4, itemOver('Close'));
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(
    result.started.map((s) => s.issue),
    [at(2)],
  );
  assert.equal(startOps(ops).length, 1);
  for (const n of [3, 4]) {
    const line: { reason?: string } | undefined = result.report.find((r) => r.issue === at(n));
    assert.equal(line?.reason, 'no free slot', at(n));
  }
});

test('Ready plan item and Ready outline start on the same terms as a task', async () => {
  const w = readyWorld();
  addItem(w, 4, itemOver('Close'));
  const first = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in first.result));
  assert.deepEqual(
    first.result.started.map((s) => s.issue),
    [at(4)],
  );
  assert.equal(startOps(first.ops).length, 1);

  const outline = readyWorld();
  addItem(outline, 2, itemOver('Outline'));
  const second = await startOf(outline, await ctxOf(outline));
  assert.ok(!('failed' in second.result));
  assert.deepEqual(
    second.result.started.map((s) => s.issue),
    [at(2)],
  );
  assert.equal(startOps(second.ops).length, 1);
});

test('Trusted issues only: an edit by a stranger stops the start', async () => {
  const w = readyWorld();
  addItem(w, 2, { issue: { edits: [{ id: 'e1', editor: 'stranger', deletedAt: null }] } });
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
  assert.equal(result.report.find((r) => r.issue === at(2))?.reason, 'untrusted');
});

test('a launch-key thread makes the item taken before any start', async () => {
  const w = readyWorld();
  addItem(w, 2);
  w.threads.set('thread-old', fakeThread({ id: 'thread-old', title: `${REPO}#2 attempt 1` }));
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
  assert.equal(result.report.find((r) => r.issue === at(2))?.reason, 'taken:thread:thread-old');
});

test('a thread with another title does not make the item taken', async () => {
  const w = readyWorld();
  addItem(w, 2);
  w.threads.set('thread-other', fakeThread({ id: 'thread-other', title: 'another task' }));
  const { ops } = await startOf(w, await ctxOf(w));
  assert.equal(startOps(ops).length, 1);
});

test('an unfinished run under the key is reported as unfinished, not as the owner’s decision', async () => {
  const w = readyWorld(2);
  addItem(w, 2);
  const plain = runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY });
  seedRun(w, { id: 'run-waiting', key: plain, status: 'waiting' });
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
  assert.equal(result.report.find((r) => r.issue === at(2))?.reason, 'a run under the key is unfinished');
});

test('a whole-board preflight gap skips every start', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const ctx = await ctxOf(w);
  ctx.boardGaps = ['plan model: the instance `claudeAgent` does not offer `not-a-model`'];
  const { result, ops } = await startOf(w, ctx);
  assert.deepEqual(startOps(ops), []);
  assert.deepEqual(result, { started: [], report: [] });
});

test('a board field gap skips every start', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const ctx = await ctxOf(w);
  ctx.board = { ...ctx.board, fields: { gap: 'The board holds no Run thread field.' } };
  const { result, ops } = await startOf(w, ctx);
  assert.deepEqual(startOps(ops), []);
  assert.deepEqual(result, { started: [], report: [] });
});

test('a repository preflight gap skips its Ready items and names the repository', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const ctx = await ctxOf(w);
  ctx.gapped = [REPO];
  const { result, ops } = await startOf(w, ctx);
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
  assert.equal(result.report.find((r) => r.issue === at(2))?.reason, `gap:${REPO}`);
});

test('a Ready item whose repository has no T3 project is reported and not started', async () => {
  const w = readyWorld();
  w.store.values.delete(`project-conductor/project/${REPO}`);
  addItem(w, 2);
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
  assert.equal(result.report.find((r) => r.issue === at(2))?.reason, `no-project:${REPO}`);
});

test('a failed run lookup starts nothing on this tick', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const ctx = await ctxOf(w);
  const io: Io = {
    store: w.store,
    runs: async () => {
      throw new Error('runs failed');
    },
  };
  const driven = await driveOps(start(ctx) as unknown as Generator<Op, RunEnd, unknown>, { agent: {} }, new Map(), io);
  assert.deepEqual(driven.end, { failed: 'runs failed' });
  assert.deepEqual(startOps(driven.ops), []);
  assert.equal(w.runs.size, 0);
});

// ---- Important 3: one shared admission rule for the look and Start ----

test('Important 3: a Ready task with an unknown or empty Phase is started', async () => {
  const w = readyWorld(2);
  addItem(w, 2, { fields: { phase: { name: 'Other' } } });
  addItem(w, 3, { fields: { phase: null } });
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(
    result.started.map((s) => s.issue),
    [at(2), at(3)],
  );
  assert.equal(startOps(ops).length, 2);
});

test('Important 3: a Ready task starts with model.switch unresolved and a verified project', async () => {
  const w = readyWorld();
  w.state.readme = README_ONE.replace('model.switch: claudeAgent/claude-haiku-5-5#low\n', '');
  addItem(w, 2);
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(
    result.started.map((s) => s.issue),
    [at(2)],
  );
  assert.equal(startOps(ops).length, 1);
});
