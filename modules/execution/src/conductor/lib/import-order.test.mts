import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as claim from './claim.mts';
import * as ledger from './ledger.mts';

test('claim then ledger load in this order with no top-level use of an imported binding', () => {
  assert.equal(typeof claim.judgeGuard, 'function');
  assert.equal(typeof ledger.releaseDecision, 'function');
});
