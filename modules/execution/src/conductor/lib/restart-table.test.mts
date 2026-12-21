import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoardItem, IssueComment, RestartRead, RunInfo, ThreadShow } from './conductor.types.mts';
import { replacementCandidates, restartRow } from './restart.mts';

const REPO = 'o/r';
const ISSUE = 7;
const HEAD = 'Run restarted by the conductor.';
const DONE = 'Run restart complete.';
const KEY = (attempt: number): string => `${REPO}#${ISSUE} attempt ${attempt}`;

function connection<T>(nodes: T[]): { totalCount: number; nodes: T[] } {
  return { totalCount: nodes.length, nodes };
}

/** A claimed item at `attempt`, with the Run thread the test gives. */
function item(over: { attempt?: number | null; runThread?: string | null } = {}): BoardItem {
  const attempt = over.attempt === undefined ? 2 : over.attempt;
  const runThread = over.runThread === undefined ? 'thread-1' : over.runThread;
  return {
    id: 'item-1',
    type: 'ISSUE',
    isArchived: false,
    status: { name: 'In progress', updatedAt: '2026-12-13T04:00:00Z' },
    phase: null,
    runPhase: { name: 'implement' },
    attempt: attempt === null ? null : { number: attempt },
    runThread: runThread === null ? null : { text: runThread },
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
      assignees: connection([{ login: 'agent-bot' }]),
      labels: connection([]),
      blockedBy: connection([]),
      linkedBranches: connection([]),
      closedByPullRequestsReferences: connection([]),
      userContentEdits: connection([]),
      editIds: [],
    },
  };
}

/** The agent's restart comment for `attempt`, naming `previous`. */
function restartComment(attempt: number, previous = 'thread-1', id = 901): IssueComment {
  return {
    id,
    author: 'agent-bot',
    body: `${HEAD}\nAttempt: ${attempt}\nPrevious thread: ${previous}\nReason: dead`,
    createdAt: '2026-12-13T05:00:00Z',
  };
}

/** The agent's completion comment for `attempt`. */
function doneComment(attempt: number, thread = 'thread-2', id = 902): IssueComment {
  return {
    id,
    author: 'agent-bot',
    body: `${DONE}\nAttempt: ${attempt}\nThread: ${thread}`,
    createdAt: '2026-12-13T05:30:00Z',
  };
}

/** A live thread named `id` and titled `title`. */
function thread(id: string, title: string): ThreadShow {
  return {
    id,
    title,
    branch: 'feat/7-greet',
    archived: false,
    settled: false,
    status: 'idle',
    worktreePath: null,
    projectId: 'project-1',
    providerInstanceId: 'claudeAgent',
    model: 'm',
    activeRunId: null,
    lastActivityAt: null,
    newestTurn: null,
    pendingBackgroundTasks: 0,
    pendingRequestCount: 0,
    messages: [],
  };
}

/** A run of `attempt`, unfinished unless `over` says otherwise. */
function run(attempt: number, over: Partial<RunInfo> = {}): RunInfo {
  return {
    id: `run-${attempt}`,
    key: `${KEY(attempt)} restart 901 try 1`,
    title: KEY(attempt),
    status: 'running',
    tags: [],
    startedAt: '2026-12-13T05:00:00Z',
    ...over,
  };
}

function read(over: Partial<RestartRead> = {}): RestartRead {
  return {
    item: item(),
    attempt: 2,
    comments: [],
    labelEvents: [],
    runs: [],
    search: [],
    named: null,
    ...over,
  };
}

test('Row 1: no restart comment is a fresh restart, confirmed by a complete read', () => {
  assert.equal(restartRow(read()), 1);
});

test('Row 2: an unfinished run of the attempt finishes the restart', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)], runs: [run(2)] })), 2);
});

test('Row 2 does not count an ended run of the attempt', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)], runs: [run(2, { status: 'stopped' })] })), 6);
});

test('Row 3: two live threads with the new launch key stop the restart', () => {
  const row = restartRow(read({ comments: [restartComment(2)], search: ['thread-2', 'thread-3'] }));
  assert.equal(row, 3);
});

test('Row 3 also holds when the completion comment exists but two threads claim the key', () => {
  const row = restartRow(read({ comments: [restartComment(2), doneComment(2)], search: ['thread-2', 'thread-3'] }));
  assert.equal(row, 3);
});

test('Row 4: the completion comment is the finish row', () => {
  const row = restartRow(
    read({ comments: [restartComment(2), doneComment(2)], search: ['thread-2'], named: thread('thread-2', KEY(2)) }),
  );
  assert.equal(row, 4);
});

test('Row 5: exactly one replacement candidate is reused', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)], search: ['thread-2'] })), 5);
});

test('Row 5: the recorded thread counts as the one candidate', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)], named: thread('thread-2', KEY(2)) })), 5);
});

test('Recorded replacement the search missed: "Run thread" names the attempt-2 thread and the search returns none', () => {
  const row = restartRow(
    read({
      comments: [restartComment(2)],
      named: thread('thread-2', KEY(2)),
      item: item({ runThread: 'thread-2' }),
    }),
  );
  assert.equal(row, 5);
});

test('a thread "Run thread" names with another title is no candidate', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)], named: thread('thread-1', KEY(1)) })), 6);
});

test('Row 6: a written restart comment with no replacement launches again', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)] })), 6);
});

test('while Attempt is still 1, a written restart comment is row 6 and no replacement is looked for', () => {
  const row = restartRow(
    read({ item: item({ attempt: 1 }), comments: [restartComment(2)], search: ['thread-2', 'thread-3'] }),
  );
  assert.equal(row, 6);
});

test('an archived or settled recorded thread is no candidate', () => {
  const settled = { ...thread('thread-2', KEY(2)), settled: true };
  const archived = { ...thread('thread-3', KEY(2)), archived: true };
  assert.deepEqual(replacementCandidates(read({ named: settled, search: ['thread-3'] })), ['thread-3']);
  assert.deepEqual(replacementCandidates(read({ named: archived })), []);
});

test('the recorded thread and the search count once together', () => {
  const read1 = read({ comments: [restartComment(2)], named: thread('thread-2', KEY(2)), search: ['thread-2'] });
  assert.deepEqual(replacementCandidates(read1), ['thread-2']);
  assert.equal(restartRow(read1), 5);
});

test('unknown: a failed comment read decides nothing', () => {
  assert.equal(restartRow(read({ comments: null })), 'unknown');
});

test('unknown: a failed label event read decides nothing', () => {
  assert.equal(restartRow(read({ labelEvents: null })), 'unknown');
});

test('unknown: a failed thread search decides nothing, also with no restart comment', () => {
  assert.equal(restartRow(read({ search: { unknown: 'the launch-key search failed' } })), 'unknown');
});

test('unknown: a failed read of "Run thread" decides nothing', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)], named: 'unknown' })), 'unknown');
});

test('a missing or archived recorded thread does not make the row unknown', () => {
  assert.equal(restartRow(read({ comments: [restartComment(2)], named: 'missing' })), 6);
  assert.equal(restartRow(read({ comments: [restartComment(2)], named: 'archived', search: ['thread-2'] })), 5);
});
