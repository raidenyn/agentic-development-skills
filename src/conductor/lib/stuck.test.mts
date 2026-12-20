import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoardItem, ItemRead, RunInfo, ThreadShow } from './conductor.types.mts';
import { judgeStuck, restartLabelOwned } from './stuck.mts';

const NOW = new Date('2026-12-13T07:00:00.000Z');
const REPO = 'o/r';
const ISSUE = 7;
const AGENT = 'agent-bot';
const OLD = '2026-12-13T05:00:00.000Z';
const RECENT = '2026-12-13T06:30:00.000Z';
const RESTART_HEAD = 'Run restarted by the conductor.';
const RESTART_DONE = 'Run restart complete.';

function connection<T>(nodes: T[]): { totalCount: number; nodes: T[] } {
  return { totalCount: nodes.length, nodes };
}

/** One claimed issue in Run phase plan, assigned to the agent, with no label. */
function item(over: { runPhase?: string | null; labels?: string[]; attempt?: number | null } = {}): BoardItem {
  const phase = over.runPhase === undefined ? 'plan' : over.runPhase;
  const attempt = over.attempt === undefined ? 1 : over.attempt;
  return {
    id: 'item-1',
    type: 'ISSUE',
    isArchived: false,
    status: { name: 'In progress', updatedAt: RECENT },
    phase: null,
    runPhase: phase === null ? null : { name: phase },
    attempt: attempt === null ? null : { number: attempt },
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

/** An idle thread named `thread-1` on the item's launch key, its newest activity at `at`. */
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
    lastActivityAt: OLD,
    newestTurn: 'done',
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

/** The agent's restart comment for `attempt`. */
function restartComment(attempt: number, id = 901) {
  return {
    id,
    author: AGENT,
    body: `${RESTART_HEAD}\nAttempt: ${attempt}\nPrevious thread: thread-1\nReason: owner`,
    createdAt: RECENT,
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

test('Idle thread: a thread whose newest activity is 61 minutes old goes to the restart gate', () => {
  assert.equal(verdictOf({ item: item({ runPhase: 'implement' }) }), 'dead');
});

test('Idle for less than the stuck time: 59 minutes of activity is not stuck', () => {
  assert.equal(verdictOf({ thread: thread({ lastActivityAt: '2026-12-13T06:01:00.000Z' }) }), 'ok');
});

// Important 4: workflow start and end times are not the thread's newest activity.
test('a thread active a minute ago is not stuck, however old its workflow run is', () => {
  assert.equal(verdictOf({ thread: thread({ lastActivityAt: '2026-12-13T06:59:00.000Z' }) }), 'ok');
});

// Important 4: a legacy claim with no workflow run at all is judged from its thread.
test('a claim with no workflow run is judged from its thread, not skipped', () => {
  assert.equal(verdictOf({ runs: [] }), 'dead');
  assert.equal(verdictOf({ runs: [], thread: thread({ lastActivityAt: '2026-12-13T06:59:00.000Z' }) }), 'ok');
});

// Important 4: a failed newest turn is a turn fact, not the thread's status.
test('Newest turn failed: a failed turn is dead at once, even after recent activity', () => {
  assert.equal(
    verdictOf({
      thread: thread({ lastActivityAt: '2026-12-13T06:59:00.000Z', newestTurn: 'failed' }),
    }),
    'dead',
  );
});

test('a thread status of stopped with no failed turn is judged by its activity', () => {
  assert.equal(
    verdictOf({
      thread: thread({ status: 'stopped', newestTurn: 'stopped', lastActivityAt: '2026-12-13T06:59:00.000Z' }),
    }),
    'ok',
  );
  assert.equal(
    verdictOf({ thread: thread({ status: 'stopped', newestTurn: 'stopped', lastActivityAt: OLD }) }),
    'dead',
  );
});

test('Long turn: a thread running one turn is not stuck, however long the run has taken', () => {
  assert.equal(verdictOf({ thread: thread({ status: 'running', activeRunId: 'turn-1' }) }), 'ok');
  assert.equal(verdictOf({ thread: thread({ status: 'running', newestTurn: 'running' }) }), 'ok');
});

test('Waiting on the owner: a pending request keeps a thread that waited three days', () => {
  assert.equal(
    verdictOf({ thread: thread({ pendingRequestCount: 1, lastActivityAt: '2026-12-10T07:00:00.000Z' }) }),
    'ok',
  );
});

test('background work keeps a thread that looks idle', () => {
  assert.equal(verdictOf({ thread: thread({ pendingBackgroundTasks: 2 }) }), 'ok');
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

// Important 5: a foreign label is an exemption, the restart's own label is not.
test('a blocked item is exempt when the label is not the restart own', () => {
  assert.equal(verdictOf({ item: item({ labels: ['blocked'] }) }), 'ok');
});

test('the restart’s own label does not exempt the item', () => {
  const read1 = read({
    item: item({ labels: ['blocked'] }),
    comments: [restartComment(2)],
  });
  assert.equal(restartLabelOwned(read1), true);
  assert.equal(judgeStuck(read1, NOW), 'dead');
});

test('a finished restart’s label is foreign again once step 14 decided', () => {
  const done = {
    id: 902,
    author: AGENT,
    body: `${RESTART_DONE}\nAttempt: 2\nThread: thread-2`,
    createdAt: RECENT,
  };
  const read1 = read({
    item: item({ labels: ['blocked'] }),
    comments: [restartComment(2), done],
    restartDecisions: [{ comment: 901, decision: 'kept' as const }],
  });
  assert.equal(restartLabelOwned(read1), false);
  assert.equal(judgeStuck(read1, NOW), 'ok');
});

test('a thread that reports no activity at all decides nothing', () => {
  assert.equal(verdictOf({ thread: thread({ lastActivityAt: null, newestTurn: null }) }), 'unknown');
});

test('an unparsable activity stamp is no activity', () => {
  assert.equal(verdictOf({ thread: thread({ lastActivityAt: 'not-a-time' }) }), 'unknown');
});

// ---- re-review: the restart-label ownership uses classify's evidence ----

test('Important 5 (r2): a foreign label event after the restart comment makes the label foreign', () => {
  const read1 = read({
    item: item({ labels: ['blocked'] }),
    comments: [restartComment(2)],
    labelEvents: [{ actor: 'owner', label: 'blocked', action: 'unlabeled', createdAt: '2026-12-13T06:40:00Z' }],
  });
  assert.equal(restartLabelOwned(read1), false);
  assert.equal(judgeStuck(read1, NOW), 'ok');
});

test('Important 5 (r2): a completion comment before step 14 keeps the label the restart’s own', () => {
  const done = {
    id: 902,
    author: AGENT,
    body: `${RESTART_DONE}\nAttempt: 2\nThread: thread-2`,
    createdAt: RECENT,
  };
  const pending = read({ item: item({ labels: ['blocked'] }), comments: [restartComment(2), done] });
  assert.equal(restartLabelOwned(pending), true);
  assert.equal(judgeStuck(pending, NOW), 'dead');
  // Once step 14's decision is recorded, the label that stays is foreign.
  const decided = { ...pending, restartDecisions: [{ comment: 901, decision: 'kept' as const }] };
  assert.equal(restartLabelOwned(decided), false);
  assert.equal(judgeStuck(decided, NOW), 'ok');
});

test('Important 5 (r2): a completion comment whose decision the run recorded is foreign too', () => {
  const done = {
    id: 902,
    author: AGENT,
    body: `${RESTART_DONE}\nAttempt: 2\nThread: thread-2`,
    createdAt: RECENT,
  };
  const read1 = read({
    item: item({ labels: ['blocked'] }),
    comments: [restartComment(2), done],
    records: [
      {
        runId: 'run-2',
        record: {
          board: 'b',
          repo: 'o/r',
          issue: 7,
          attempt: 2,
          restart: 901,
          launchKey: 'o/r#7 attempt 2',
          acquired: [],
          isRestart: true,
          claim: 'complete',
          labelDecision: 'kept',
        },
      },
    ],
  });
  assert.equal(restartLabelOwned(read1), false);
});

test('a failed newest turn does not make a thread with a pending request stuck', () => {
  assert.equal(verdictOf({ thread: thread({ newestTurn: 'failed', pendingRequestCount: 1 }) }), 'ok');
});
