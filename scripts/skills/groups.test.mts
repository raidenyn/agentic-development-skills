// Unit tests for the skill groups: which entry is a group and which skills it holds.
import assert from 'node:assert/strict';
import test from 'node:test';

import { isGroupEntry, marketGroups } from './groups.mts';

const skill = (name: string, category: string): object => ({
  name,
  source: `./modules/demo/skills/${name}`,
  category,
});
const group = (name: string): object => ({ name, source: `./groups/${name}`, description: `${name} test group.` });

test('marketGroups lists members by category, sorted', () => {
  const market = { plugins: [skill('b', 'g'), skill('a', 'g'), skill('c', 'other'), group('g')] };
  assert.deepEqual(marketGroups(market), [{ name: 'g', description: 'g test group.', skills: ['a', 'b'] }]);
});

test('marketGroups of a marketplace without groups is empty', () => {
  assert.deepEqual(marketGroups({ plugins: [skill('a', 'g')] }), []);
  assert.deepEqual(marketGroups({}), []);
});

test('isGroupEntry knows a group by its source', () => {
  assert.equal(isGroupEntry({ source: './groups/g' }), true);
  assert.equal(isGroupEntry({ source: './modules/demo/skills/a' }), false);
  assert.equal(isGroupEntry({ source: { source: 'github' } }), false);
  assert.equal(isGroupEntry({}), false);
});
