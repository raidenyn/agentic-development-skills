import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as claim from './claim.mts';
import * as ledger from './ledger.mts';

test('claim loads before ledger without an import cycle', () => {
  assert.equal(typeof claim.judgeGuard, 'function');
  assert.equal(typeof ledger.releaseDecision, 'function');
});
