import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardWorld, driveBoard, type FakeEnd } from '../../../../../tests/support/conductor/fake-driver.mts';
import type { Op, RunEnd } from './conductor.types.mts';
import { awaitEnd, cancelRun, listRuns, signalRun, skip, sleep, startRun, step, within } from './ops.mts';

const BOARD = 'https://github.com/orgs/o/projects/1';
const POOL = 'project-conductor/board/https://github.com/orgs/o/projects/1';
const TASK = 'project-conductor-task';
type Gen = () => Generator<Op, RunEnd, unknown>;

const stopped = (reason: string): RunEnd => ({ outcome: 'stopped', reason });
const completed = (): RunEnd => ({ outcome: 'completed', issueState: 'OPEN', pullRequest: 'u' });

function* record(order: string[], name: string): Generator<Op, void, unknown> {
  yield* step(name, async () => {
    order.push(name);
    return true;
  });
}

test('two generators on one pool run one after the other', async () => {
  const order: string[] = [];
  const a: Gen = function* () {
    yield* within(POOL, function* () {
      order.push('a-in');
      yield* record(order, 'a-1');
      yield* record(order, 'a-2');
      order.push('a-out');
      return 'a';
    });
    return stopped('a');
  };
  const b: Gen = function* () {
    yield* within(POOL, function* () {
      order.push('b-in');
      yield* record(order, 'b-1');
      order.push('b-out');
    });
    return stopped('b');
  };
  const { scripts } = await driveBoard(boardWorld(), [a, b]);
  assert.deepEqual(order, ['a-in', 'a-1', 'a-2', 'a-out', 'b-in', 'b-1', 'b-out']);
  assert.deepEqual(
    scripts.map((s) => s.end),
    [stopped('a'), stopped('b')],
  );
});

test('a start is waiting with no detail until it queues on a held pool', async () => {
  const world = boardWorld();
  let ran = false;
  world.starting.set('key-1', function* () {
    yield* within(POOL, function* () {
      ran = true;
      yield* record([], 'child-1');
    });
    return completed();
  });
  let fresh: unknown;
  let queued: unknown;
  const holder: Gen = function* () {
    yield* within(POOL, function* () {
      yield* sleep({ name: 'hold-1', duration: '1 minute' });
      yield* sleep({ name: 'hold-2', duration: '1 minute' });
      yield* sleep({ name: 'hold-3', duration: '1 minute' });
    });
    return stopped('holder');
  };
  const board: Gen = function* () {
    const started = yield* startRun('start-1', {
      workflow: TASK,
      payload: { board: BOARD },
      key: 'key-1',
      subject: 's',
    });
    if ('failed' in started) return stopped(started.failed);
    fresh = yield* listRuns('runs-1', { workflow: TASK, statuses: ['waiting'] });
    yield* sleep({ name: 'board-1', duration: '1 minute' });
    queued = yield* listRuns('runs-2', { workflow: TASK, statuses: ['waiting'] });
    assert.equal(ran, false);
    return stopped('board');
  };
  await driveBoard(world, [holder, board]);
  assert.equal(ran, true);
  type Row = { key: string; status: string; detail?: string };
  const row = (value: unknown): Row | undefined => (value as Row[])[0];
  assert.equal(row(fresh)?.key, 'key-1');
  assert.equal(row(fresh)?.status, 'waiting');
  assert.equal(row(fresh) !== undefined && 'detail' in row(fresh)!, false);
  assert.equal(row(queued)?.detail, `queue ${POOL}`);
});

test('three contenders on one pool never run inside together', async () => {
  const order: string[] = [];
  const contender = (tag: string): Gen =>
    function* () {
      yield* within(POOL, function* () {
        order.push(`${tag}-in`);
        yield* record(order, `${tag}-1`);
        yield* record(order, `${tag}-2`);
        order.push(`${tag}-out`);
      });
      return stopped(tag);
    };
  await driveBoard(boardWorld(), [contender('a'), contender('b'), contender('c')]);
  assert.deepEqual(order, [
    'a-in',
    'a-1',
    'a-2',
    'a-out',
    'b-in',
    'b-1',
    'b-2',
    'b-out',
    'c-in',
    'c-1',
    'c-2',
    'c-out',
  ]);
});

test('a run that pauses inside a pool lets the next one in', async () => {
  const order: string[] = [];
  const a: Gen = function* () {
    yield* within(POOL, function* () {
      yield* record(order, 'a-1');
      yield {
        op: 'step',
        name: 'a-boom',
        run: async () => {
          throw new Error('boom');
        },
      };
    });
    return stopped('unreachable');
  };
  const b: Gen = function* () {
    yield* within(POOL, function* () {
      yield* record(order, 'b-1');
    });
    return stopped('b');
  };
  const world = boardWorld();
  const { scripts } = await driveBoard(world, [a, b]);
  assert.deepEqual(order, ['a-1', 'b-1']);
  assert.equal(scripts[0]?.end, null);
  assert.deepEqual(scripts[1]?.end, stopped('b'));
});

test('cancelRun hands its reason to the cancelled run end', async () => {
  const world = boardWorld();
  world.starting.set('key-1', function* () {
    yield* record([], 'child-1');
    return completed();
  });
  let end: FakeEnd | null = null;
  let ended = false;
  const board: Gen = function* () {
    const started = yield* startRun('start-1', {
      workflow: TASK,
      payload: { board: BOARD },
      key: 'key-1',
      subject: 's',
    });
    if ('failed' in started) return stopped(started.failed);
    const cancelled = yield* cancelRun('cancel-1', { runId: started.runId, reason: 'owner said so' });
    ended = yield* awaitEnd('wait-1', { runId: started.runId, minutes: 1 });
    end = world.runs.get(started.runId)?.end ?? null;
    return stopped(`${String(cancelled)} ${String(ended)}`);
  };
  await driveBoard(world, [board]);
  assert.deepEqual(end, { outcome: 'cancelled', reason: 'owner said so' });
  assert.equal(ended, true);
});

test('a failed runs call ends the board part with a value and leaves no run paused', async () => {
  const world = boardWorld();
  world.failures.add('runs');
  world.starting.set('key-1', function* () {
    yield* record([], 'child-1');
    return completed();
  });
  const order: string[] = [];
  let result: unknown;
  const board: Gen = function* () {
    yield* startRun('start-1', { workflow: TASK, payload: { board: BOARD }, key: 'key-1', subject: 's' });
    result = yield* within(POOL, function* () {
      const runs = yield* listRuns('runs-1', { workflow: TASK, statuses: [] });
      return 'failed' in runs ? runs : runs.length;
    });
    return stopped('board');
  };
  const next: Gen = function* () {
    yield* within(POOL, function* () {
      yield* record(order, 'next-1');
    });
    return stopped('next');
  };
  await driveBoard(world, [board, next]);
  assert.deepEqual(result, { failed: 'runs failed' });
  assert.deepEqual(order, ['next-1']);
  assert.equal(
    [...world.runs.values()].some((r) => r.status === 'paused'),
    false,
  );
});

test('skip ends the run skipped', async () => {
  const board: Gen = function* () {
    return yield* skip('not ours');
  };
  const { scripts } = await driveBoard(boardWorld(), [board]);
  assert.deepEqual(scripts[0]?.end, { outcome: 'skipped', reason: 'not ours' });
});

test('signalRun resolves null on success and a failure as data', async () => {
  const signal = (world: ReturnType<typeof boardWorld>) => {
    let result: unknown;
    const board: Gen = function* () {
      result = yield* signalRun('signal-1', { workflow: TASK, channel: 'run-1/hold', value: null });
      return stopped('board');
    };
    return { world, board, result: () => result };
  };
  const ok = signal(boardWorld());
  await driveBoard(ok.world, [ok.board]);
  assert.equal(ok.result(), null);
  assert.deepEqual(ok.world.signals, [{ workflow: TASK, channel: 'run-1/hold', value: null }]);

  const failed = signal(boardWorld());
  failed.world.failures.add('signal');
  await driveBoard(failed.world, [failed.board]);
  assert.deepEqual(failed.result(), { failed: 'signal failed' });
});

test('awaitEnd stops at its bound and a failed lookup reads as not ended', async () => {
  const world = boardWorld();
  let bounded = true;
  let failed = true;
  const board: Gen = function* () {
    const started = yield* startRun('start-1', {
      workflow: TASK,
      payload: { board: BOARD },
      key: 'key-1',
      subject: 's',
    });
    if ('failed' in started) return stopped(started.failed);
    bounded = yield* awaitEnd('wait-1', { runId: started.runId, minutes: 2 });
    world.failures.add('runs');
    failed = yield* awaitEnd('wait-2', { runId: started.runId, minutes: 1 });
    return stopped('board');
  };
  const { scripts } = await driveBoard(world, [board]);
  assert.equal(bounded, false);
  assert.equal(failed, false);
  assert.deepEqual(
    scripts[0]?.names.filter((name) => name.startsWith('wait-1')),
    ['wait-1-runs-0', 'wait-1-sleep-0', 'wait-1-runs-1', 'wait-1-sleep-1', 'wait-1-runs-2'],
  );
});

test('a failing store call inside a pool yields the failure and leaves no run paused', async () => {
  const world = boardWorld();
  world.failures.add('store');
  const results: unknown[] = [];
  const board: Gen = function* () {
    yield* within(POOL, function* () {
      results.push(yield* step('store-get', async (io) => io.store.get('k')));
      results.push(yield* step('store-put', async (io) => io.store.put('k', 1)));
      results.push(yield* step('store-delete', async (io) => io.store.delete('k')));
      results.push(yield* step('store-update', async (io) => io.store.update('k', () => 1)));
      results.push(yield* step('store-entries', async (io) => io.store.entries('k')));
    });
    return stopped('board');
  };
  const { scripts } = await driveBoard(world, [board]);
  assert.deepEqual(
    results,
    Array.from({ length: 5 }, () => ({ failed: 'store failed' })),
  );
  assert.equal(
    [...world.runs.values()].some((run) => run.status === 'paused'),
    false,
  );
  assert.deepEqual(scripts[0]?.end, stopped('board'));
});

test('a store update that returns undefined deletes the entry', async () => {
  const world = boardWorld();
  await world.store.put('k', 1);
  await world.store.update('k', () => undefined);
  assert.equal(await world.store.get('k'), null);
});

test('update is atomic for two writers', async () => {
  const world = boardWorld();
  await Promise.all([
    world.store.update('counter', (value) => Number(value ?? 0) + 1),
    world.store.update('counter', (value) => Number(value ?? 0) + 1),
  ]);
  assert.equal(await world.store.get('counter'), 2);
});
