// The session slot of the superspec guards (spec "Session state", "Session change set", "Arming by the
// apply skill"): the change names of successful `openspec` calls, the apply flag and the child lists.
// `recordGuardState` is pure; `parseGuardState` holds a stored slot to what a write produces.
import { promptSkill } from '../../../../rule-engine/api/lib/prompt.mts';
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import { readScenarios } from './scenario-state.mts';
import type { ChildEntry, EndedChild, GuardState, KnownChild } from './session.types.mts';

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

export const emptyGuardState = (): GuardState => ({ changes: [], applied: false });
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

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
function withChanges(state: GuardState, names: string[]): GuardState {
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
 * pure, and returns the same object when the event records nothing.
 */
export function recordGuardState(state: GuardState, event: EventPayload): GuardState {
  const next = withChanges(state, changeNames(event));
  if (!next.applied && arms(event)) return { ...next, applied: true };
  return next;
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
function readChildLists(value: unknown): Pick<GuardState, 'children' | 'known' | 'ended'> | null {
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

/**
 * The stored slot, or null when it is not one. The change set is held to the invariants a write
 * produces (valid names, no duplicates, at most 20), so a hand-edited slot is replaced rather than
 * trusted with a set the turn end would then reason wrongly about.
 */
export function parseGuardState(value: unknown): GuardState | null {
  if (!isObject(value)) return null;
  const changes = value.changes;
  if (!Array.isArray(changes) || changes.length > CHANGE_CAP) return null;
  const seen = new Set<string>();
  for (const change of changes) {
    if (typeof change !== 'string' || !NAME_FULL.test(change) || seen.has(change)) return null;
    seen.add(change);
  }
  if (typeof value.applied !== 'boolean') return null;
  const lists = readChildLists(value);
  if (lists === null) return null;
  const scenarios = readScenarios(value.scenarios);
  return { changes, applied: value.applied, ...lists, ...(scenarios === undefined ? {} : { scenarios }) };
}

/** A slot without empty child lists, so a session that never met a child keeps the small shape. */
export function tidy(state: GuardState): GuardState {
  const value = { ...state };
  if (value.children?.length === 0) delete value.children;
  if (value.known?.length === 0) delete value.known;
  if (value.ended?.length === 0) delete value.ended;
  return value;
}
