import type { CancelEntry, CancelPurpose, Io, Op, Store } from './conductor.types.mts';
import { attempt, step } from './ops.mts';
import { cancelRun } from './ops.mts';

const CANCEL_PREFIX = 'project-conductor/cancel/';
const REASON_PREFIX = 'project-conductor ';
const PURPOSES: readonly CancelPurpose[] = ['released', 'settled', 'restart', 'stopped'];

/** The store key of a run's cancel entry. */
export function cancelKey(runId: string): string {
  return `${CANCEL_PREFIX}${runId}`;
}

/** The reason of the tick's cancel: `project-conductor <purpose> <nonce>`. */
export function cancelReason(purpose: CancelPurpose, nonce: string): string {
  return `${REASON_PREFIX}${purpose} ${nonce}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether the value is a cancel entry: one of the four purposes and a non-empty nonce. */
export function isCancelEntry(value: unknown): value is CancelEntry {
  return (
    isObject(value) &&
    PURPOSES.includes(value.purpose as CancelPurpose) &&
    typeof value.nonce === 'string' &&
    value.nonce !== ''
  );
}

/** The purpose the cleanup may count: only the reason that names the stored entry's purpose and nonce counts. */
export function purposeOf(entry: CancelEntry | null, reason: string | undefined): CancelPurpose | null {
  if (entry === null || reason === undefined) return null;
  return reason === cancelReason(entry.purpose, entry.nonce) ? entry.purpose : null;
}

/** The run's cancel entry, or null: a missing, failed or malformed entry is no entry. */
export async function readCancelEntry(store: Store, runId: string): Promise<CancelEntry | null> {
  const value = await store.get(cancelKey(runId));
  return isCancelEntry(value) ? value : null;
}

/** Deletes the cancel entry again, so a later cancel by the owner is read as the owner's. */
function* dropEntry(name: string, runId: string): Generator<Op, false, unknown> {
  yield* step(`${name}-cleanup`, async (io) => {
    await io.store.delete(cancelKey(runId));
    return null;
  });
  return false;
}

/**
 * The tick's cancel: mints a nonce inside and returns it from the recording step, writes and reads back the entry,
 * checks the run again, cancels with `project-conductor <purpose> <nonce>` and, unless the call confirms it reached
 * the target, deletes the entry again. Replay feeds the recorded nonce back, so a restart after the entry was written
 * still cancels with the nonce the entry holds. True only on a confirmed cancel; a `recheck` that answers false
 * deletes the entry and cancels nothing.
 */
export function* cancelWith(
  name: string,
  runId: string,
  purpose: CancelPurpose,
  nonceOf: () => string,
  recheck?: (io: Io) => Promise<boolean>,
): Generator<Op, boolean, unknown> {
  const key = cancelKey(runId);
  const recorded = yield* step<string | null>(name, async (io) => {
    const nonce = nonceOf();
    const written = await io.store.put(key, { purpose, nonce });
    if (written !== null) return null;
    const back = await io.store.get(key);
    return isCancelEntry(back) && back.purpose === purpose && back.nonce === nonce ? nonce : null;
  });
  if (recorded === null) return false;
  if (recheck !== undefined) {
    // The cancel's own fresh check: a changed fact between the entry and the call cancels nothing.
    // A failed lookup is a value, never a throw: the entry is always dropped and the tick never pauses inside the lock.
    const holds = yield* attempt(`${name}-recheck`, (io) => recheck(io));
    if (holds !== true) return yield* dropEntry(name, runId);
  }
  const cancelled = yield* cancelRun(`${name}-cancel`, { runId, reason: cancelReason(purpose, recorded) });
  if (cancelled === true) return true;
  return yield* dropEntry(name, runId);
}
