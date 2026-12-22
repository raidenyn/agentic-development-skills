import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offers } from './plugin-set.mts';
import type { RulePlugin } from '../../../api/lib/plugin.types.mts';

const stop = { peek: () => null, next: () => null };
const proof = { check: async () => null };
const set = (a: RulePlugin, b: RulePlugin) => ({
  plugins: [
    { tool: 'a', rules: [], plugin: a },
    { tool: 'b', rules: [], plugin: b },
  ],
  issues: [],
});

test('a stop or proof name two plug-ins offer is in neither map and gives an issue naming both', () => {
  const found = offers(
    set({ stops: { dup: stop, own: stop }, proofs: { p: proof } }, { stops: { dup: stop }, proofs: { p: proof } }),
  );
  assert.deepEqual([...found.stops.keys()], ['own'], 'the other name of the same plug-in stays offered');
  assert.equal(found.proofs.size, 0);
  assert.deepEqual(
    found.issues.map((issue) => issue.message),
    ['stop "dup" is offered by a and b', 'proof "p" is offered by a and b'],
  );
});
