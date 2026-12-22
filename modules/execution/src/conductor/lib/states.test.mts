import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import { dueAction, markDone, markTried, sameOrNew, stateKey, stateOf, WAIT_MS } from './states.mts';
import type { StateEntry } from './conductor.types.mts';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const entry = (over: Partial<StateEntry> = {}): StateEntry => ({
  state: '1/h1/needs:conflict',
  since: ago(60),
  done: {},
  tried: [],
  ...over,
});

test('the key and the state name the item, attempt, head, row and need', () => {
  assert.equal(stateKey('o/r', 7), 'project-conductor/state/o/r#7');
  assert.equal(stateOf(2, 'h1', 'needs', 'check:ci'), '2/h1/needs:check:ci');
  assert.equal(stateOf(1, null, 'quiet'), '1/none/quiet');
  assert.equal(WAIT_MS, 3_600_000);
});

test('the same state keeps its entry; a new one starts now, undone, and keeps tried', () => {
  const old = entry({ done: { continue: ago(5) }, tried: ['reviewer 3'] });
  assert.deepEqual(sameOrNew(old, old.state, NOW), old);
  assert.deepEqual(sameOrNew(old, '1/h2/waits', NOW), {
    state: '1/h2/waits',
    since: NOW.toISOString(),
    done: {},
    tried: ['reviewer 3'],
  });
});

test('a missing or malformed entry counts as none', () => {
  const fresh = { state: 's', since: NOW.toISOString(), done: {}, tried: [] };
  const bad = [null, 'x', {}, { ...entry(), state: 's', since: 'soon' }, { ...entry(), state: 's', done: null }];
  for (const prev of bad) assert.deepEqual(sameOrNew(prev, 's', NOW), fresh);
  assert.deepEqual(sameOrNew({ ...entry(), state: 's', tried: [1] }, 's', NOW), fresh);
});

test('needs continues when both the state and the thread are 60 minutes old', () => {
  assert.equal(dueAction('needs', entry(), ago(60), NOW), 'continue');
  assert.equal(dueAction('needs', entry({ since: ago(59) }), ago(60), NOW), null);
  assert.equal(dueAction('needs', entry(), ago(59), NOW), null);
});

test('needs notices 60 minutes after the later of its message and the thread’s activity, then nothing', () => {
  const continued = entry({ since: ago(200), done: { continue: ago(60) } });
  assert.equal(dueAction('needs', continued, ago(60), NOW), 'notice');
  assert.equal(dueAction('needs', continued, ago(30), NOW), null);
  assert.equal(dueAction('needs', entry({ done: { continue: ago(59) } }), ago(200), NOW), null);
  assert.equal(dueAction('needs', entry({ done: { continue: ago(90), notice: ago(80) } }), ago(80), NOW), null);
});

test('failed continues at once, notices when found again, then nothing', () => {
  assert.equal(dueAction('failed', entry({ since: ago(0) }), ago(0), NOW), 'continue');
  assert.equal(dueAction('failed', entry({ done: { continue: ago(1) } }), ago(0), NOW), 'notice');
  assert.equal(dueAction('failed', entry({ done: { continue: ago(9), notice: ago(1) } }), ago(0), NOW), null);
});

test('gone and foreign notice at once, once', () => {
  for (const row of ['gone', 'foreign'] as const) {
    assert.equal(dueAction(row, entry({ since: ago(0) }), null, NOW), 'notice');
    assert.equal(dueAction(row, entry({ done: { notice: ago(1) } }), null, NOW), null);
  }
});

test('quiet notices after 60 minutes, and not for a long idle thread found just now', () => {
  assert.equal(dueAction('quiet', entry(), ago(60), NOW), 'notice');
  assert.equal(dueAction('quiet', entry({ since: ago(0) }), ago(24 * 60), NOW), null);
  assert.equal(dueAction('quiet', entry({ done: { notice: ago(1) } }), ago(90), NOW), null);
});

test('a thread without a last activity counts from since', () => {
  assert.equal(dueAction('quiet', entry(), null, NOW), 'notice');
  assert.equal(dueAction('quiet', entry({ since: ago(10) }), null, NOW), null);
});

test('switch is always due; busy, unknown and waits never act', () => {
  assert.equal(dueAction('switch', entry({ done: { notice: ago(1), continue: ago(1) } }), ago(0), NOW), 'switch');
  for (const row of ['busy', 'unknown', 'waits'] as const) assert.equal(dueAction(row, entry(), ago(90), NOW), null);
});

test('markTried records a write once, with or without an entry, and leaves the state alone', async () => {
  const key = stateKey('o/r', 7);
  const store = fakeKeyStore({ [key]: entry() });
  assert.equal(await markTried(store, key, 'reviewer 3'), true);
  assert.equal(await markTried(store, key, 'reviewer 3'), false);
  assert.equal(await markTried(store, key, 'update h1 b1'), true);
  assert.deepEqual(store.values.get(key), entry({ tried: ['reviewer 3', 'update h1 b1'] }));
  const empty = fakeKeyStore();
  assert.equal(await markTried(empty, key, 'reviewer 3'), true);
  assert.deepEqual(sameOrNew(empty.values.get(key), 's', NOW).tried, ['reviewer 3']);
});

test('markTried throws when the store fails, so the write is not made', async () => {
  const store = { ...fakeKeyStore(), update: async () => ({ failed: 'down' }) };
  await assert.rejects(markTried(store, 'k', 'x'), /down/);
});

test('an action is recorded once, and only while its state holds', async () => {
  const store = fakeKeyStore();
  const key = stateKey('o/r', 7);
  const { state } = entry();
  assert.equal(await markDone(store, key, state, 'continue', NOW), false);
  store.values.set(key, entry({ tried: ['reviewer 9'] }));
  assert.equal(await markDone(store, key, 'another', 'continue', NOW), false);
  assert.equal(await markDone(store, key, state, 'continue', NOW), true);
  assert.equal(await markDone(store, key, state, 'continue', NOW), false);
  const done = { continue: NOW.toISOString() };
  assert.deepEqual(store.values.get(key), entry({ tried: ['reviewer 9'], done }));
});
