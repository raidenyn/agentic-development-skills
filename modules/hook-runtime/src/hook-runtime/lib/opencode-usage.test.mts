import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo } from '../../../../../tests/support/temp.mts';
import { parseLedger } from '../../../api/lib/usage.mts';
import { createState } from './opencode-state.mts';
import { noteStep, takeUsage } from './opencode-usage.mts';
import { usageRoot } from './usage-ledger.mts';
import type { Host, State } from './opencode.types.mts';

const WHO = { sessionId: 'root', agentId: 'main' };
const MODEL = { providerID: 'ollama-cloud', id: 'deepseek-v4.1-flash:1214' };

const event = (type: string, data: Record<string, unknown>, id = 'evt_1') => ({
  id,
  created: 1000,
  type,
  data: { sessionID: 'root', ...data },
});

const started = (message = 'msg_1') => event('session.step.started', { assistantMessageID: message, model: MODEL });

const usage = (over: Record<string, unknown> = {}) => ({
  cost: 0.0023023559999999998,
  tokens: { input: 10, output: 58, reasoning: 66, cache: { read: 100, write: 0 } },
  ...over,
});

const ended = (message = 'msg_1', over: Record<string, unknown> = {}) =>
  event('session.step.ended', { assistantMessageID: message, ...usage(over) });

async function world() {
  const repo = await fakeRepo();
  const host = { repoRoot: repo.dir, now: () => 5000 } as unknown as Host;
  const state = createState();
  const entries = (agent = 'main') => {
    try {
      return parseLedger(readFileSync(join(usageRoot(repo.dir), 'opencode-root', `${agent}.jsonl`), 'utf8'));
    } catch {
      return [];
    }
  };
  const note = (...events: unknown[]) => {
    for (const ev of events) noteStep(state, ev);
  };
  return { repo, host, state: state as State, entries, note };
}

test('reasoning is added to the output, with the model of the start and the cost', async () => {
  const w = await world();
  try {
    w.note(started(), ended());
    const [report] = takeUsage(w.host, w.state, 'root', WHO);
    assert.equal(report?.records[0]?.fields.output_tokens, 124);
    const [entry] = w.entries();
    assert.equal(entry?.output, 124);
    assert.equal(entry?.model, 'ollama-cloud/deepseek-v4.1-flash:1214');
    assert.equal(entry?.costMicroUsd, 2302);
    assert.equal(entry?.id, 'msg_1');
    statSync(join(usageRoot(w.repo.dir), 'opencode-root', 'session.json'));
  } finally {
    await w.repo.cleanup();
  }
});

test('a step whose start was not seen has the model unknown', async () => {
  const w = await world();
  try {
    w.note(ended());
    takeUsage(w.host, w.state, 'root', WHO);
    assert.equal(w.entries()[0]?.model, 'unknown');
  } finally {
    await w.repo.cleanup();
  }
});

test('a failed step counts only with tokens', async () => {
  const w = await world();
  try {
    w.note(event('session.step.failed', { assistantMessageID: 'msg_1' }));
    assert.deepEqual(takeUsage(w.host, w.state, 'root', WHO), []);
    w.note(event('session.step.failed', { assistantMessageID: 'msg_2', ...usage() }));
    takeUsage(w.host, w.state, 'root', WHO);
    assert.deepEqual(
      w.entries().map((e) => e.id),
      ['msg_2'],
    );
  } finally {
    await w.repo.cleanup();
  }
});

const total = (input: number, output: number, over: Record<string, unknown> = {}) =>
  event(
    'session.usage.updated',
    { cost: 0, tokens: { input, output, reasoning: 0, cache: { read: 0, write: 0 } } },
    over.id as string,
  );
/** The first durable event of a session: only a new session has it. */
const first = () => ({ ...event('session.inbox.enqueued', {}), durable: { seq: 1 } });
const counted = (entries: { id: string; model: string; input: number; output: number }[]) =>
  entries.map((e) => [e.id, e.model, e.input, e.output]);

test('what a new session total holds beyond its steps is recorded: the title', async () => {
  const w = await world();
  try {
    w.note(first(), total(254, 98, { id: 'evt_title' }), started(), ended());
    w.note(total(264, 222, { id: 'evt_step' }));
    takeUsage(w.host, w.state, 'root', WHO);
    assert.deepEqual(counted(w.entries()), [
      ['evt_title', 'unknown', 254, 98],
      ['msg_1', 'ollama-cloud/deepseek-v4.1-flash:1214', 10, 124],
    ]);
  } finally {
    await w.repo.cleanup();
  }
});

test('the history of a session that was not seen from its start is not counted again', async () => {
  const w = await world();
  try {
    w.note(started(), ended(), total(5000, 900, { id: 'evt_a' }));
    takeUsage(w.host, w.state, 'root', WHO);
    assert.deepEqual(
      w.entries().map((e) => e.id),
      ['msg_1'],
    );
    w.note(total(5100, 920, { id: 'evt_b' }));
    takeUsage(w.host, w.state, 'root', WHO);
    assert.deepEqual(counted(w.entries()).at(-1), ['evt_b', 'unknown', 100, 20]);
  } finally {
    await w.repo.cleanup();
  }
});

const durable = (type: string, seq: number) => ({ ...event(type, {}), durable: { seq } });

test('an imported session, whose first event is sequence 0, does not count its history', async () => {
  const w = await world();
  try {
    w.note(durable('session.created', 0), durable('session.inbox.enqueued', 41));
    w.note(started(), ended(), total(1_000_010, 50_124, { id: 'evt_a' }));
    takeUsage(w.host, w.state, 'root', WHO);
    assert.deepEqual(
      w.entries().map((e) => e.id),
      ['msg_1'],
    );
  } finally {
    await w.repo.cleanup();
  }
});

test('after a move the next total is the base, so usage made elsewhere is not counted again', async () => {
  const w = await world();
  try {
    w.note(first(), total(10, 5, { id: 'evt_a' }), durable('session.moved', 7), total(910, 95, { id: 'evt_b' }));
    takeUsage(w.host, w.state, 'root', WHO);
    assert.deepEqual(counted(w.entries()), [['evt_a', 'unknown', 10, 5]]);
  } finally {
    await w.repo.cleanup();
  }
});

test('a subagent is recorded under the root and claims nothing', async () => {
  const w = await world();
  try {
    w.note(ended());
    takeUsage(w.host, w.state, 'root', { sessionId: 'root', agentId: 'child' });
    assert.equal(w.entries('child').length, 1);
    assert.throws(() => statSync(join(usageRoot(w.repo.dir), 'opencode-root', 'session.json')));
  } finally {
    await w.repo.cleanup();
  }
});

test('a foreign session keeps nothing, and the list is taken once', async () => {
  const w = await world();
  try {
    w.state.owned.set('root', 'foreign');
    w.note(ended());
    assert.deepEqual(takeUsage(w.host, w.state, 'root', WHO), []);
    w.state.owned.clear();
    w.note(ended());
    assert.equal(takeUsage(w.host, w.state, 'root', WHO).length, 1);
    assert.deepEqual(takeUsage(w.host, w.state, 'root', WHO), []);
  } finally {
    await w.repo.cleanup();
  }
});
