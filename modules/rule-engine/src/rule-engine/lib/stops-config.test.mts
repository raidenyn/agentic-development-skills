// The rule-engine config section (design D8): `stops` is the section's only key and lists the
// predicates the repository switches on; only the predicates this version knows may be named.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stopsConfig } from './stops-config.mts';

const OFFERED = { rules: ['a'], stops: ['one', 'two'] };
const section = (value: Partial<ReturnType<typeof stopsConfig>>) => ({
  stops: [],
  rules: [],
  errors: [],
  unknown: [],
  ...value,
});

test('offered stops switch on', () => {
  assert.deepEqual(stopsConfig({ stops: ['one', 'two'] }, OFFERED), section({ stops: ['one', 'two'] }));
});

test('a stop nobody offers is reported and the others stay on', () => {
  const read = stopsConfig({ stops: ['one', 'later'], rules: ['a'] }, OFFERED);
  assert.deepEqual(read.stops, ['one', 'later']);
  assert.deepEqual(read.rules, ['a']);
  assert.deepEqual(read.errors, []);
  assert.deepEqual(read.unknown, ['unknown stop predicate "later" in "rule-engine" (known: one, two)']);
});

test('an enabled shipped rule is accepted by name', () => {
  assert.deepEqual(stopsConfig({ rules: ['a'] }, OFFERED), section({ rules: ['a'] }));
});

test('without what is offered the names are not checked', () => {
  assert.deepEqual(stopsConfig({ rules: ['zzz'] }), section({ rules: ['zzz'] }));
});

test('a missing rules key enables nothing', () => {
  assert.deepEqual(stopsConfig({}, OFFERED), section({}));
});

test('each invalid rules value is one error naming the problem, and enables nothing', () => {
  const cases: [unknown, RegExp][] = [
    ['a', /"rules" in "rule-engine" must be an array of strings/],
    [[1], /"rules" in "rule-engine" must hold only strings/],
    [['a', 'a'], /duplicate rule "a" in "rule-engine"/],
  ];
  for (const [value, pattern] of cases) {
    const { rules, errors } = stopsConfig({ rules: value }, OFFERED);
    assert.deepEqual(rules, [], JSON.stringify(value));
    assert.equal(errors.length, 1, JSON.stringify(errors));
    assert.match(errors[0], pattern);
  }
});

test('an unknown key is still named', () => {
  const { errors } = stopsConfig({ x: 1 }, OFFERED);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /unknown key "x"/);
});

test('a rule nobody ships is reported and the others stay enabled', () => {
  const read = stopsConfig({ rules: ['zzz', 'a'] }, OFFERED);
  assert.deepEqual(read.rules, ['zzz', 'a']);
  assert.deepEqual(read.unknown, ['unknown rule "zzz" in "rule-engine" (shipped: a)']);
});

test('stops and rules are read together', () => {
  assert.deepEqual(stopsConfig({ stops: ['one'], rules: ['a'] }, OFFERED), section({ stops: ['one'], rules: ['a'] }));
});
