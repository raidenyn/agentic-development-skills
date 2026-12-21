// The session-wide state (spec "Session state", "Session change set", "Arming by the apply skill"):
// one `session.json` in the Git-common session directory, so every agent context of a session, in
// every worktree of the repository, and the main context's turn end share it. It holds the change
// names of successful `openspec` calls and the apply flag, recorded at moments, and the stop and run
// stop records the turn end writes. It takes the ledger's lock primitive in the same directory, so a
// write is guarded and serialized the same way a ledger write is; a broken file reads as empty and is
// replaced. The delivery ledgers stay checkout-local, in the runtime's per-checkout state directory.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promptSkill } from './deliver.mts';
import { holdLock } from './ledger.mts';
import { writeJsonAtomic } from '../../../../hook-runtime/api/lib/state.mts';
import { commonGitDir } from './stops.mts';
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { HoldLockOptions } from './ledger.types.mts';
import type {
  ChildEntry,
  EndedChild,
  KnownChild,
  RunStopRecord,
  SessionKey,
  SessionOperation,
  SessionState,
  StopRecord,
} from './session.types.mts';

export const SESSION_FILE = 'session.json';
const CHANGE_CAP = 20; // the newest change names kept
export const CHILD_CAP = 32; // each of `children`, `known` and `ended`
const APPLY = 'openspec-apply-change';
// A change name: `[a-z0-9][a-z0-9-]{0,63}`. The `--change` argument carries one in either spelling
// and with or without a quote, and a name ends before any further name character, so a longer name
// never matches a prefix of itself.
const NAME = '[a-z0-9][a-z0-9-]{0,63}';
const NAME_FULL = new RegExp(`^${NAME}$`);
const CHANGE_ARG = new RegExp(`--change(?:=|\\s+)["']?(${NAME})(?![a-z0-9-])`, 'g');
const OPENSPEC = /\bopenspec\b/;

const empty = (): SessionState => ({ version: 1, changes: [], applied: false, stops: [] });
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

// How the shared state names a session, identical to the runtime's `sessions/<host>-<session>`:
// every character outside the safe set becomes `_`, and an empty or all-dot name gains a leading `_`.
const clean = (id: unknown): string => {
  const s = String(id ?? '').replace(/[^A-Za-z0-9._-]/g, '_');
  return s === '' || /^\.+$/.test(s) ? `_${s}` : s;
};

/**
 * The Git-common session directory, `<common git dir>/agent-harness/hooked-rules/sessions/
 * <host>-<session>`, which holds `session.json` and its lock. It is read from the filesystem, never
 * by running git, and follows the session across the repository's worktrees; the per-agent delivery
 * ledgers stay in the runtime's checkout-local state directory.
 */
export function sessionDir({ repoRoot, host, sessionId }: SessionKey): string {
  const common = commonGitDir(repoRoot);
  if (common === null) throw new Error(`cannot find the git common directory of ${repoRoot}`);
  return join(common, 'agent-harness', 'hooked-rules', 'sessions', `${clean(host)}-${clean(sessionId)}`);
}

// The change names of a successful shell `openspec` call in the command line, in order. Only a call
// that succeeded records: a failed one tells nothing about the change it named.
function changeNames(event: EventPayload): string[] {
  if (event.type !== 'tool.after' || event.ok !== true) return [];
  if (event.tool?.kind !== 'shell' || typeof event.command !== 'string') return [];
  if (!OPENSPEC.test(event.command)) return [];
  return [...event.command.matchAll(CHANGE_ARG)].map((match) => match[1] as string);
}

// `superspec:openspec-apply-change` arms too, so only the part after the last `:` is compared.
const isApply = (skill: string | null) => skill !== null && skill.slice(skill.lastIndexOf(':') + 1) === APPLY;

// The apply flag is set by a Skill call, never by a read of the SKILL.md, nor by a failed call.
function arms(event: EventPayload): boolean {
  if (event.type === 'prompt') return isApply(promptSkill(event.prompt ?? ''));
  if (event.type !== 'tool.after' || event.ok !== true || event.skillVia !== 'call') return false;
  return isApply(event.skill ?? null);
}

// The 20 newest names, with a recorded name moved to the newest end. The rebuilt list is compared to
// the original as a whole, so an event that restores the same order (for example `--change a
// --change b` on `['a', 'b']`) writes nothing.
function withChanges(state: SessionState, names: string[]): SessionState {
  if (names.length === 0) return state;
  let changes = [...state.changes];
  for (const name of names) changes = [...changes.filter((change) => change !== name), name];
  const kept = changes.length > CHANGE_CAP ? changes.slice(changes.length - CHANGE_CAP) : changes;
  const same = kept.length === state.changes.length && kept.every((change, i) => change === state.changes[i]);
  return same ? state : { ...state, changes: kept };
}

/**
 * The session after one event: the change names of a successful shell `openspec` call, and the apply
 * flag of an apply skill call or a `/openspec-apply-change` prompt (a namespaced name arms too). It is
 * pure, and returns the same object when the event records nothing. Stop records are left alone.
 */
export function recordSession(state: SessionState, event: EventPayload): SessionState {
  const next = withChanges(state, changeNames(event));
  if (!next.applied && arms(event)) return { ...next, applied: true };
  return next;
}

// A stop record, or null when the stored value is not one. A file holding an unreadable record is
// corrupt rather than partly trusted, since the turn end writes the records as one list.
function readStop(value: unknown): StopRecord | null {
  if (!isObject(value)) return null;
  if (typeof value.change !== 'string' || value.change === '') return null;
  if (typeof value.iteration !== 'number' || !Number.isInteger(value.iteration) || value.iteration < 0) return null;
  if (value.verify !== 'none' && value.verify !== 'pass') return null;
  if (typeof value.id !== 'string' || value.id === '') return null;
  return { change: value.change, iteration: value.iteration, verify: value.verify, id: value.id };
}

// A run stop record, or null when the stored value is not one. Like `readStop`, a bad entry makes
// the whole file corrupt, since the turn end writes the records as one list.
function readRunStop(value: unknown): RunStopRecord | null {
  if (!isObject(value)) return null;
  if (typeof value.launchKey !== 'string' || value.launchKey === '') return null;
  if (value.phase !== 'plan' && value.phase !== 'implement') return null;
  if (typeof value.id !== 'string' || value.id === '') return null;
  return { launchKey: value.launchKey, phase: value.phase, id: value.id };
}

// The stop records of a session value, or null when an entry is not one. Kept beside `readRunStops`
// so `parseSession` stays inside the lint complexity limit.
function readStops(value: unknown[]): StopRecord[] | null {
  const stops: StopRecord[] = [];
  for (const item of value) {
    const record = readStop(item);
    if (record === null) return null;
    stops.push(record);
  }
  return stops;
}

// The run stop records of a session value: undefined when the key is absent (an older file has
// none), null when the key is not a list of valid records. A non-array value is as corrupt as a bad
// entry, exactly as for `stops`.
function readRunStops(value: unknown): RunStopRecord[] | null | undefined {
  if (!isObject(value) || !Object.hasOwn(value, 'runStops')) return undefined;
  if (!Array.isArray(value.runStops)) return null;
  const runStops: RunStopRecord[] = [];
  for (const item of value.runStops) {
    const record = readRunStop(item);
    if (record === null) return null;
    runStops.push(record);
  }
  return runStops;
}

const isRole = (v: unknown): v is 'writer' | 'review' => v === 'writer' || v === 'review';
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';
const optionalOf = (v: unknown, type: 'string' | 'boolean') => v === undefined || typeof v === type;

// An open child entry, or null when the stored value is not one.
function readChild(value: unknown): ChildEntry | null {
  if (!isObject(value)) return null;
  const { callId, role, tool, starter, startedAt, id } = value;
  if (!isText(callId) || !isRole(role) || !isText(tool) || !isText(starter)) return null;
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || !optionalOf(id, 'string')) return null;
  for (const flag of ['background', 'shell', 'continued', 'waiting'])
    if (!optionalOf(value[flag], 'boolean')) return null;
  return value as unknown as ChildEntry;
}

// A known child: a role, with an optional call id and id.
function readKnown(value: unknown): KnownChild | null {
  if (!isObject(value) || !isRole(value.role)) return null;
  if (!optionalOf(value.callId, 'string') || !optionalOf(value.id, 'string')) return null;
  return value as unknown as KnownChild;
}

// An ended child: a non-empty id and how its end was seen.
function readEnded(value: unknown): EndedChild | null {
  if (!isObject(value) || !isText(value.id)) return null;
  return value.by === 'turn' || value.by === 'notice' ? (value as unknown as EndedChild) : null;
}

// One optional child list of a session value, like `readRunStops`: undefined when the key is absent,
// null when it is not a list of at most CHILD_CAP valid items.
function readList<T>(value: unknown, key: string, read: (item: unknown) => T | null): T[] | null | undefined {
  if (!isObject(value) || !Object.hasOwn(value, key)) return undefined;
  const list = value[key];
  if (!Array.isArray(list) || list.length > CHILD_CAP) return null;
  const items: T[] = [];
  for (const item of list) {
    const parsed = read(item);
    if (parsed === null) return null;
    items.push(parsed);
  }
  return items;
}

// The three child lists of a session value, as the keys to add to the state, or null when one is
// invalid. An absent list adds no key.
function readChildLists(value: unknown): Pick<SessionState, 'children' | 'known' | 'ended'> | null {
  const children = readList(value, 'children', readChild);
  const known = readList(value, 'known', readKnown);
  const ended = readList(value, 'ended', readEnded);
  if (children === null || known === null || ended === null) return null;
  return {
    ...(children === undefined ? {} : { children }),
    ...(known === undefined ? {} : { known }),
    ...(ended === undefined ? {} : { ended }),
  };
}

// The session text, or null when it is not this version's JSON with this version's shape. The change
// set is held to the invariants a write produces — valid names, no duplicates, at most 20 — so a file
// hand-edited or written by another version takes the corrupt-file repair path rather than being
// trusted with a set the turn end would then reason wrongly about.
function parseSession(text: string): SessionState | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value) || value.version !== 1) return null;
  const changes = value.changes;
  if (!Array.isArray(changes) || changes.length > CHANGE_CAP) return null;
  const seen = new Set<string>();
  for (const change of changes) {
    if (typeof change !== 'string' || !NAME_FULL.test(change) || seen.has(change)) return null;
    seen.add(change);
  }
  if (typeof value.applied !== 'boolean' || !Array.isArray(value.stops)) return null;
  const stops = readStops(value.stops);
  if (stops === null) return null;
  const runStops = readRunStops(value);
  if (runStops === null) return null;
  const lists = readChildLists(value);
  if (lists === null) return null;
  const state: SessionState = { version: 1, changes, applied: value.applied, stops, ...lists };
  return runStops === undefined ? state : { ...state, runStops };
}

/**
 * The session at its directory. A missing file is empty and not corrupt; a broken file is empty and
 * corrupt, so the caller repairs it under the lock even when the event records nothing.
 */
export function readSession(dir: string): { state: SessionState; corrupt: boolean } {
  let text: string;
  try {
    text = readFileSync(join(dir, SESSION_FILE), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: empty(), corrupt: false };
    throw error;
  }
  const state = parseSession(text);
  return state === null ? { state: empty(), corrupt: true } : { state, corrupt: false };
}

/**
 * Write the session atomically. Only a caller that owns the session lock may call it. The `runStops`,
 * `children`, `known` and `ended` keys are omitted when their list is empty, so a state that never met a run keeps the older file shape.
 */
export function writeSession(dir: string, state: SessionState): void {
  const value: SessionState = { ...state };
  if (value.runStops?.length === 0) delete value.runStops;
  if (value.children?.length === 0) delete value.children;
  if (value.known?.length === 0) delete value.known;
  if (value.ended?.length === 0) delete value.ended;
  writeJsonAtomic(join(dir, SESSION_FILE), value);
}

/** The session lock's failure text, shared by the handler so every path reports it identically. */
export const SESSION_LOST = 'the session lock could not be won in time';

/**
 * Run fn on the session under its lock, and write the session fn returns.
 *
 * Callers in one process are serialized per session directory before the lock is tried, and the lock
 * orders separate processes. When the lock is lost fn still runs, with `locked: false`: a callback
 * that returns null writes nothing and resolves null, while one that returns a state writes nothing
 * and rejects with `SESSION_LOST`, so a caller never reports a value whose state was not written.
 * Ownership is also read again at the write, after the read and the callback: a lock another
 * dispatch took over writes nothing and rejects with `SESSION_LOST`. `live()` is read once more
 * immediately before the write; when it is false nothing is written and the call resolves null, so a
 * release that missed its own window keeps the record. A broken file is replaced by the next locked
 * write, even when fn returns the state it was given. A caller must not take the ledger lock before
 * this one: the lock order is session, then ledger, so a turn end that takes only the session lock
 * cannot deadlock with a moment.
 */
export async function withSession<T>(
  dir: string,
  fn: SessionOperation<T>,
  options: HoldLockOptions = {},
): Promise<T | null> {
  const live = options.live ?? (() => true);
  const held = await holdLock(dir, options);
  try {
    const { state, corrupt } = readSession(dir);
    const result = fn(state, held.owned());
    if (result === null) return null;
    // The last ownership read, then liveness immediately before the write: a lock lost after
    // acquisition rejects, while a caller whose own window has passed writes nothing and resolves
    // null. Liveness is the final check so a slow ownership read cannot let a late release through.
    if (!held.owned()) throw new Error(SESSION_LOST);
    if (result.state === state && !corrupt) return result.value;
    if (!held.owned()) throw new Error(SESSION_LOST);
    if (!live()) return null;
    writeSession(dir, result.state);
    return result.value;
  } finally {
    await held.release();
  }
}
