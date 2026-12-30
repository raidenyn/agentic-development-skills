import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UsageEntry } from '../../../api/lib/usage.types.mts';
import { usageReport } from './usage-event.mts';

const OWNER = { host: 'claude-code', session: 'S', agent: 'main' };
const ENTRY: UsageEntry = {
  v: 1,
  id: 'm1',
  at: 1000,
  ...OWNER,
  model: 'm',
  input: 1,
  cacheRead: 2,
  cacheWrite: 3,
  output: 4,
};

test('no entry gives no report', () => {
  assert.equal(usageReport([], OWNER, 'transcript', { now: 5, env: {} }), null);
});

test('the record time is the newest entry, and the deadline follows the test send budget', () => {
  const entries = [ENTRY, { ...ENTRY, id: 'm2', at: 2000 }];
  const report = usageReport(entries, OWNER, 'transcript', { now: 5000.7, env: {} });
  assert.equal(report?.records[0]?.timeMs, 2000);
  assert.equal(report?.deadlineAt, 5900);
  const budget = { now: 5000, env: { AGENT_HARNESS_SEND_BUDGET_MS: '20000' } };
  assert.equal(usageReport(entries, OWNER, 'transcript', budget)?.deadlineAt, 25000);
});
