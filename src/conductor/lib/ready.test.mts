import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardWorld,
  driveBoard,
  driveOps,
  fakeThread,
  keyLedger,
  type BoardWorld,
  type FakeRun,
} from '../../../tests/support/conductor/fake-driver.mts';
import { boardState, fakeGitHub, fakeItem, type FakeItemOver } from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import { readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  Deps,
  Io,
  Op,
  RunEnd,
  RunInfo,
  RunRecord,
  Settings,
  StartResult,
  ThreadState,
  TickCtx,
  TickInput,
} from './conductor.types.mts';
import { inUse, nextTry, readInUse, readyItems, start } from './ready.mts';
import { runKey } from './run-key.mts';
import { TASK_WORKFLOW } from './server.mts';
import { parseSettings } from './settings.mts';

const AGENT = 'agent-bot';
const READY = '2026-12-13T04:19:46Z';
const CLOCK = '2026-12-13T07:00:00.000Z';

/** One board item as the count reads it: an issue with its assignment, labels and Run thread. */
function item(over: {
  number: number;
  assigned?: boolean;
  assignee?: string;
  runThread?: string;
  labels?: string[];
  state?: 'OPEN' | 'CLOSED';
  archived?: boolean;
  repo?: string;
}): BoardItem {
  const repo = over.repo ?? 'o/r';
  const labels = over.labels ?? [];
  const assignee = over.assignee ?? AGENT;
  return {
    id: `PVTI_item_${over.number}`,
    type: 'ISSUE',
    isArchived: over.archived ?? false,
    status: { name: 'Ready', updatedAt: READY },
    phase: null,
    runPhase: null,
    attempt: null,
    runThread: over.runThread === undefined ? null : { text: over.runThread },
    content: {
      id: `I_issue_${over.number}`,
      number: over.number,
      title: `Task ${over.number}`,
      state: over.state ?? 'OPEN',
      closedAt: null,
      body: `<!-- task: o/rfc/m/${over.number} -->\nGoal: ${over.number}.`,
      repository: { nameWithOwner: repo, owner: { login: 'o' } },
      milestone: null,
      author: { login: 'o' },
      assignees: {
        totalCount: over.assigned === true ? 1 : 0,
        nodes: over.assigned === true ? [{ login: assignee }] : [],
      },
      labels: { totalCount: labels.length, nodes: labels.map((name) => ({ name })) },
      blockedBy: { totalCount: 0, nodes: [] },
      linkedBranches: { totalCount: 0, nodes: [] },
      closedByPullRequestsReferences: { totalCount: 0, nodes: [] },
      userContentEdits: { totalCount: 0, nodes: [] },
      editIds: [],
    },
  };
}

/** A run of `project-conductor-task` as the run list reports it. */
function run(over: Partial<RunInfo> & { title: string }): RunInfo {
  return { id: `run-${over.title}`, key: '', status: 'running', tags: [], startedAt: CLOCK, ...over };
}

const live = (entries: [string, ThreadState][]): Map<string, ThreadState> => new Map(entries);

test('Blocked task keeps its slot', () => {
  const blocked = item({ number: 7, assigned: true, runThread: 'thread-7', labels: ['blocked'] });
  const waiting = item({ number: 8 });
  const count = inUse({ items: [blocked, waiting], threads: live([['thread-7', 'live']]), runs: [], agent: AGENT });
  assert.equal(count, 1);
});

test('Thread state cannot be read', () => {
  const blocked = item({ number: 7, assigned: true, runThread: 'thread-7' });
  const count = inUse({ items: [blocked], threads: live([['thread-7', 'unknown']]), runs: [], agent: AGENT });
  assert.equal(count, 1);
});

test('a settled or archived thread frees the slot even while the agent is assigned', () => {
  for (const state of ['settled', 'archived'] as const) {
    const taken = item({ number: 7, assigned: true, runThread: 'thread-7' });
    const ready = item({ number: 8 });
    const count = inUse({ items: [taken, ready], threads: live([['thread-7', state]]), runs: [], agent: AGENT });
    assert.equal(count, 0, state);
  }
});

test('a stopped run keeps its slot while its thread is live', () => {
  const claimed = item({ number: 7, assigned: true, runThread: 'thread-7' });
  const ended = run({ title: 'o/r#7 attempt 1', status: 'stopped', endedAt: CLOCK });
  const count = inUse({ items: [claimed], threads: live([['thread-7', 'live']]), runs: [ended], agent: AGENT });
  assert.equal(count, 1);
});

test('an item that is not the agent, closed, archived or bare counts nothing', () => {
  const items = [
    item({ number: 1, assigned: true, assignee: 'someone' }),
    item({ number: 2, assigned: true, state: 'CLOSED' }),
    item({ number: 3, assigned: true, archived: true }),
    item({ number: 4 }),
  ];
  assert.equal(inUse({ items, threads: live([]), runs: [], agent: AGENT }), 0);
});

test('an unfinished run counts its item once even when the thread is no longer there', () => {
  const ready = item({ number: 8 });
  const running = run({ title: 'o/r#8 attempt 1', status: 'waiting' });
  const second = run({ id: 'run-x', title: 'o/r#8 attempt 1', key: 'o/r#8 attempt 1 ready x', status: 'paused' });
  const count = inUse({ items: [ready], threads: live([]), runs: [running, second], agent: AGENT });
  assert.equal(count, 1);
});

test('an unfinished run the board does not hold counts once', () => {
  const running = run({ title: 'o/r#99 attempt 1' });
  assert.equal(inUse({ items: [], threads: live([]), runs: [running], agent: AGENT }), 1);
});

test('only an unfinished run counts', () => {
  const items = [item({ number: 8 })];
  const ended = ['completed', 'stopped', 'skipped', 'cancelled'].map((status) =>
    run({ id: `run-${status}`, title: 'o/r#8 attempt 1', status, endedAt: CLOCK }),
  );
  assert.equal(inUse({ items, threads: live([]), runs: ended, agent: AGENT }), 0);
});

test('leaveOut leaves out the run and its item', () => {
  const claimed = item({ number: 7, assigned: true, runThread: 'thread-7' });
  const own = run({ title: 'o/r#7 attempt 1', tags: ['board'] });
  const read = { items: [claimed], threads: live([['thread-7', 'live']]), runs: [own], agent: AGENT };
  assert.equal(inUse(read), 1);
  assert.equal(inUse(read, { runId: own.id, item: claimed.id }), 0);
});

test('a run of the item left out is left out too', () => {
  const claimed = item({ number: 7, assigned: true, runThread: 'thread-7' });
  const own = run({ title: 'o/r#7 attempt 1', tags: ['board'] });
  const again = run({ id: 'run-again', title: 'o/r#7 attempt 2', tags: ['board'] });
  const read = { items: [claimed], threads: live([['thread-7', 'live']]), runs: [own, again], agent: AGENT };
  assert.equal(inUse(read, { item: claimed.id }), 0);
});

test('several runs of one absent issue count once', () => {
  const first = run({ title: 'o/r#99 attempt 1' });
  const second = run({ id: 'run-other', title: 'o/r#99 attempt 1', key: 'o/r#99 attempt 1 ready x' });
  assert.equal(inUse({ items: [], threads: live([]), runs: [first, second], agent: AGENT }), 1);
});

/** A board whose only item is the fixture issue 1, Ready at `READY`. */
function board() {
  const state = boardState();
  state.item.fields.status = { name: 'Ready', updatedAt: READY };
  return state;
}

function depsOf(state: ReturnType<typeof board>, t3: ReturnType<typeof fakeCaller>): Deps {
  return {
    gh: fakeGitHub(state),
    git: fakeCaller([]),
    t3,
    readFile: async () => '',
    now: fakeClock(CLOCK),
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: '',
    nonce: () => 'nonce-1',
  };
}

test('a run under a Ready item’s run key counts though it is not tagged yet', async () => {
  const state = board();
  const io = { store: fakeKeyStore(), runs: async () => [run({ title: 'o/r#8 attempt 1', status: 'waiting' })] };
  const count = await readInUse(depsOf(state, fakeCaller([])), io, `https://github.com/users/o/projects/1`, [
    'o/r#8 attempt 1 ready x',
  ]);
  assert.equal(count, 1);
});

test('a thread that cannot be read counts the item', async () => {
  const state = board();
  state.item.issue.assignees = [AGENT];
  state.item.fields.runThread = { text: 'thread-1' };
  const t3 = fakeCaller([[/^thread show/, { code: 1, stderr: 'thread 1 not found' }]]);
  const io = { store: fakeKeyStore(), runs: async () => [] };
  const count = await readInUse(depsOf(state, t3), io, `https://github.com/users/o/projects/1`, []);
  assert.equal(count, 1);
});

test('a settled thread frees the slot on a fresh board read', async () => {
  const state = board();
  state.item.issue.assignees = [AGENT];
  state.item.fields.runThread = { text: 'thread-1' };
  const t3 = fakeCaller([
    [
      /^thread show/,
      {
        stdout: JSON.stringify({
          thread: { threadId: 'thread-1', title: 't', archived: false, settled: true },
          messages: [],
        }),
      },
    ],
  ]);
  const io = { store: fakeKeyStore(), runs: async () => [] };
  const count = await readInUse(depsOf(state, t3), io, `https://github.com/users/o/projects/1`, []);
  assert.equal(count, 0);
});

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
  maxAttempts: 2,
  model: { plan: 'p', review: 'r', implement: 'i', switch: 's' },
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
    items: [],
    gate: function* (): Generator<Op, void, unknown> {},
    stuck: () => 'unknown',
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
function seedRun(w: BoardWorld, over: { id: string; key: string; status?: string; title?: string }): void {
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
  w.runs.set(run.id, run);
}

/** One run record of the world's store, holding a claim of no writes unless `over` says otherwise. */
function putRecord(w: BoardWorld, runId: string, issue: number, over: Partial<RunRecord> = {}): void {
  const record: RunRecord = {
    board: BOARD,
    repo: REPO,
    issue,
    attempt: 1,
    launchKey: `${REPO}#${issue} attempt 1`,
    acquired: [],
    isRestart: false,
    claim: 'none',
    ...over,
  };
  w.store.values.set(`project-conductor/run/${runId}`, record);
}

/** A claimed item: assigned to the agent, with a live or given thread, in the status it has. */
function claimItem(
  w: BoardWorld,
  n: number,
  thread: string,
  state: 'live' | 'archived' | 'unknown' | 'unreadable',
  status = 'In progress',
): void {
  addItem(w, n, { issue: { assignees: ['agent-bot'] }, fields: { runThread: { text: thread } } }, status);
  const item = w.state.boards[0]!.items.find((i) => i.issue.number === n)!;
  item.fields.status = { name: status === 'Ready' ? 'Ready' : status, updatedAt: READY };
  if (state === 'unreadable') w.threads.set(thread, fakeThread({ id: thread, unreadable: true }));
  else if (state !== 'unknown') w.threads.set(thread, fakeThread({ id: thread, archived: state === 'archived' }));
}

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
  addItem(w, 3, { fields: { phase: { name: 'Planning' } } });
  addItem(w, 4, { issue: { body: '<!-- plan: scratch-rfc/m1 -->\nPlan.' } });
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

test('a Ready plan item in another Phase is admitted, and Outline comes first', async () => {
  const w = readyWorld();
  addItem(w, 3, {
    issue: { body: '<!-- plan: scratch-rfc/m1 -->\nPlan.' },
    fields: { phase: { name: 'Other' } },
  });
  addItem(w, 4, {
    issue: { body: '<!-- plan: scratch-rfc/m2 -->\nPlan.' },
    fields: { phase: { name: 'Outline' } },
  });
  const result = readyItems(await readOf(w), SETTINGS);
  assert.deepEqual(
    result.start.map((item) => item.content.number),
    [3],
  );
  const reasons = new Map(result.skipped.map((s) => [s.item.content.number, s.reason]));
  assert.equal(reasons.get(4), 'outline');
});

test('the Ready rule reports outline, keyless, closed, blocked, not-ready and waiting', async () => {
  const w = readyWorld();
  addItem(w, 2, { fields: { phase: { name: 'Outline' } } });
  addItem(w, 3, { issue: { body: 'no task key here' } });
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
  assert.equal(reasons.get(2), 'outline');
  assert.equal(reasons.get(3), 'not-task');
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

test('nextTry gives 1 with no run, then one more than every try that ended before its claim', () => {
  const one = item({ number: 7 });
  const plain = runKey({ repo: 'o/r', issue: 7, attempt: 1, ready: READY });
  assert.equal(nextTry([], new Map(), one), 1);
  const first = run({ id: 'run-a', title: 'o/r#7 attempt 1', key: plain, status: 'skipped' });
  const second = run({ id: 'run-b', title: 'o/r#7 attempt 1', key: `${plain} try 2`, status: 'stopped' });
  assert.equal(nextTry([first], new Map(), one), 2);
  assert.equal(nextTry([first, second], new Map(), one), 3);
  assert.equal(nextTry([first], new Map([['run-a', record({ claim: 'none' })]]), one), 2);
});

test('nextTry is null after the owner cancelled or stopped the key, and while a run is unfinished', () => {
  const one = item({ number: 7 });
  const plain = runKey({ repo: 'o/r', issue: 7, attempt: 1, ready: READY });
  const ended = run({ id: 'run-a', title: 'o/r#7 attempt 1', key: plain, status: 'cancelled' });
  const running = run({ id: 'run-b', title: 'o/r#7 attempt 1', key: plain, status: 'waiting' });
  assert.equal(nextTry([ended], new Map([['run-a', record({ ownerCancel: true })]]), one), null);
  assert.equal(nextTry([ended], new Map([['run-a', record({ ownerStop: true })]]), one), null);
  assert.equal(nextTry([ended], new Map([['run-a', record({ stopCode: 'owner-stop' })]]), one), null);
  // Cancelled before its first step: no record was written, and the key is still held.
  assert.equal(nextTry([ended], new Map(), one), null);
  assert.equal(nextTry([running], new Map(), one), null);
});

test('nextTry counts a claimed run only after its leftover release found the claim gone', () => {
  const one = item({ number: 7 });
  const plain = runKey({ repo: 'o/r', issue: 7, attempt: 1, ready: READY });
  const claimed = run({ id: 'run-a', title: 'o/r#7 attempt 1', key: plain, status: 'stopped' });
  assert.equal(nextTry([claimed], new Map([['run-a', record({ claim: 'partial' })]]), one), null);
  const released = record({
    claim: 'complete',
    release: { done: 'released' } as RunRecord['release'],
  });
  assert.equal(nextTry([claimed], new Map([['run-a', released]]), one), 2);
  const kept = record({ claim: 'complete', release: { done: 'kept' } as RunRecord['release'] });
  assert.equal(nextTry([claimed], new Map([['run-a', kept]]), one), null);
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

test('Limit 1 with an unclaimed run: the second Ready task is not started', async () => {
  const w = readyWorld();
  addItem(w, 2);
  addItem(w, 3);
  seedRun(w, { id: 'run-2', key: runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY }) });
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
});

test('Run queued behind another tick: the untagged run is found and counted', async () => {
  const w = readyWorld();
  addItem(w, 2);
  addItem(w, 3);
  const queued = runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY });
  seedRun(w, { id: 'run-queued', key: queued, title: `${at(2)} attempt 1` });
  const { ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(startOps(ops), []);
});

test('Blocked task keeps its slot, and an archived thread frees it', async () => {
  for (const [state, expected] of [
    ['live', 0],
    ['archived', 1],
  ] as const) {
    const w = readyWorld();
    claimItem(w, 2, 'thread-2', state);
    w.state.boards[0]!.items.find((i) => i.issue.number === 2)!.issue.labels = ['blocked'];
    addItem(w, 3);
    const { ops } = await startOf(w, await ctxOf(w));
    assert.equal(startOps(ops).length, expected, state);
  }
});

test('Thread state cannot be read: the item counts and nothing starts', async () => {
  const w = readyWorld();
  claimItem(w, 2, 'thread-2', 'unknown');
  addItem(w, 3);
  const { ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(startOps(ops), []);
});

test('a stopped run keeps its slot while its thread is live', async () => {
  const w = readyWorld();
  claimItem(w, 2, 'thread-2', 'live');
  putRecord(w, 'run-1', 2, { claim: 'complete', outcome: 'stopped' });
  addItem(w, 3);
  const { ops } = await startOf(w, await ctxOf(w));
  assert.deepEqual(startOps(ops), []);
});

test('Refused run retried: a run ended before its first claim write gives the next try', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const plain = runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY });
  seedRun(w, { id: 'run-refused', key: plain, status: 'skipped' });
  putRecord(w, 'run-refused', 2, { claim: 'none', outcome: 'skipped' });
  const { ops } = await startOf(w, await ctxOf(w));
  assert.equal(startOps(ops)[0]?.key, `${plain} try 2`);
});

test('Assignment undone by the owner: a partial claim released completely starts under the next try', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const plain = runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY });
  seedRun(w, { id: 'run-gone', key: plain, status: 'stopped' });
  putRecord(w, 'run-gone', 2, {
    claim: 'partial',
    outcome: 'stopped',
    release: { done: 'released' } as RunRecord['release'],
  });
  const { ops } = await startOf(w, await ctxOf(w));
  assert.equal(startOps(ops)[0]?.key, `${plain} try 2`);
});

test('Owner cancelled before the claim: no start on the same stamp, a start on the next Ready', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const plain = runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY });
  seedRun(w, { id: 'run-cancelled', key: plain, status: 'cancelled' });
  putRecord(w, 'run-cancelled', 2, { claim: 'none', outcome: 'cancelled', ownerCancel: true });
  const first = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in first.result));
  assert.deepEqual(startOps(first.ops), []);
  assert.equal(first.result.report.find((r) => r.issue === at(2))?.reason, 'the owner cancelled or stopped it');
  // The owner moves it away and back to Ready: a new stamp, a new key, and a start.
  w.state.boards[0]!.items.find((i) => i.issue.number === 2)!.fields.status = {
    name: 'Ready',
    updatedAt: '2026-12-13T05:00:00Z',
  };
  const second = await startOf(w, await ctxOf(w));
  assert.equal(startOps(second.ops).length, 1);
});

test('Owner cancelled before the first step: no record, and no start on the same stamp', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const plain = runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY });
  seedRun(w, { id: 'run-cancelled', key: plain, status: 'cancelled' });
  const first = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in first.result));
  assert.deepEqual(startOps(first.ops), []);
  assert.equal(first.result.report.find((r) => r.issue === at(2))?.reason, 'the owner cancelled or stopped it');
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
  addItem(w, 3, { fields: { phase: { name: 'Planning' } } });
  addItem(w, 4, { issue: { body: '<!-- plan: scratch-rfc/m1 -->\nPlan.' } });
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

test('Ready plan item starts on the same terms as a task, and Ready outline does not start', async () => {
  const w = readyWorld();
  addItem(w, 4, { issue: { body: '<!-- plan: scratch-rfc/m1 -->\nPlan.' } });
  const first = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in first.result));
  assert.deepEqual(
    first.result.started.map((s) => s.issue),
    [at(4)],
  );
  assert.equal(startOps(first.ops).length, 1);

  const outline = readyWorld();
  addItem(outline, 2, { fields: { phase: { name: 'Outline' } } });
  const second = await startOf(outline, await ctxOf(outline));
  assert.ok(!('failed' in second.result));
  assert.deepEqual(second.result.started, []);
  assert.equal(second.result.report.find((line) => line.issue === at(2))?.reason, 'outline');
  assert.equal(startOps(second.ops).length, 0);
});

test('a claimed planning item alone counts as in use, with a live, missing or unreadable thread', async () => {
  for (const state of ['live', 'unknown', 'unreadable'] as const) {
    const w = readyWorld();
    claimItem(w, 3, 'thread-3', state, 'Ready');
    w.state.boards[0]!.items.find((i) => i.issue.number === 3)!.fields.phase = { name: 'Planning' };
    addItem(w, 4);
    const { result, ops } = await startOf(w, await ctxOf(w));
    assert.ok(!('failed' in result));
    assert.deepEqual(startOps(ops), [], state);
    assert.equal(result.report.find((r) => r.issue === at(4))?.reason, 'no free slot', state);
  }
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

test('an unreleased claim under the key is reported as such', async () => {
  const w = readyWorld();
  addItem(w, 2);
  const plain = runKey({ repo: REPO, issue: 2, attempt: 1, ready: READY });
  seedRun(w, { id: 'run-claimed', key: plain, status: 'stopped' });
  putRecord(w, 'run-claimed', 2, { claim: 'partial', outcome: 'stopped' });
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
  assert.equal(result.report.find((r) => r.issue === at(2))?.reason, 'the claim is not released');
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
  const driven = await driveOps(
    start(ctx) as unknown as Generator<Op, RunEnd, unknown>,
    keyLedger(w.store, 'script'),
    { agent: {} },
    new Map(),
    { io, runId: 'script' },
  );
  assert.deepEqual(driven.end, { failed: 'runs failed' });
  assert.deepEqual(startOps(driven.ops), []);
  assert.equal(w.runs.size, 0);
});

/** One run record for `nextTry`: a claim of no writes unless `over` replaces it. */
function record(over: Partial<RunRecord> = {}): RunRecord {
  return {
    board: 'https://github.com/users/o/projects/1',
    repo: 'o/r',
    issue: 7,
    attempt: 1,
    launchKey: 'o/r#7 attempt 1',
    acquired: [],
    isRestart: false,
    claim: 'none',
    ...over,
  };
}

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

test('Important 3: a Ready task in Phase Outline is not started and reports outline', async () => {
  const w = readyWorld();
  addItem(w, 2, { fields: { phase: { name: 'Outline' } } });
  const { result, ops } = await startOf(w, await ctxOf(w));
  assert.ok(!('failed' in result));
  assert.deepEqual(startOps(ops), []);
  assert.equal(result.report.find((r) => r.issue === at(2))?.reason, 'outline');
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
