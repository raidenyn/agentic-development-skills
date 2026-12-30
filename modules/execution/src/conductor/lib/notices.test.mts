import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { boardState, type FakeBoardState, fakeGitHub } from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import type { CallResult, Deps, Notice } from './conductor.types.mts';
import { noticeKey, notifyItem, restartNeed } from './notices.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const README = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'boardThread: thread-a',
  '```',
].join('\n');
const KEY = `project-conductor/notice/${REPO}#7`;

function notice(over: Partial<Notice> = {}): Notice {
  return {
    board: BOARD,
    repo: REPO,
    issue: 7,
    attempt: 1,
    thread: 'thread-7',
    key: '1/none/gone',
    reason: 'the task thread is gone',
    need: restartNeed(BOARD, REPO, 7, 1),
    text: 'Which {{thread}}?',
    ...over,
  };
}

function world(state: FakeBoardState = boardState({ readme: README }), send: Partial<CallResult> = {}) {
  const store = fakeKeyStore();
  /** The notice entry as it was when each send was made. */
  const heldAtSend: unknown[] = [];
  /** What `t3 thread show` prints about the board thread beside its plain facts. */
  const board: Record<string, unknown> = {};
  const shown = () =>
    JSON.stringify({
      thread: {
        ...{ threadId: 'x', title: 'x', archived: false, status: 'idle', providerInstanceId: 'c', model: 'm' },
        ...board,
      },
      messages: [],
    });
  const t3 = fakeCaller([
    [
      /^thread show /,
      (args) => (args[2] === 'thread-gone' ? { code: 1, stderr: 'no such thread' } : { stdout: shown() }),
    ],
    [
      /^thread send /,
      () => {
        heldAtSend.push(store.values.get(KEY));
        return send;
      },
    ],
  ]);
  const deps: Deps = {
    gh: fakeGitHub(state),
    git: fakeCaller([]),
    t3,
    readDir: async () => [],
    readFile: async (path) => (path.startsWith('/t3/') ? 'env-1\n' : readFile(path, 'utf8')),
    now: fakeClock('2026-12-13T07:00:00.000Z'),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: 'modules/execution/skills/project-conductor/templates',
  };
  const sent = () => t3.calls.flatMap((line, i) => (line.startsWith('thread send') ? [t3.inputs[i] ?? ''] : []));
  return { state, store, t3, deps, sent, heldAtSend, board };
}

test('noticeKey names the repository and the issue', () => {
  assert.equal(noticeKey('o/r', 7), 'project-conductor/notice/o/r#7');
});

test('restartNeed holds the restart command', () => {
  assert.equal(
    restartNeed(BOARD, 'o/r', 7, 2),
    `run \`cli.mjs restart --board ${BOARD} o/r#7 attempt 2\` through the board thread`,
  );
});

test('Start refused on every tick', async () => {
  const w = world();
  const refused = notice({ thread: null, key: 'start refused', reason: 'the branch is left in a local worktree' });
  const got = [];
  for (let tick = 0; tick < 3; tick++) got.push(await notifyItem(w.deps, w.store, refused));
  assert.deepEqual(got, ['sent', 'already', 'already']);
  assert.equal(w.sent().length, 1);
  assert.match(w.sent()[0]!, /^Thread: none$/m);
});

test('Two ticks over one missing thread', async () => {
  const w = world();
  const both = await Promise.all([notifyItem(w.deps, w.store, notice()), notifyItem(w.deps, w.store, notice())]);
  assert.deepEqual(both.sort(), ['already', 'sent']);
  assert.equal(w.sent().length, 1);
});

test('a new state gives a new notice', async () => {
  const w = world();
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'sent');
  assert.equal(await notifyItem(w.deps, w.store, notice({ key: '2/none/gone', attempt: 2 })), 'sent');
  assert.deepEqual(w.store.values.get(KEY), ['1/none/gone', '2/none/gone']);
});

test('No board thread', async () => {
  const w = world(boardState({ readme: README.replace('boardThread: thread-a\n', '') }));
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'no-thread');
  assert.deepEqual(w.sent(), []);
  assert.equal(w.store.values.size, 0);
});

test('a board that names another server gets nothing and records nothing', async () => {
  const w = world(boardState({ readme: README.replace('env-1', 'env-2') }));
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'no-thread');
  assert.deepEqual([w.sent(), w.store.values.has(KEY)], [[], false]);
});

test('a board thread that does not exist gets nothing and records nothing', async () => {
  const w = world(boardState({ readme: README.replace('thread-a', 'thread-gone') }));
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'no-thread');
  assert.deepEqual(w.sent(), []);
  assert.equal(w.store.values.size, 0);
});

test('Board thread asks the owner: the notice is no answer to it, and follows on a later tick', async () => {
  const w = world();
  w.board.pendingRequestCount = 1;
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'busy');
  assert.deepEqual([w.sent(), w.store.values.has(KEY)], [[], false]);
  w.board.pendingRequestCount = 0;
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'sent');
});

test('a board thread that only works gets the notice', async () => {
  const w = world();
  Object.assign(w.board, { status: 'running', activeRunId: 'turn-1' });
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'sent');
});

test('an archived board thread gets nothing and records nothing', async () => {
  const w = world();
  w.board.archived = true;
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'no-thread');
  assert.deepEqual([w.sent(), w.store.values.has(KEY)], [[], false]);
});

test('the board thread is read fresh for each notice', async () => {
  const w = world();
  await notifyItem(w.deps, w.store, notice());
  w.state.readme = README.replace('thread-a', 'thread-b');
  await notifyItem(w.deps, w.store, notice({ key: 'other' }));
  assert.deepEqual(
    w.t3.calls.filter((line) => line.startsWith('thread send')),
    ['thread send thread-a -', 'thread send thread-b -'],
  );
});

test('the notice names the item, its thread, the reason and the need, and keeps the text unchanged', async () => {
  const w = world();
  await notifyItem(w.deps, w.store, notice());
  const text = w.sent()[0]!;
  assert.ok(text.startsWith('Notice from the conductor workflow of this board'));
  assert.ok(
    text.includes(
      `Task: https://github.com/${REPO}/issues/7\nLaunch key: ${REPO}#7 attempt 1\nThread: thread-7\n` +
        `Reason: the task thread is gone.\nNeeds: ${restartNeed(BOARD, REPO, 7, 1)}\n`,
    ),
  );
  assert.ok(text.includes('--- task text ---\nWhich {{thread}}?\n--- end of task text ---'));
  assert.ok(!text.includes('Run:'));
});

test('a long text is cut', async () => {
  const w = world();
  await notifyItem(w.deps, w.store, notice({ text: 'x'.repeat(2000) }));
  assert.ok(!w.sent()[0]!.includes('x'.repeat(501)));
});

test('the entry is written before the send', async () => {
  const w = world();
  await notifyItem(w.deps, w.store, notice());
  assert.deepEqual(w.heldAtSend, [['1/none/gone']]);
});

test('a failed send keeps the entry and returns failed', async () => {
  const w = world(undefined, { code: 1, stderr: 'boom' });
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'failed');
  assert.deepEqual(w.store.values.get(KEY), ['1/none/gone']);
  assert.equal(await notifyItem(w.deps, w.store, notice()), 'already');
});

test('a store that fails sends nothing', async () => {
  const w = world();
  const store = { ...w.store, update: async () => ({ failed: 'disk full' }) };
  assert.equal(await notifyItem(w.deps, store, notice()), 'failed');
  assert.deepEqual(w.sent(), []);
});

test('an entry holds at most 50 keys, the oldest dropped', async () => {
  const w = world();
  w.store.values.set(
    KEY,
    Array.from({ length: 50 }, (_, i) => `k${i}`),
  );
  assert.equal(await notifyItem(w.deps, w.store, notice({ key: 'k50' })), 'sent');
  const held = w.store.values.get(KEY) as string[];
  assert.equal(held.length, 50);
  assert.equal(held[0], 'k1');
  assert.equal(held.at(-1), 'k50');
});
