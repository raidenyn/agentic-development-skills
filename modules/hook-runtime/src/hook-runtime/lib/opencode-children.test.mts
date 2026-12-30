import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isActive, noteJob, queueFinished } from './opencode-children.mts';
import type { State } from './opencode.types.mts';

const stateOf = (): State =>
  ({ pendingFinished: new Map(), lifecycle: new Map(), settling: new Set(), jobs: new Set() }) as unknown as State;

test('queueFinished keeps at most 32 ids per root and drops the oldest', () => {
  const state = stateOf();
  for (let i = 0; i < 33; i++) queueFinished(state, 'root', `child${i}`);
  const ids = [...state.pendingFinished.get('root')!.keys()];
  assert.equal(ids.length, 32);
  assert.equal(ids[0], 'child1');
  assert.equal(ids.at(-1), 'child32');
});

test('queueFinished keeps all ids below the cap and does not evict a re-queued id', () => {
  const state = stateOf();
  for (let i = 0; i < 32; i++) queueFinished(state, 'root', `child${i}`);
  queueFinished(state, 'root', 'child0');
  assert.equal(state.pendingFinished.get('root')!.size, 32);
  assert.ok(state.pendingFinished.get('root')!.has('child0'));
});

test('noteJob counts only a subagent job with a child id', () => {
  const state = stateOf();
  const ignored = [
    undefined,
    null,
    'x',
    {},
    { kind: 'subagent', status: 'running' },
    { kind: 'shell', status: 'running', childSessionID: 'c' },
  ];
  for (const info of ignored) noteJob(state, info);
  assert.equal(state.jobs.size, 0);
  noteJob(state, { kind: 'subagent', status: 'running', childSessionID: 'c' });
  assert.equal(isActive(state, 'c'), true);
  noteJob(state, { kind: 'subagent', status: 'error', childSessionID: 'c' });
  assert.equal(isActive(state, 'c'), false);
});
