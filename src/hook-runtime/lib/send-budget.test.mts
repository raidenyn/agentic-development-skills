// The test send budget (design D3): AGENT_HARNESS_SEND_BUDGET_MS replaces a send window only when it
// is a positive integer of milliseconds; anything else keeps the caller's fallback.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sendBudgetMs } from './send-budget.mts';

const withBudget = (value: string | undefined): NodeJS.ProcessEnv =>
  value === undefined ? {} : { AGENT_HARNESS_SEND_BUDGET_MS: value };

test('sendBudgetMs returns the fallback when the variable is unset or not a positive integer', () => {
  for (const value of [undefined, '0', '-5', 'abc', '1.5', '']) {
    assert.equal(sendBudgetMs(withBudget(value), 1000), 1000, JSON.stringify(value));
  }
  assert.equal(sendBudgetMs({}, 900), 900, 'an empty environment keeps the fallback');
});

test('sendBudgetMs returns a positive integer as milliseconds', () => {
  assert.equal(sendBudgetMs(withBudget('20000'), 1000), 20_000);
  assert.equal(sendBudgetMs(withBudget('1'), 1000), 1);
});
