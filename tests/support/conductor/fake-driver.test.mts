import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Op, RunEnd } from '../../../src/conductor/lib/conductor.types.mts';
import { driveOps } from './fake-driver.mts';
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
