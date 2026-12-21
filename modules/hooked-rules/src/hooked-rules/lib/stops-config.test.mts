// The hooked-rules config section (design D8): `stops` is the section's only key and lists the
// predicates the repository switches on; only the predicates this version knows may be named.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CONDUCTOR_PHASE_OPEN, STOP_PREDICATES, stopsConfig } from './stops-config.mts';

test('both known predicates switch on', () => {
  assert.deepEqual(stopsConfig({ stops: ['conductor-phase-open', 'superspec-finalize-pending'] }), {
    stops: ['conductor-phase-open', 'superspec-finalize-pending'],
    rules: [],
    errors: [],
  });
});

test('the conductor predicate constant is the registered string', () => {
  assert.equal(CONDUCTOR_PHASE_OPEN, 'conductor-phase-open');
  assert.ok(STOP_PREDICATES.includes(CONDUCTOR_PHASE_OPEN));
});

test('an unknown predicate names every known predicate in the error', () => {
  const { stops, errors } = stopsConfig({ stops: ['finalize-later'] });
  assert.deepEqual(stops, []);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('conductor-phase-open, superspec-finalize-pending'), errors[0]);
});

test('an enabled shipped rule is accepted by name', () => {
  assert.deepEqual(stopsConfig({ rules: ['a'] }, ['a']), { stops: [], rules: ['a'], errors: [] });
});

test('without a shipped list the names are not checked', () => {
  assert.deepEqual(stopsConfig({ rules: ['zzz'] }), { stops: [], rules: ['zzz'], errors: [] });
});

test('a missing rules key enables nothing', () => {
  assert.deepEqual(stopsConfig({}, ['a']), { stops: [], rules: [], errors: [] });
});

test('each invalid rules value is one error naming the problem, and enables nothing', () => {
  const cases: [unknown, RegExp][] = [
    ['a', /"rules" in "hooked-rules" must be an array of strings/],
    [[1], /"rules" in "hooked-rules" must hold only strings/],
    [['a', 'a'], /duplicate rule "a" in "hooked-rules"/],
    [['zzz'], /unknown rule "zzz" in "hooked-rules" \(shipped: a\)/],
  ];
  for (const [value, pattern] of cases) {
    const { rules, errors } = stopsConfig({ rules: value }, ['a']);
    assert.deepEqual(rules, [], JSON.stringify(value));
    assert.equal(errors.length, 1, JSON.stringify(errors));
    assert.match(errors[0], pattern);
  }
});

test('an unknown key is still named', () => {
  const { errors } = stopsConfig({ x: 1 }, ['a']);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /unknown key "x"/);
});

test('stops and rules are read together', () => {
  assert.deepEqual(stopsConfig({ stops: ['conductor-phase-open'], rules: ['a'] }, ['a']), {
    stops: ['conductor-phase-open'],
    rules: ['a'],
    errors: [],
  });
});
