import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Op, RunEnd } from '../../../src/conductor/lib/conductor.types.mts';
import { within } from '../../../src/conductor/lib/ops.mts';
import { boardWorld, driveBoard, driveOps } from './fake-driver.mts';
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
