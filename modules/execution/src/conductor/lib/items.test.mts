import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BRANCH, type FakeThread, type RunWorld } from '../../../tests/support/conductor/fake-driver.mts';
import { addItem, addThread, tickCtx, tickWorld } from '../../../tests/support/conductor/tick-ctx.mts';
import { freshItem } from './fresh-claim.mts';
import { inWork, itemThread, ownThread, projectIdOf } from './items.mts';
import type { BoardItem, ThreadShow } from './conductor.types.mts';

const KEY = 'o/r#7 attempt 2';
const WANT = { projectId: 'p1', branch: 'feat/7-greet', launchKey: KEY };
const own = (over: Partial<ThreadShow> = {}, want: Parameters<typeof ownThread>[1] = WANT) =>
  ownThread(
    { id: 't1', title: KEY, branch: 'feat/7-greet', projectId: 'p1', archived: false, ...over } as ThreadShow,
    want,
  );

test('the thread of the launch key is the own one, and so is a renamed one', () => {
  assert.equal(own(), null);
  assert.equal(own({ title: 'Greeting, my favourite' }), null);
  assert.equal(own({ title: 'about o/r#7 attempt 1' }), null);
});

test('a thread that is not the own one names its reason', () => {
  assert.equal(own({ archived: true }), 'the thread t1 is archived');
  assert.equal(own({ id: 'workflow:1' }), 'the thread workflow:1 is a hidden thread of an earlier version');
  assert.equal(own({ projectId: 'p2' }), 'the thread t1 is in another T3 project');
  assert.equal(own({ branch: 'main' }), 'the thread t1 is on main, not feat/7-greet');
  assert.equal(own({ branch: null }), 'the thread t1 is on no branch, not feat/7-greet');
  assert.equal(own({ title: 'o/r#7 attempt 1' }), 'the thread t1 is titled o/r#7 attempt 1, not o/r#7 attempt 2');
  assert.equal(own({ title: 'o/r#8 attempt 2' }), 'the thread t1 is titled o/r#8 attempt 2, not o/r#7 attempt 2');
});

test('an item without a claimed branch takes a thread on any branch', () => {
  assert.equal(own({ branch: 'main' }, { ...WANT, branch: null }), null);
});

test('the project id is the one the threads of the folder name', () => {
  assert.equal(projectIdOf([{ id: 'a', title: 'x', projectId: 'p1', settled: false }]), 'p1');
  assert.equal(projectIdOf([]), null);
});

/** How often the world's threads were listed. */
const listings = (w: RunWorld): number => w.t3.calls.filter((call) => call.startsWith('thread list')).length;

test('one check of a thread lists the threads of its project once, by its id and by its launch key', async () => {
  const w = closed();
  const ctx = await tickCtx(w);
  w.t3.calls.length = 0;
  assert.equal((await itemThread(ctx, w.store, ctx.claimed[0]!)).kind, 'one');
  assert.equal(listings(w), 1);
  const searched = { ...ctx.claimed[0]!, thread: null };
  w.t3.calls.length = 0;
  assert.equal((await itemThread(ctx, w.store, searched)).kind, 'one');
  assert.equal(listings(w), 1);
});

const threadOf = async (w: RunWorld) => {
  const ctx = await tickCtx(w);
  return itemThread(ctx, w.store, ctx.claimed[0]!);
};
const closed = (): RunWorld => {
  const w = tickWorld();
  Object.assign(w.state.item.issue, { state: 'CLOSED', closedAt: '2026-12-13T06:50:00.000Z' });
  return w;
};

test('the item thread is the one Run thread names, renamed or not', async () => {
  const w = closed();
  w.threads.get('mcp:1')!.title = 'Greeting';
  const found = await threadOf(w);
  assert.equal(found.kind === 'one' && found.thread.id, 'mcp:1');
});

test('an empty, gone or earlier Run thread gives the one of the current launch key', async () => {
  for (const change of [
    (w: RunWorld) => {
      w.state.item.fields.runThread = null;
    },
    (w: RunWorld) => void w.threads.delete('mcp:1'),
    (w: RunWorld) => {
      w.threads.get('mcp:1')!.archived = true;
    },
    (w: RunWorld) => {
      w.state.item.fields.runThread = { text: 'workflow:1' };
      addThread(w, { id: 'workflow:1', title: 'hidden' });
    },
    (_w: RunWorld) => {},
  ]) {
    const w = closed();
    change(w);
    w.state.item.fields.attempt = { number: 2 };
    addThread(w, { id: 'mcp:2', title: 'o/r#7 attempt 2' });
    const found = await threadOf(w);
    assert.equal(found.kind === 'one' && found.thread.id, 'mcp:2');
  }
});

test('without a match the branch of the earlier thread is kept', async () => {
  const w = closed();
  w.threads.get('mcp:1')!.archived = true;
  assert.deepEqual(await threadOf(w), { kind: 'none', branch: BRANCH });
  w.threads.delete('mcp:1');
  assert.deepEqual(await threadOf(w), { kind: 'none', branch: null });
});

test('with no claimed branch a match must be on the branch of the earlier thread', async () => {
  const w = closed();
  w.state.item.issue.linkedBranches = [];
  w.state.item.fields.attempt = { number: 2 };
  addThread(w, { id: 'mcp:2', title: 'o/r#7 attempt 2', branch: 'main' });
  const found = await threadOf(w);
  assert.match('reason' in found ? found.reason : found.kind, /is on main/);
});

test('several matches are refused', async () => {
  const w = closed();
  w.state.item.fields.runThread = null;
  addThread(w, { id: 'mcp:2' });
  const found = await threadOf(w);
  assert.match('reason' in found ? found.reason : found.kind, /several threads .*mcp:1, mcp:2/);
});

test('a live thread of another item, project or branch is refused, and so is a match on another branch', async () => {
  const refused = async (change: (w: RunWorld) => void): Promise<string> => {
    const w = closed();
    change(w);
    const found = await threadOf(w);
    return found.kind === 'refused' ? found.reason : found.kind;
  };
  assert.match(await refused((w) => Object.assign(w.threads.get('mcp:1')!, { title: 'o/r#9 attempt 1' })), /o\/r#9/);
  assert.match(await refused((w) => Object.assign(w.threads.get('mcp:1')!, { projectId: 'p2' })), /another T3 project/);
  assert.match(await refused((w) => Object.assign(w.threads.get('mcp:1')!, { branch: 'main' })), /is on main/);
  const match = (over: Partial<FakeThread>) => (w: RunWorld) => {
    w.state.item.fields.runThread = null;
    Object.assign(w.threads.get('mcp:1')!, over);
  };
  assert.match(await refused(match({ branch: 'main' })), /is on main/);
  assert.match(await refused(match({ projectId: 'p2' })), /another T3 project/);
});

test('readClaimed reads the thread of a claim in progress and of a recent close, and of no other item', async () => {
  const w = tickWorld();
  const ids = async () => (await tickCtx(w)).claimed.map((c) => `${c.item.content.number} ${c.thread?.kind}`);
  assert.deepEqual(await ids(), ['7 live']);
  w.state.item.issue.assignees = ['someone'];
  assert.deepEqual(await ids(), []);
  w.state.item.issue.assignees = ['agent-bot'];
  w.state.item.fields.status = { name: 'Backlog', updatedAt: 'x' };
  w.t3.calls.length = 0;
  assert.deepEqual(await ids(), []);
  assert.deepEqual(w.t3.calls, []);
  w.state.item.fields.runThread = null;
  assert.deepEqual(await ids(), ['7 undefined']);
  w.state.item.isArchived = true;
  assert.deepEqual(await ids(), []);
});

test('an item is in work while it is In progress or In review', () => {
  const inStatus = (name: string | null) => inWork({ status: name === null ? null : { name } } as BoardItem);
  for (const name of ['In progress', 'In review', 'In Review']) assert.equal(inStatus(name), true, name);
  for (const name of ['in progress', 'Ready', 'Backlog', 'Done', 'In reviews', null]) {
    assert.equal(inStatus(name), false, String(name));
  }
});

test('the check before a write accepts an item in review', async () => {
  const w = tickWorld();
  const { board } = await tickCtx(w);
  const claim = { projectId: board.ref.id, repo: 'o/r', issue: 7, agent: 'agent-bot' };
  w.state.item.fields.status = { name: 'In review', updatedAt: 'x' };
  assert.equal((await freshItem(w.deps, claim)).ok, true);
  w.state.item.fields.status = { name: 'Backlog', updatedAt: 'x' };
  assert.deepEqual(await freshItem(w.deps, claim), {
    ok: false,
    reason: 'the item is not In progress or In review',
  });
});

/** A closed issue whose own thread is settled. */
const finished = (): RunWorld => {
  const w = closed();
  w.threads.get('mcp:1')!.settled = true;
  return w;
};
const shows = (w: RunWorld): string[] => w.t3.calls.filter((call) => call.startsWith('thread show'));

test('Finished item: a closed issue with its own settled thread is no claim, and its thread is not read', async () => {
  const w = finished();
  assert.deepEqual((await tickCtx(w)).claimed, []);
  assert.deepEqual([shows(w), listings(w)], [[], 1]);
});

test('a renamed settled thread of a closed issue is finished too', async () => {
  const w = finished();
  w.threads.get('mcp:1')!.title = 'Greeting';
  assert.deepEqual((await tickCtx(w)).claimed, []);
});

const project = 'project-conductor/project/o/r';
for (const [what, change] of [
  ['the thread is not settled', (w) => Object.assign(w.threads.get('mcp:1')!, { settled: false })],
  ['the thread is of an earlier attempt', (w) => Object.assign(w.state.item.fields, { attempt: { number: 2 } })],
  ['the thread is of another item', (w) => Object.assign(w.threads.get('mcp:1')!, { title: 'o/r#9 attempt 1' })],
  ['the thread is archived, so not listed', (w) => Object.assign(w.threads.get('mcp:1')!, { archived: true })],
  ['Run thread is empty', (w) => Object.assign(w.state.item.fields, { runThread: null })],
  ['the repository has no known project', (w) => w.store.values.delete(project)],
  ['the issue is open', (w) => Object.assign(w.state.item.issue, { state: 'OPEN', closedAt: null })],
] as [string, (w: RunWorld) => unknown][]) {
  test(`a claim is kept when ${what}`, async () => {
    const w = finished();
    change(w);
    assert.equal((await tickCtx(w)).claimed.length, 1);
  });
}

test('a closed item without a Run thread matches no listed row, not even one without an id', async () => {
  const w = finished();
  const item = structuredClone(w.state.item);
  Object.assign(item, { id: 'PVTI_8' });
  Object.assign(item.issue, { id: 'I_8', number: 8 });
  item.fields.runThread = null;
  addItem(w, item);
  const { t3 } = w.deps;
  w.deps.t3 = async (args, opts) => {
    const r = await t3(args, opts);
    if (args[1] !== 'list') return r;
    return { ...r, stdout: JSON.stringify([{ title: 'x', settled: true }, ...JSON.parse(r.stdout)]) };
  };
  assert.deepEqual(
    (await tickCtx(w)).claimed.map((claim) => claim.item.content.number),
    [8],
  );
});

test('Listing fails: the closed item stays a claim with its thread', async () => {
  const w = finished();
  const { t3 } = w.deps;
  w.deps.t3 = async (args, opts) =>
    args[1] === 'list' ? { code: 1, stdout: '', stderr: 'locked', timedOut: false } : t3(args, opts);
  const { claimed } = await tickCtx(w);
  assert.deepEqual(
    claimed.map((claim) => claim.thread?.kind),
    ['live'],
  );
});

test('Many unsettled claims: at most four threads are read at once, and each claim gets its own', async () => {
  const w = tickWorld();
  for (let n = 20; n < 31; n++) {
    addThread(w, { id: `mcp:${n}`, title: `o/r#${n} attempt 1` });
    const item = structuredClone(w.state.item);
    Object.assign(item, { id: `PVTI_${n}` });
    Object.assign(item.issue, { id: `I_${n}`, number: n });
    item.fields.runThread = { text: `mcp:${n}` };
    addItem(w, item);
  }
  const { t3 } = w.deps;
  let now = 0;
  let most = 0;
  w.deps.t3 = async (args, opts) => {
    most = Math.max(most, ++now);
    await new Promise<void>((resolve) => setImmediate(resolve));
    now--;
    return t3(args, opts);
  };
  const { claimed } = await tickCtx(w);
  assert.equal(claimed.length, 12);
  for (const { item, thread } of claimed) {
    assert.equal(thread !== null && 'thread' in thread && thread.thread.id, item.runThread?.text);
  }
  assert.equal(most, 4);
});
