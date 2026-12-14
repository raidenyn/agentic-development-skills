import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardState, fakeGitHub } from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import type { BoardItem, Deps, RunInfo, ThreadState } from './conductor.types.mts';
import { inUse, readInUse } from './ready.mts';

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
