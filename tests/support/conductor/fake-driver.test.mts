import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Op, RunEnd } from '../../../modules/execution/src/conductor/lib/conductor.types.mts';
import { within } from '../../../modules/execution/src/conductor/lib/ops.mts';
import { threadsTitled, threadShow } from '../../../modules/execution/src/conductor/lib/server.mts';
import { readSecret } from '../../../modules/execution/src/conductor/lib/webhook.mts';
import { boardWorld, driveBoard, driveOps, fakeThread } from './fake-driver.mts';
import { fakeStore } from './fakes.mts';

function* twice(name: string): Generator<Op, RunEnd, unknown> {
  yield { op: 'step', name, run: async () => 1 };
  yield { op: 'step', name, run: async () => 2 };
  return { outcome: 'stopped', reason: 'end' };
}

test('the fake driver throws on an op name used twice in one drive', async () => {
  await assert.rejects(driveOps(twice('look'), fakeStore(), { agent: {} }), /op name look used twice/);
});

test('the fake driver replays a journaled name once and runs distinct names', async () => {
  function* distinct(): Generator<Op, RunEnd, unknown> {
    const a = yield { op: 'step', name: 'a', run: async () => 1 };
    const b = yield { op: 'step', name: 'b', run: async () => 2 };
    return { outcome: 'stopped', reason: `${a}${b}` };
  }
  const d = await driveOps(distinct(), fakeStore(), { agent: {} }, new Map([['a', 7]]));
  assert.deepEqual(d.names, ['a', 'b']);
  assert.deepEqual(d.end, { outcome: 'stopped', reason: '72' });
});

test('the scheduler keeps a pool to one run with three contenders', async () => {
  const order: string[] = [];
  const contender = (tag: string) =>
    function* (): Generator<Op, RunEnd, unknown> {
      yield* within('p', function* () {
        order.push(`${tag}-in`);
        yield {
          op: 'step',
          name: `${tag}-1`,
          run: async () => {
            order.push(`${tag}-1`);
            return true;
          },
        };
        order.push(`${tag}-out`);
      });
      return { outcome: 'stopped', reason: tag };
    };
  await driveBoard(boardWorld(), [contender('a'), contender('b'), contender('c')]);
  assert.deepEqual(order, ['a-in', 'a-1', 'a-out', 'b-in', 'b-1', 'b-out', 'c-in', 'c-1', 'c-out']);
});

test('the board world answers thread show with the live, settled, archived and unreadable states', async () => {
  const world = boardWorld();
  world.threads.set(
    'live',
    fakeThread({ id: 'live', status: 'running', branch: 'feat/x', worktreePath: '/t3/w/live' }),
  );
  world.threads.set('settled', fakeThread({ id: 'settled', settled: true }));
  world.threads.set('archived', fakeThread({ id: 'archived', archived: true }));
  world.threads.set('broken', fakeThread({ id: 'broken', unreadable: true }));
  const live = await threadShow(world.t3, 'live');
  assert.equal(live.settled, false);
  assert.equal(live.archived, false);
  assert.equal(live.status, 'running');
  assert.equal(live.branch, 'feat/x');
  assert.equal(live.worktreePath, '/t3/w/live');
  assert.equal(live.projectId, 'project-1');
  assert.equal((await threadShow(world.t3, 'settled')).settled, true);
  assert.equal((await threadShow(world.t3, 'archived')).archived, true);
  await assert.rejects(threadShow(world.t3, 'broken'), /not found/);
  await assert.rejects(threadShow(world.t3, 'absent'), /not found/);
});

test('the board world sends a thread message, titles its threads and lists the hook paths', async () => {
  const world = boardWorld();
  world.threads.set('board', fakeThread({ id: 'board', title: 'board notice' }));
  const sent = await world.t3(['thread', 'send', 'board', '-'], { input: 'Notice.' });
  assert.equal(sent.code, 0);
  assert.deepEqual(world.sent, [{ thread: 'board', text: 'Notice.' }]);
  assert.deepEqual(world.threads.get('board')!.messages, [{ role: 'user', text: 'Notice.' }]);
  assert.deepEqual(await threadsTitled(world.t3, '/p', 'board notice'), ['board']);
  assert.deepEqual(JSON.parse((await world.t3(['workflow', 'hooks', '--json'])).stdout), world.hookPaths);
  assert.equal((await world.t3(['thread', 'send', 'absent', '-'], { input: 'x' })).code, 1);
});

test('the board world archives a thread and refuses one it does not hold', async () => {
  const world = boardWorld();
  world.threads.set('board', fakeThread({ id: 'board' }));
  const archived = await world.t3(['thread', 'archive', 'board']);
  assert.equal(archived.code, 0);
  assert.equal((await threadShow(world.t3, 'board')).archived, true);
  const missing = await world.t3(['thread', 'archive', 'absent']);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /not found/);
  assert.equal(world.threads.get('board')!.archived, true);
});

test('a world with no secret file names it missing, as the real open does', async () => {
  const world = boardWorld();
  const read = await readSecret(world.deps, world.deps.t3Home);
  assert.match(read.ok ? '' : read.reason, /missing/);
});
