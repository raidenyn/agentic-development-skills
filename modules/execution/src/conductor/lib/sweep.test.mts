import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addItem, drivePhase, tickWorld } from '../../../tests/support/conductor/tick-ctx.mts';
import { fakeItem } from '../../../tests/support/conductor/fake-github.mts';
import { sweepRecords } from './sweep.mts';

const STATE = 'project-conductor/state/';
const NOTICE = 'project-conductor/notice/';

test('a state entry goes with "In progress", a notice entry with "In progress" and Ready', async () => {
  const w = tickWorld();
  for (const [n, name] of [
    [8, 'Ready'],
    [9, 'Backlog'],
  ] as const) {
    addItem(w, fakeItem(n, { issue: { repository: 'o/r' }, fields: { status: { name, updatedAt: 'x' } } }));
  }
  const before = new Set(w.store.values.keys());
  for (const n of [7, 8, 9]) for (const prefix of [STATE, NOTICE]) w.store.values.set(`${prefix}o/r#${n}`, []);
  await drivePhase(w, sweepRecords);
  assert.deepEqual([...w.store.values.keys()].filter((key) => !before.has(key)).sort(), [
    `${NOTICE}o/r#7`,
    `${NOTICE}o/r#8`,
    `${STATE}o/r#7`,
  ]);
});

test('the entries of an item in review stay', async () => {
  const w = tickWorld();
  w.state.item.fields.status = { name: 'In review', updatedAt: 'x' };
  const kept = [`${STATE}o/r#7`, `${NOTICE}o/r#7`];
  for (const key of kept) w.store.values.set(key, []);
  await drivePhase(w, sweepRecords);
  for (const key of kept) assert.ok(w.store.values.has(key), key);
});

test('an entry of an issue the board does not hold stays, and so does every other entry', async () => {
  const w = tickWorld();
  w.state.item.fields.status = { name: 'Backlog', updatedAt: 'x' };
  const others = [`${STATE}o/r#70`, `${NOTICE}x/y#7`, 'project-conductor/project/x/y'];
  for (const key of others) w.store.values.set(key, []);
  await drivePhase(w, sweepRecords);
  for (const key of others) assert.ok(w.store.values.has(key), key);
});
