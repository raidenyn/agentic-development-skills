import { CommandError } from './github.mts';
import { isFailure } from './ops.mts';
import type { DueAction, StateEntry, Store, ThreadRow } from './conductor.types.mts';

/** How long a thread and its state must be unchanged before a quiet thread is told; `needs` and `open` wait as set. */
export const WAIT_MS = 60 * 60 * 1000;

export const stateKey = (repo: string, issue: number): string => `project-conductor/state/${repo}#${issue}`;

export function stateOf(attempt: number, head: string | null, row: ThreadRow, need?: string): string {
  return `${attempt}/${head ?? 'none'}/${row}${need === undefined ? '' : `:${need}`}`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The stored entry, or null when it is missing or not one. */
function decode(value: unknown): StateEntry | null {
  if (!isObject(value) || typeof value.state !== 'string' || typeof value.since !== 'string') return null;
  if (value.state !== '' && Number.isNaN(Date.parse(value.since))) return null;
  if (!isObject(value.done) || !Array.isArray(value.tried)) return null;
  return value.tried.every((what) => typeof what === 'string') ? (value as unknown as StateEntry) : null;
}

/** The entry of `state`: the stored one while the state holds, else a new one that keeps what was tried. */
export function sameOrNew(prev: unknown, state: string, now: Date): StateEntry {
  const entry = decode(prev);
  if (entry?.state === state) return entry;
  return { state, since: now.toISOString(), done: {}, tried: entry?.tried ?? [] };
}

/** Whether a once-only write was tried already. A store failure throws. */
export async function wasTried(store: Store, key: string, what: string): Promise<boolean> {
  return (await readTried(store, key)).includes(what);
}

/** Records a once-only write before it is made; false when it was tried already. A store failure throws. */
export async function markTried(store: Store, key: string, what: string): Promise<boolean> {
  let first = false;
  const stored = await store.update(key, (prev) => {
    const entry = decode(prev) ?? { state: '', since: '', done: {}, tried: [] };
    first = !entry.tried.includes(what);
    return first ? { ...entry, tried: [...entry.tried, what] } : entry;
  });
  if (isFailure(stored)) throw new CommandError(stored.failed);
  return first;
}

/** Every once-only write the entry says was tried, oldest first. A store failure throws. */
export async function readTried(store: Store, key: string): Promise<string[]> {
  const stored = await store.get(key);
  if (isFailure(stored)) throw new CommandError(stored.failed);
  return decode(stored)?.tried ?? [];
}

/** Forgets the state and its actions, so the next tick judges the item anew; what was tried stays. A store failure throws. */
export async function resetState(store: Store, key: string): Promise<void> {
  const stored = await store.update(key, (prev) => ({
    state: '',
    since: '',
    done: {},
    tried: decode(prev)?.tried ?? [],
  }));
  if (isFailure(stored)) throw new CommandError(stored.failed);
}

/** Records an action of `state` before it is made; false when it was made already or the item moved on. A store failure throws. */
export async function markDone(
  store: Store,
  key: string,
  state: string,
  action: 'continue' | 'notice',
  now: Date,
): Promise<boolean> {
  let first = false;
  const stored = await store.update(key, (prev) => {
    const entry = decode(prev);
    first = entry?.state === state && entry.done[action] === undefined;
    return first ? { ...entry!, done: { ...entry!.done, [action]: now.toISOString() } } : prev;
  });
  if (isFailure(stored)) throw new CommandError(stored.failed);
  return first;
}

/** Whether `wait` passed since the latest of the times; one that is missing does not count. */
function waited(wait: number, now: Date, ...times: (string | null | undefined)[]): boolean {
  const known = times.map((time) => Date.parse(time ?? '')).filter((time) => !Number.isNaN(time));
  return now.getTime() - Math.max(...known) >= wait;
}

function needsAction(entry: StateEntry, last: string | null, now: Date, wait: number): DueAction | null {
  if (entry.done.continue === undefined) return waited(wait, now, entry.since, last) ? 'continue' : null;
  return waited(wait, now, entry.done.continue, last) ? 'notice' : null;
}

/** The action of a row that is due now: each once per state, and the switch on every tick that finds its row. */
export function dueAction(
  row: ThreadRow,
  entry: StateEntry,
  last: string | null,
  now: Date,
  nudge: number,
): DueAction | null {
  if (row === 'switch') return 'switch';
  if (entry.done.notice !== undefined) return null;
  switch (row) {
    case 'gone':
    case 'foreign':
      return 'notice';
    case 'needs':
    case 'open':
      return needsAction(entry, last, now, nudge);
    case 'failed':
      return entry.done.continue === undefined ? 'continue' : 'notice';
    case 'quiet':
      return waited(WAIT_MS, now, entry.since, last) ? 'notice' : null;
    default:
      return null;
  }
}
