// Compares the harness event reference's fixed tables with contracts/harness-events/contract.json.
// The reference is prose for readers; this module reads only the event, never-sent and phase
// tables and reports the fields, types, presence, values, never-sent values and phases that differ.
//
// The markdown shape (design D2): `## \`<event>\`` starts an event section whose first
// `| Field | Type | Presence | Values | Meaning |` table gives its fields and whose
// `| Field | Never sent values |` table gives the values that are never sent;
// `## Phase report` holds a `| Phase |` table. A row counts only when its first cell is one
// backticked name. A level-2 heading ends a section; a `### Never sent` heading does not.
// A fenced code block is an example for a reader, so its lines are skipped.

export interface FieldSpec {
  type: string;
  presence: string;
  values: string[] | null;
}

export interface EventsView {
  events: Map<string, Map<string, FieldSpec>>;
  notSent: Map<string, Map<string, string[]>>;
  phases: string[];
}

const FIELD_HEADER = ['Field', 'Type', 'Presence', 'Values', 'Meaning'];
const NOT_SENT_HEADER = ['Field', 'Never sent values'];
const NOT_SENT_CELLS = 2;

interface ParseState {
  events: Map<string, Map<string, FieldSpec>>;
  notSent: Map<string, Map<string, string[]>>;
  phases: Set<string>;
  event: string | null;
  section: 'event' | 'phase' | null;
  table: 'fields' | 'notSent' | 'phase' | null;
  fieldsSeen: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : String(value);
}

function sortUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

function parseTokens(cell: string): string[] {
  const tokens = [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1].trim());
  return sortUnique(tokens);
}

function parseValues(cell: string): string[] | null {
  return cell.trim() === 'free' ? null : parseTokens(cell);
}

function backtickedName(cell: string): string | null {
  const match = /^`([^`]+)`$/.exec(cell.trim());
  return match === null ? null : match[1];
}

function splitRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;
  return trimmed
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
}

function sameCells(cells: string[], expected: string[]): boolean {
  return cells.length === expected.length && cells.every((cell, index) => cell === expected[index]);
}

function isSeparator(cells: string[]): boolean {
  return cells.every((cell) => /^:?-+:?$/.test(cell));
}

function startSection(state: ParseState, text: string): void {
  const heading = text.trim();
  const name = backtickedName(heading);
  state.event = null;
  state.section = null;
  state.table = null;
  if (name !== null) {
    state.event = name;
    state.section = 'event';
    state.fieldsSeen = false;
    if (!state.events.has(name)) state.events.set(name, new Map());
  } else if (heading === 'Phase report') {
    state.section = 'phase';
  }
}

function addNotSent(state: ParseState, field: string, cell: string): void {
  if (state.event === null) return;
  let fields = state.notSent.get(state.event);
  if (fields === undefined) {
    fields = new Map();
    state.notSent.set(state.event, fields);
  }
  fields.set(field, sortUnique([...(fields.get(field) ?? []), ...parseTokens(cell)]));
}

function readRow(state: ParseState, cells: string[], name: string): void {
  if (state.table === 'fields' && state.event !== null && cells.length === FIELD_HEADER.length) {
    state.events.get(state.event)?.set(name, { type: cells[1], presence: cells[2], values: parseValues(cells[3]) });
  } else if (state.table === 'notSent' && state.event !== null && cells.length === NOT_SENT_CELLS) {
    addNotSent(state, name, cells[1]);
  } else if (state.table === 'phase' && state.section === 'phase') {
    state.phases.add(name);
  }
}

function readTableLine(state: ParseState, line: string): void {
  const cells = splitRow(line);
  if (cells === null || isSeparator(cells)) return;
  if (state.section === 'event' && sameCells(cells, FIELD_HEADER)) {
    if (state.fieldsSeen) state.table = null;
    else {
      state.fieldsSeen = true;
      state.table = 'fields';
    }
    return;
  }
  if (state.section === 'event' && sameCells(cells, NOT_SENT_HEADER)) {
    state.table = 'notSent';
    return;
  }
  if (state.section === 'phase' && cells[0] === 'Phase') {
    state.table = 'phase';
    return;
  }
  const name = backtickedName(cells[0]);
  if (name === null) state.table = null;
  else readRow(state, cells, name);
}

function isFence(line: string): boolean {
  return line.trim().startsWith('```');
}

export function parseEvents(markdown: string): EventsView {
  const state: ParseState = {
    events: new Map(),
    notSent: new Map(),
    phases: new Set(),
    event: null,
    section: null,
    table: null,
    fieldsSeen: false,
  };
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (isFence(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = /^## (.+)$/.exec(line);
    if (heading === null) readTableLine(state, line);
    else startSection(state, heading[1]);
  }
  return { events: state.events, notSent: state.notSent, phases: [...state.phases].sort() };
}

function readValues(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return sortUnique(value.map(asString));
}

function readAttributes(value: unknown): Map<string, FieldSpec> {
  const fields = new Map<string, FieldSpec>();
  if (!isRecord(value)) return fields;
  for (const [name, spec] of Object.entries(value)) {
    if (!isRecord(spec)) continue;
    fields.set(name, {
      type: asString(spec.type),
      presence: asString(spec.presence),
      values: readValues(spec.values),
    });
  }
  return fields;
}

function readNotSent(value: unknown): Map<string, string[]> {
  const fields = new Map<string, string[]>();
  if (!Array.isArray(value)) return fields;
  for (const entry of value) {
    if (!isRecord(entry) || !isRecord(entry.values)) continue;
    for (const [name, values] of Object.entries(entry.values)) {
      fields.set(name, sortUnique([...(fields.get(name) ?? []), ...(readValues(values) ?? [])]));
    }
  }
  return fields;
}

export function contractView(contract: unknown): EventsView {
  if (!isRecord(contract) || !isRecord(contract.events) || !isRecord(contract.phaseReport)) {
    throw new Error('contract must hold events and phaseReport objects');
  }
  const events = new Map<string, Map<string, FieldSpec>>();
  const notSent = new Map<string, Map<string, string[]>>();
  for (const [name, event] of Object.entries(contract.events)) {
    if (!isRecord(event)) continue;
    events.set(name, readAttributes(event.attributes));
    const fields = readNotSent(event.notSent);
    if (fields.size > 0) notSent.set(name, fields);
  }
  const names = contract.phaseReport.names;
  const phases = Array.isArray(names) ? sortUnique(names.map(asString)) : [];
  return { events, notSent, phases };
}

function compareKeys(kind: string, expected: Iterable<string>, actual: Iterable<string>): string[] {
  const expectedKeys = new Set(expected);
  const actualKeys = new Set(actual);
  const diffs: string[] = [];
  for (const key of expectedKeys) if (!actualKeys.has(key)) diffs.push(`missing ${kind} ${key}`);
  for (const key of actualKeys) if (!expectedKeys.has(key)) diffs.push(`extra ${kind} ${key}`);
  return diffs;
}

function unionKeys<A, B>(left: Map<string, A>, right: Map<string, B>): string[] {
  return [...new Set([...left.keys(), ...right.keys()])].sort();
}

function sameValues(left: string[] | null, right: string[] | null): boolean {
  if (left === null || right === null) return left === right;
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function formatValues(values: string[] | null): string {
  return values === null ? 'free' : values.join(',');
}

function compareSpec(event: string, field: string, expected: FieldSpec, actual: FieldSpec): string[] {
  const where = `${event} ${field}`;
  const diffs: string[] = [];
  if (expected.type !== actual.type) diffs.push(`${where} type: expected ${expected.type}, found ${actual.type}`);
  if (expected.presence !== actual.presence) {
    diffs.push(`${where} presence: expected ${expected.presence}, found ${actual.presence}`);
  }
  if (!sameValues(expected.values, actual.values)) {
    diffs.push(`${where} values: expected ${formatValues(expected.values)}, found ${formatValues(actual.values)}`);
  }
  return diffs;
}

function compareFields(name: string, expected: Map<string, FieldSpec>, actual: Map<string, FieldSpec>): string[] {
  const diffs: string[] = [];
  for (const field of unionKeys(expected, actual)) {
    const left = expected.get(field);
    const right = actual.get(field);
    if (left === undefined) diffs.push(`extra field ${name} ${field}`);
    else if (right === undefined) diffs.push(`missing field ${name} ${field}`);
    else diffs.push(...compareSpec(name, field, left, right));
  }
  return diffs;
}

function compareNotSent(
  name: string,
  expected: Map<string, string[]> | undefined,
  actual: Map<string, string[]> | undefined,
): string[] {
  const left = expected ?? new Map<string, string[]>();
  const right = actual ?? new Map<string, string[]>();
  const diffs: string[] = [];
  for (const field of unionKeys(left, right)) {
    const expectedValues = left.get(field) ?? null;
    const actualValues = right.get(field) ?? null;
    if (!sameValues(expectedValues, actualValues)) {
      diffs.push(
        `${name} ${field} never sent: expected ${formatNever(expectedValues)}, found ${formatNever(actualValues)}`,
      );
    }
  }
  return diffs;
}

function formatNever(values: string[] | null): string {
  return values === null ? 'none' : values.join(',');
}

function sharedKeys<A, B>(left: Map<string, A>, right: Map<string, B>): string[] {
  return [...left.keys()].filter((key) => right.has(key)).sort();
}

export function compareEvents(expected: EventsView, actual: EventsView): string[] {
  const diffs = [
    ...compareKeys('event', expected.events.keys(), actual.events.keys()),
    ...compareKeys('phase', expected.phases, actual.phases),
  ];
  for (const name of sharedKeys(expected.events, actual.events)) {
    const left = expected.events.get(name) ?? new Map<string, FieldSpec>();
    const right = actual.events.get(name) ?? new Map<string, FieldSpec>();
    diffs.push(...compareFields(name, left, right));
    diffs.push(...compareNotSent(name, expected.notSent.get(name), actual.notSent.get(name)));
  }
  return diffs.sort();
}
