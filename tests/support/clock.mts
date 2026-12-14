// A fake clock for createRuntime, createOpencodePlugin and the supervisor's timers: `now`,
// `setTimer` and `clearTimer` share one time that moves only when the test moves it, so no result
// depends on the wall clock.
import { setTimeout as sleep } from 'node:timers/promises';
import type { RuntimeOptions } from '../../src/hook-runtime/lib/runtime.mts';

export type Timer = object;

export interface FakeClock {
  now: NonNullable<RuntimeOptions['now']>;
  setTimer: NonNullable<RuntimeOptions['setTimer']>;
  clearTimer: NonNullable<RuntimeOptions['clearTimer']>;
  timers: {
    now: NonNullable<RuntimeOptions['now']>;
    setTimer: NonNullable<RuntimeOptions['setTimer']>;
    clearTimer: NonNullable<RuntimeOptions['clearTimer']>;
  };
  pending(): number;
  advance(ms: number): Promise<void>;
  run<T>(promise: Promise<T>): Promise<T>;
}

interface TimerEntry {
  at: number;
  seq: number;
  fn: () => void;
}

/**
 * `advance(ms)` runs every timer due by then, earliest first, moving `now` to each one's moment.
 * `run(promise)` fires the next timer again and again until the promise settles. With no timer to
 * fire it waits for the code under test, whose real work may still set one, and fails after
 * `idlePolls` waits of 1 ms or more. Promise callbacks settle before each step.
 */
export function fakeClock(start = 1_000_000, { idlePolls = 5000 } = {}): FakeClock {
  let t = start;
  let seq = 0;
  const timers = new Set<TimerEntry>();
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  };
  const next = (): TimerEntry | undefined => [...timers].sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
  const fire = (timer: TimerEntry): void => {
    timers.delete(timer);
    t = Math.max(t, timer.at);
    timer.fn();
  };
  const now = (): number => t;
  const setTimer = (fn: () => void, ms: number): Timer => {
    const timer = { at: t + Math.max(0, ms), seq: ++seq, fn };
    timers.add(timer);
    return timer;
  };
  const clearTimer = (timer: unknown): void => {
    timers.delete(timer as TimerEntry);
  };
  const clock: FakeClock = {
    now,
    setTimer,
    clearTimer,
    timers: { now, setTimer, clearTimer },
    pending: (): number => timers.size,
    async advance(ms: number): Promise<void> {
      if (!(ms >= 0)) throw new Error(`fake clock: advance(${ms}) would move time backwards`);
      const end = t + ms;
      for (;;) {
        await settle();
        const timer = next();
        if (!timer || timer.at > end) break;
        fire(timer);
      }
      t = end;
      await settle();
    },
    async run<T>(promise: Promise<T>): Promise<T> {
      let done = false;
      const watched = promise.finally(() => {
        done = true;
      });
      watched.catch(() => {});
      for (let idle = 0; ; ) {
        await settle();
        if (done) return watched;
        const timer = next();
        if (timer) {
          fire(timer);
          idle = 0;
        } else if (++idle > idlePolls) throw new Error('fake clock: the promise is pending and no timer is left');
        else await sleep(1);
      }
    },
  };
  return clock;
}

/**
 * Polls `setImmediate` until `clock.pending()` is `n`, so a fake-clock checkpoint waits for the timer
 * it expects and fails after `turns` turns instead of hanging the test.
 */
export async function untilPending(clock: FakeClock, n: number, turns = 1000): Promise<void> {
  for (let i = 0; i < turns; i++) {
    if (clock.pending() === n) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error(`fake clock: ${clock.pending()} timers pending after ${turns} turns, expected ${n}`);
}
