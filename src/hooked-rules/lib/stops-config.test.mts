// The hooked-rules config section (design D8): `stops` is the section's only key and lists the
// predicates the repository switches on; only the predicates this version knows may be named.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CONDUCTOR_PHASE_OPEN, STOP_PREDICATES, stopsConfig } from './stops-config.mts';

test('both known predicates switch on', () => {
  assert.deepEqual(stopsConfig({ stops: ['conductor-phase-open', 'superspec-finalize-pending'] }), {
    stops: ['conductor-phase-open', 'superspec-finalize-pending'],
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
