import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseLedger,
  parseSession,
  sumUsage,
  totalTokens,
  transcriptCost,
  transcriptEntries,
  usageEntry,
} from './usage.mts';
import type { UsageEntry } from './usage.types.mts';

const OWNER = { host: 'claude-code', session: 'S', agent: 'main' };

const usage = (over: Record<string, unknown> = {}) => ({
  input_tokens: 2,
  cache_read_input_tokens: 100,
  cache_creation_input_tokens: 30,
  output_tokens: 8,
  ...over,
});

const line = (over: Record<string, unknown> = {}, message: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: 'assistant',
    sessionId: 'S',
    timestamp: '2026-12-30T10:00:00.000Z',
    message: { id: 'm1', model: 'claude-opus-5-6', usage: usage(), ...message },
    ...over,
  });

const costState = (usd: number, over: Record<string, unknown> = {}) =>
  JSON.stringify({ type: 'cost-state', sessionId: 'S', totalCostUSD: usd, hasUnknownModelCost: false, ...over });

const FIRST: UsageEntry = {
  v: 1,
  id: 'm1',
  at: 1798624800000,
  host: 'claude-code',
  session: 'S',
  agent: 'main',
  model: 'claude-opus-5-6',
  input: 2,
  cacheRead: 100,
  cacheWrite: 30,
  output: 8,
};

test('one entry per message id', () => {
  const text = [line(), line(), line(), line({}, { id: 'm2' })].join('\n');
  const entries = transcriptEntries(text, OWNER);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], FIRST);
});

test('copied and synthetic lines are left out', () => {
  const text = [line({ forkedFrom: { sessionId: 'T', messageUuid: 'u' } }), line({}, { model: '<synthetic>' })].join(
    '\n',
  );
  assert.deepEqual(transcriptEntries(text, OWNER), []);
});

test('invalid counts', () => {
  for (const output of [undefined, -1, 1.5, '8']) {
    assert.deepEqual(
      transcriptEntries(line({}, { usage: usage({ output_tokens: output }) }), OWNER),
      [],
      String(output),
    );
  }
  const [entry] = transcriptEntries(line({}, { usage: { input_tokens: 2, output_tokens: 8 } }), OWNER);
  assert.equal(entry?.cacheRead, 0);
  assert.equal(entry?.cacheWrite, 0);
});

test('a cut-off last line is skipped', () => {
  assert.equal(transcriptEntries(`${line()}\n{"type":"assistant","mess`, OWNER).length, 1);
});

test('parseLedger keeps the valid entries', () => {
  const bad = JSON.stringify({ ...FIRST, id: 'x', input: -1 });
  const text = [JSON.stringify(FIRST), 'not json', 'null', bad, ''].join('\n');
  assert.deepEqual(parseLedger(text), [FIRST]);
});

test('parseSession reads a session file and refuses anything else', () => {
  const session = { v: 1, host: 'claude-code', session: 'S', worktree: '/w', transcript: '/t.jsonl' };
  assert.deepEqual(parseSession(JSON.stringify(session)), session);
  assert.equal(parseSession('{'), null);
  assert.equal(parseSession(JSON.stringify({ v: 1, host: 'h' })), null);
});

test('cost is rounded to micro dollars, and absent without one', () => {
  const facts = { id: 'e', at: 1, model: 'm' };
  const counts = { input: 1, cacheRead: 0, cacheWrite: 0, output: 1 };
  assert.equal(usageEntry(OWNER, { ...facts, costUsd: 0.0023023559999999998 }, counts)?.costMicroUsd, 2302);
  assert.equal(Object.hasOwn(usageEntry(OWNER, facts, counts) ?? {}, 'costMicroUsd'), false);
});

test('a time or model that cannot be read', () => {
  const counts = { input: 1, cacheRead: 0, cacheWrite: 0, output: 1 };
  assert.equal(usageEntry(OWNER, { id: 'e', at: Number.NaN, model: 'm' }, counts), null);
  assert.equal(usageEntry(OWNER, { id: 'e', at: 1, model: '' }, counts)?.model, 'unknown');
  assert.equal(usageEntry(OWNER, { id: '', at: 1, model: 'm' }, counts), null);
});

test('sums', () => {
  const costed = { ...FIRST, id: 'c', costMicroUsd: 5 };
  assert.equal(sumUsage([costed, FIRST]).costMicroUsd, undefined);
  assert.equal(sumUsage([costed, { ...costed, costMicroUsd: 7 }]).costMicroUsd, 12);
  assert.equal(sumUsage([FIRST, FIRST]).responses, 2);
  assert.equal(totalTokens(FIRST), 140);
});

test('transcriptCost takes the last cost line of the session', () => {
  const text = [costState(1.5), costState(2.25), costState(9, { sessionId: 'T' })].join('\n');
  assert.deepEqual(transcriptCost(text, 'S'), { microUsd: 2_250_000, partial: false });
});

test('transcriptCost is partial after a later response or an unknown model cost', () => {
  assert.equal(transcriptCost([costState(1), line()].join('\n'), 'S')?.partial, true);
  assert.equal(transcriptCost([line(), costState(1)].join('\n'), 'S')?.partial, false);
  const copied = line({ forkedFrom: { sessionId: 'T', messageUuid: 'u' } });
  assert.equal(transcriptCost([costState(1), copied].join('\n'), 'S')?.partial, false);
  assert.equal(transcriptCost(costState(1, { hasUnknownModelCost: true }), 'S')?.partial, true);
  assert.equal(transcriptCost(line(), 'S'), null);
});
