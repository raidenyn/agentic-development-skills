// Generated from modules/execution/src/conductor/lib/start-pause.mts by scripts/build.mts. Do not edit.
const MINUTE_MS = 60_000;
/** Failed starts older than a day do not count. */
const WINDOW_MS = 24 * 60 * MINUTE_MS;
/** The pause after the second failed start; it doubles with each further one. */
const FIRST_PAUSE_MS = 10 * MINUTE_MS;
const LONGEST_PAUSE_MS = 60 * MINUTE_MS;

/**
 * Why an item whose starts keep failing waits, or null when it may start. A failed start releases its claim, and the
 * release makes the item Ready again under a new stamp: without a pause every tick would claim and release it, and a
 * board with one slot would never come to the next item. One failure makes no pause.
 */
export function startPause(runs, now) {
  const at = Date.parse(now);
  const failed = runs
    .filter((run) => run.status === 'stopped')
    .map((run) => Date.parse(run.endedAt ?? run.startedAt))
    .filter((ended) => at - ended < WINDOW_MS);
  if (failed.length < 2) return null;
  const pause = Math.min(FIRST_PAUSE_MS * 2 ** (failed.length - 2), LONGEST_PAUSE_MS);
  const next = Math.max(...failed) + pause;
  if (at >= next) return null;
  return `${failed.length} starts failed; the next try is after ${new Date(next).toISOString()}`;
}
