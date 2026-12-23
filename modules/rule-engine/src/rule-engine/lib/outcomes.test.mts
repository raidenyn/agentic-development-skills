// The harness.rule records built from a call's outcomes, and their hand-over to the runtime.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outcomeRecords, reportOutcomes } from './outcomes.mts';
import type { RuleOutcome } from './outcomes.types.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';

const denied: RuleOutcome = { rule: 'a.b.md', moment: 'gate', outcome: 'denied' };
const context = { host: 'claude-code', sessionId: 's1', agentId: 'main' };

test('a record holds the rule, the moment and the outcome and nothing else', () => {
  const [record] = outcomeRecords([denied], context, 1);
  assert.equal(record?.name, 'harness.rule');
  assert.deepEqual(record?.fields, { rule: 'a.b', moment: 'gate', outcome: 'denied' });
});

test("the time is the host's, else the receipt's, else now", () => {
  const at = (extra: Record<string, number>) => outcomeRecords([denied], { ...context, ...extra }, 1)[0]?.timeMs;
  assert.equal(at({ hostCreatedAt: 3, receivedAt: 2 }), 3);
  assert.equal(at({ receivedAt: 2 }), 2);
  assert.equal(at({ hostCreatedAt: 0, receivedAt: Number.NaN }), 1);
});

test('equal outcomes make one record', () => {
  assert.equal(outcomeRecords([denied, { ...denied }], context, 1).length, 1);
});

test('the agent defaults to main', () => {
  assert.equal(outcomeRecords([denied], { host: 'claude-code', sessionId: 's1' }, 1)[0]?.agentId, 'main');
});

test('a missing or throwing report is swallowed', () => {
  reportOutcomes([denied], context, 1);
  reportOutcomes(
    [denied],
    {
      ...context,
      report: () => {
        throw new Error('closed');
      },
    },
    1,
  );
});

test('no outcome reports nothing', () => {
  const calls: HarnessEventRecord[][] = [];
  reportOutcomes([], { ...context, report: (records) => calls.push(records) }, 1);
  assert.equal(calls.length, 0);
});
