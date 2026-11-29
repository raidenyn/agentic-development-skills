// The Node minimum check for the copied harness tools.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireNode24 } from './install.mts';

test('requireNode24 accepts the 24.0.0 floor', () => {
  assert.equal(requireNode24('24.0.0'), null);
});

test('requireNode24 rejects Node 22 with the install message', () => {
  assert.equal(requireNode24('22.0.0'), 'Node 24 or newer is required (found 22.0.0)');
});
