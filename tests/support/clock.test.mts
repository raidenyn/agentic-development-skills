// The fake clock's checkpoint helper: it waits for timers to appear and fails instead of hanging.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeClock, untilPending } from './clock.mts';

test('untilPending waits until the expected timers are pending', async () => {
  const clock = fakeClock();
  void (async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    clock.setTimer(() => {}, 10);
  })();
  await untilPending(clock, 1);
  assert.equal(clock.pending(), 1);
});

test('untilPending returns at once when the count already matches', async () => {
  const clock = fakeClock();
  await untilPending(clock, 0);
});

test('untilPending fails after its turns instead of hanging', async () => {
  const clock = fakeClock();
  await assert.rejects(untilPending(clock, 1, 3), /0 timers pending after 3 turns, expected 1/);
});
