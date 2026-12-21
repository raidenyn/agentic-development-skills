import { readReadmeById } from './board.mts';
import { boardKey } from './run-key.mts';
import { parseSettings } from './settings.mts';
import type { BoardRef, Deps, Store, StoreFailure } from './conductor.types.mts';

/** The store entries of the last full pass per board: `project-conductor/pass/<canonical board URL>`, `{ at }`. */
export const PASS_PREFIX = 'project-conductor/pass/';

const MINUTE = 60_000;
/**
 * Half the tick timer's 10-minute period. Two ticks reach a board at different offsets from their timer (discovery,
 * the lock wait, boards conducted before it), so a pass that is due within this slack counts as due: the board is then
 * conducted at the first timer after the gap, not one period later.
 */
export const PACE_SLACK_MS = 5 * MINUTE;

/** The store key of a board's last full pass. */
export function passKey(url: string): string {
  return `${PASS_PREFIX}${boardKey(url)}`;
}

/** The time a pass record holds, or null when the entry is absent, failed to read or holds no valid time. */
function passTime(value: unknown): number | null {
  const at = (value as { at?: unknown } | null)?.at;
  if (typeof at !== 'string') return null;
  const time = Date.parse(at);
  return Number.isNaN(time) ? null : time;
}

/**
 * Why a timer tick skips the board, or null when it conducts it: the board's last full pass is less than `minutes` ago,
 * less the slack of `PACE_SLACK_MS`. No record, an unreadable one or one in the future conducts the board.
 */
export function paceReason(record: unknown, minutes: number | null, now: Date): string | null {
  const last = passTime(record);
  if (last === null || minutes === null) return null;
  const age = now.getTime() - last;
  if (age < 0 || age >= minutes * MINUTE - PACE_SLACK_MS) return null;
  const ago = Math.floor(age / MINUTE);
  return `the last full pass was ${ago} minutes ago, under reconcileMinutes ${minutes}`;
}

/**
 * The pacing of a timer tick: the board's readme for its `reconcileMinutes` and the board's pass record. A readme whose
 * value is invalid conducts the board, so the preflight reports the gap.
 */
export async function timerPace(deps: Deps, store: Store, board: BoardRef): Promise<string | null> {
  const record = await store.get(passKey(board.url));
  if (passTime(record) === null) return null;
  const { settings } = parseSettings(await readReadmeById(deps.gh, board.id));
  return paceReason(record, settings.reconcileMinutes, deps.now());
}

/**
 * Records the board's full pass at the time it started, not the time it ended: the timer fires on a fixed period, so a
 * pass stamped at its end would make the tick `reconcileMinutes` later see an age just under the limit and skip.
 */
export function recordPass(store: Store, url: string, startedAt: string): Promise<StoreFailure | null> {
  return store.put(passKey(url), { at: startedAt });
}
