import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoardItem, ItemRead, RunInfo, ThreadShow } from './conductor.types.mts';
import { judgeStuck, newestActivity } from './stuck.mts';

const NOW = new Date('2026-12-13T07:00:00.000Z');
const REPO = 'o/r';
const ISSUE = 7;
const AGENT = 'agent-bot';
const OLD = '2026-12-13T05:00:00.000Z';
const RECENT = '2026-12-13T06:30:00.000Z';

function connection<T>(nodes: T[]): { totalCount: number; nodes: T[] } {
  return { totalCount: nodes.length, nodes };
}

/** One claimed issue in Run phase plan, assigned to the agent, with no label. */
function item(over: { runPhase?: string | null; labels?: string[] } = {}): BoardItem {
  const phase = over.runPhase === undefined ? 'plan' : over.runPhase;
  return {
    id: 'item-1',
    type: 'ISSUE',
    isArchived: false,
    status: { name: 'In progress', updatedAt: RECENT },
    phase: null,
    runPhase: phase === null ? null : { name: phase },
    attempt: { number: 1 },
    runThread: { text: 'thread-1' },
    content: {
      id: 'issue-1',
      number: ISSUE,
      title: 'Task',
      state: 'OPEN',
      closedAt: null,
      body: '<!-- task: o/rfc/7 -->',
      repository: { nameWithOwner: REPO, owner: { login: 'o' } },
      milestone: null,
      author: { login: 'o' },
      assignees: connection([{ login: AGENT }]),
      labels: connection((over.labels ?? []).map((name) => ({ name }))),
      blockedBy: connection([]),
      linkedBranches: connection([]),
      closedByPullRequestsReferences: connection([]),
      userContentEdits: connection([]),
      editIds: [],
    },
  };
}

/** An idle thread named `thread-1` on the item's launch key. */
function thread(over: Partial<ThreadShow> = {}): ThreadShow {
  return {
    id: 'thread-1',
    title: 'o/r#7 attempt 1',
    branch: 'feat/7-greet',
    archived: false,
    settled: false,
    status: 'idle',
    worktreePath: null,
    projectId: 'project-1',
    providerInstanceId: 'claudeAgent',
    model: 'm',
    activeRunId: null,
    pendingBackgroundTasks: 0,
    pendingRequestCount: 0,
    messages: [],
    ...over,
  };
}

/** The run of one attempt that started at `at`; running unless `over` says otherwise. */
function run(at: string, over: Partial<RunInfo> = {}): RunInfo {
  return {
    id: 'run-1',
    key: 'o/r#7 attempt 1 ready x',
    title: 'o/r#7 attempt 1',
    status: 'running',
    tags: [],
    startedAt: at,
    ...over,
  };
}

function read(over: Partial<ItemRead> = {}): ItemRead {
  return {
    item: item(),
    comments: [],
    labelEvents: [],
    runs: [run(OLD)],
    records: [],
    thread: thread(),
    agent: AGENT,
    restartDecisions: [],
    ...over,
  };
}

const verdictOf = (over: Partial<ItemRead> = {}, now: Date = NOW): string => judgeStuck(read(over), now);

test('Idle thread: an idle thread in implement past the limit goes to the restart gate', () => {
  assert.equal(verdictOf({ item: item({ runPhase: 'implement' }) }), 'dead');
});

test('Idle for less than the stuck time: 59 minutes is not stuck', () => {
  assert.equal(verdictOf({ runs: [run('2026-12-13T06:01:00.000Z')] }), 'ok');
});

test('the newest run activity decides, never the thread itself', () => {
  // The run started five hours ago but ended a minute ago: the newest activity is the end.
  assert.equal(verdictOf({ runs: [run(OLD, { status: 'stopped', endedAt: '2026-12-13T06:59:00.000Z' })] }), 'ok');
});

test('Long turn: a thread running one turn is not stuck, however long the run has taken', () => {
  assert.equal(verdictOf({ thread: thread({ status: 'running', activeRunId: 'turn-1' }) }), 'ok');
});

test('a thread whose status is running is not stuck even without an active turn', () => {
  assert.equal(verdictOf({ thread: thread({ status: 'running' }) }), 'ok');
});

test('Waiting on the owner: a pending request keeps a thread that waited three days', () => {
  assert.equal(
    verdictOf({ thread: thread({ pendingRequestCount: 1 }), runs: [run('2026-12-10T07:00:00.000Z')] }),
    'ok',
  );
});

test('background work keeps a thread that looks idle', () => {
  assert.equal(verdictOf({ thread: thread({ pendingBackgroundTasks: 2 }) }), 'ok');
});

test('Newest turn failed: a thread whose status is stopped is dead at once', () => {
  assert.equal(verdictOf({ thread: thread({ status: 'stopped' }), runs: [run(RECENT)] }), 'dead');
});

test('Thread archived under an open run: an archived thread is dead at once', () => {
  assert.equal(verdictOf({ thread: 'archived' }), 'dead');
});

test('a missing thread is dead at once', () => {
  assert.equal(verdictOf({ thread: 'missing' }), 'dead');
});

test('a failed thread read decides nothing', () => {
  assert.equal(verdictOf({ thread: 'unknown' }), 'unknown');
});

test('an item that names no thread is not judged', () => {
  assert.equal(verdictOf({ thread: null }), 'unknown');
});

test('In care: an item in Run phase care is never judged stuck', () => {
  assert.equal(verdictOf({ item: item({ runPhase: 'care' }) }), 'ok');
});

test('an item with no Run phase is never judged stuck', () => {
  assert.equal(verdictOf({ item: item({ runPhase: null }) }), 'ok');
});

test('a blocked item is exempt, and so is a restart own label', () => {
  assert.equal(verdictOf({ item: item({ labels: ['blocked'] }) }), 'ok');
});

test('a thread no run of the item accounts for has no activity and decides nothing', () => {
  assert.equal(verdictOf({ runs: [] }), 'unknown');
});

test('newestActivity reads every run and ignores a stamp it cannot parse', () => {
  const runs = [run(OLD), run('not-a-time', { endedAt: '2026-12-13T06:00:00.000Z' })];
  assert.equal(newestActivity(runs), Date.parse('2026-12-13T06:00:00.000Z'));
  assert.equal(newestActivity([]), null);
});
