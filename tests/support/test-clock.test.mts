// Both modes of the test clock, on a fake target whose real time moves only when the test moves it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeClock } from './clock.mts';
import {
  type ClockTarget,
  installHeld,
  inheritedExecArgv,
  installSlow,
  LONG_TIMER_MS,
  SLOW_FACTOR,
  stretchLimits,
  stretchTimers,
} from './test-clock.mts';

const START = 5_000_000;

function fakeTarget() {
  const real = fakeClock(START);
  const polls: (() => void)[] = [];
  const target: ClockTarget = {
    Date: { now: real.now },
    performance: { timeOrigin: START },
    // Never aborts by itself: the held clock must replace it.
    AbortSignal: { timeout: () => new AbortController().signal },
    setTimeout: (fn, ms = 0) => real.setTimer(fn, ms),
    clearTimeout: (handle) => real.clearTimer(handle),
    setInterval: (fn) => {
      polls.push(fn);
      return {};
    },
  };
  return {
    real,
    target,
    poll: () => {
      for (const fn of polls) fn();
    },
  };
}

const fired = (target: ClockTarget, ms: number) => {
  const seen = { done: false, handle: undefined as unknown };
  seen.handle = target.setTimeout(() => {
    seen.done = true;
  }, ms);
  return seen;
};

test('slow: time and long timers run 100 times slower; short timers keep their length', async () => {
  const { real, target } = fakeTarget();
  const restore = installSlow(target, START);
  const long = fired(target, 2000);
  const short = fired(target, LONG_TIMER_MS - 1);
  await real.advance(2000 * SLOW_FACTOR - 1);
  assert.equal(short.done, true);
  assert.equal(long.done, false);
  assert.equal(target.Date.now(), START + 1999);
  await real.advance(1);
  assert.equal(long.done, true);
  restore();
  assert.equal(target.Date.now(), real.now());
});

// A process starts a fraction of a ms after the epoch, the floor of the first one's start, or, as
// a child that inherits the epoch, long after it.
const STARTS = [
  ['the first process', 0.5],
  ['a child process', 5000.5],
] as const;
const MODES = [
  ['slow', (target: ClockTarget) => installSlow(target, START)],
  ['held', (target: ClockTarget) => installHeld(target, START, () => null)],
] as const;

for (const [mode, install] of MODES)
  for (const [who, after] of STARTS)
    test(`${mode}: ${who} never reads Date.now below its own timeOrigin`, async () => {
      const { real, target } = fakeTarget();
      await real.advance(Math.ceil(after));
      target.performance.timeOrigin = START + after;
      const restore = install(target);
      assert.ok(target.Date.now() >= target.performance.timeOrigin);
      restore();
      assert.equal(target.performance.timeOrigin, START + after);
    });

test('stretched timers leave Date.now real', async () => {
  const { real, target } = fakeTarget();
  const restore = stretchTimers(target);
  const long = fired(target, 2000);
  await real.advance(2000);
  assert.equal(long.done, false);
  assert.equal(target.Date.now(), START + 2000);
  restore();
  const after = fired(target, 2000);
  await real.advance(2000);
  assert.equal(after.done, true, 'restored');
});

test('held: nothing long expires until release, which moves time ahead and lets it run', async () => {
  const { real, target, poll } = fakeTarget();
  let released: string | null = null;
  installHeld(target, START, () => released);
  const due = fired(target, 3000);
  const later = fired(target, 5000);
  const cleared = fired(target, 1000);
  const short = fired(target, 50);
  await real.advance(60_000);
  assert.equal(short.done, true);
  assert.equal(due.done, false);
  assert.equal(cleared.done, false);
  assert.equal(target.Date.now(), START);

  released = `3000 ${real.now()}`;
  poll();
  target.clearTimeout(cleared.handle);
  await real.advance(0);
  assert.equal(due.done, true);
  assert.equal(later.done, false);
  assert.equal(cleared.done, false, 'a timer cleared after the release stays cleared');
  assert.equal(target.Date.now(), START + 3000);
  await real.advance(2000);
  assert.equal(later.done, true);
  assert.equal(target.Date.now(), START + 5000);
});

test('held: a timer cleared before the release never fires', async () => {
  const { real, target, poll } = fakeTarget();
  let released: string | null = null;
  installHeld(target, START, () => released);
  const cleared = fired(target, 1000);
  target.clearTimeout(cleared.handle);
  released = `5000 ${real.now()}`;
  poll();
  await real.advance(10_000);
  assert.equal(cleared.done, false);
});

test('held: AbortSignal.timeout aborts when the clock is advanced to it, not before', async () => {
  const { real, target, poll } = fakeTarget();
  let moved: string | null = null;
  const native = target.AbortSignal.timeout;
  const restore = installHeld(target, START, () => moved);
  const signal = target.AbortSignal.timeout(2000);
  await real.advance(60_000);
  assert.equal(signal.aborted, false);
  moved = '2000 0';
  poll();
  await real.advance(0);
  assert.equal(signal.reason?.name, 'TimeoutError');
  restore();
  assert.equal(target.AbortSignal.timeout, native);
});

test('held: a delay the real AbortSignal.timeout rejects still reaches it', () => {
  const { target } = fakeTarget();
  target.AbortSignal.timeout = (ms) => {
    throw new RangeError(`out of range: ${ms}`);
  };
  installHeld(target, START, () => null);
  assert.throws(() => target.AbortSignal.timeout(600.5), /out of range: 600.5/);
});

test('held: an advance expires only what is due by then and leaves time standing', async () => {
  const { real, target, poll } = fakeTarget();
  let moved: string | null = null;
  installHeld(target, START, () => moved);
  const first = fired(target, 2000);
  const second = fired(target, 3000);
  moved = '2000 0';
  poll();
  await real.advance(0);
  assert.equal(first.done, true);
  assert.equal(second.done, false);
  const next = fired(target, 1000);
  await real.advance(60_000);
  assert.equal(second.done, false);
  assert.equal(next.done, false, 'set after the advance: due at 3000');
  assert.equal(target.Date.now(), START + 2000);

  moved = '3000 0';
  poll();
  await real.advance(0);
  assert.equal(second.done, true);
  assert.equal(next.done, true);
});

// A hook starts a child and sets its cut-off timer in one turn. The child's checkpoint can reach the
// test, and the test can move the clock, before the hook gets to the timer.
test('held: a move written during a turn takes effect after it, so a timer that turn still sets is due', async () => {
  const { real, target, poll } = fakeTarget();
  let moved: string | null = null;
  installHeld(target, START, () => moved);
  moved = '2000 0';
  assert.equal(target.Date.now(), START, 'time stands still within the turn');
  const cutOff = fired(target, 2000);
  poll();
  await real.advance(0);
  assert.equal(cutOff.done, true);
  assert.equal(target.Date.now(), START + 2000);
});

test('held: a process that starts after a move starts at the moved time', async () => {
  const { real, target, poll } = fakeTarget();
  installHeld(target, START, () => '2000 0');
  assert.equal(target.Date.now(), START + 2000);
  const next = fired(target, 1000);
  poll();
  await real.advance(60_000);
  assert.equal(next.done, false, 'due at 3000');
});

test('child process limits of long timers are stretched, the rest of a call is as given', () => {
  const calls: unknown[][] = [];
  const record = (...args: unknown[]) => calls.push(args);
  const module = { execFileSync: record, spawn: record };
  const restore = stretchLimits(module);
  const options = { cwd: '/x', timeout: 2000 };
  module.execFileSync('git', ['rev-parse'], options);
  module.spawn('git', { timeout: LONG_TIMER_MS - 1 });
  module.spawn('git', ['status']);
  assert.deepEqual(calls, [
    ['git', ['rev-parse'], { cwd: '/x', timeout: 2000 * SLOW_FACTOR }],
    ['git', { timeout: LONG_TIMER_MS - 1 }],
    ['git', ['status']],
  ]);
  assert.equal(options.timeout, 2000, 'the caller keeps its own options');
  restore();
  assert.equal(module.execFileSync, record);
});

test('a wrapped worker inherits the flags a worker accepts, with relative modules made absolute', () => {
  const argv = [
    '--stack-trace-limit=10',
    '--import=./a.mts',
    '--import',
    './b.mts',
    '--import',
    'file:///c.mjs',
    '--disable-warning=ExperimentalWarning',
    '--experimental-vm-modules',
    '--test-timeout=60000',
  ];
  assert.deepEqual(inheritedExecArgv(argv, '/repo'), [
    '--import=file:///repo/a.mts',
    '--import',
    'file:///repo/b.mts',
    '--import',
    'file:///c.mjs',
    '--disable-warning=ExperimentalWarning',
    '--experimental-vm-modules',
  ]);
});
