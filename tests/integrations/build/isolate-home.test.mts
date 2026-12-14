// Every integration test command loads `tests/support/isolate-home.mts` with `--import`, so every
// integration test and every hook it spawns runs with the test send budget set (design D3): a loaded
// machine's slow send still posts its record inside a test's wait, below the 30 s hang guard.
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('isolate-home sets the test send budget', () => {
  assert.equal(process.env.AGENT_HARNESS_SEND_BUDGET_MS, '20000');
});
