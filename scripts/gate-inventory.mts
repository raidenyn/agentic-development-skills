// Holds tests/gate-inventory.md against the gates this repository installs: every gate has a row, and
// a row that names a test names one that exists. No command of its own; the test beside it runs it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import type { Control, GateRow, Inventory } from './gate-inventory.types.mts';

export const INVENTORY = 'tests/gate-inventory.md';

const COLUMNS = ['Gate', 'Compares', 'Effect', 'When', 'Goes red in', 'Passes without seeing'];
const NOT_GATE_COLUMNS = ['Id', 'Why'];
const EFFECTS = ['blocks', 'once', 'advisory'];
const MOMENTS = ['step', 'end state'];
const PAIR = /`([^`]+)`: `([^`]+)`/g;

/** The lines under `## <heading>`, up to the next second-level heading; null without that heading. */
function section(text: string, heading: string): string[] | null {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return end === -1 ? rest : rest.slice(0, end);
}

const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

/** The data rows of the section's table; a problem when its columns are not the expected ones. */
function table(lines: string[], heading: string, columns: string[], problems: string[]): string[][] {
  const rows = lines.filter((line) => line.trim().startsWith('|')).map(cellsOf);
  if ((rows[0] ?? []).join('|') !== columns.join('|')) {
    problems.push(`${heading}: the columns must be ${columns.join(', ')}`);
    return [];
  }
  return rows.slice(2);
}

const idsIn = (cell: string): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]!);

const gateRow = ([
  gate = '',
  compares = '',
  effect = '',
  when = '',
  goesRedIn = '',
  passes = '',
]: string[]): GateRow => ({
  ids: idsIn(gate),
  compares,
  effect,
  when,
  goesRedIn,
  passes,
});

export function parseInventory(text: string): Inventory {
  const inventory: Inventory = { gates: [], notGates: [], problems: [] };
  const rows = (heading: string, columns: string[]): string[][] => {
    const lines = section(text, heading);
    if (lines !== null) return table(lines, heading, columns, inventory.problems);
    inventory.problems.push(`missing section: ${heading}`);
    return [];
  };
  inventory.gates = rows('Gates', COLUMNS).map(gateRow);
  inventory.notGates = rows('Not gates', NOT_GATE_COLUMNS).flatMap(([id = '', why = '']) =>
    idsIn(id).map((name) => ({ id: name, why })),
  );
  if (section(text, 'Faults no gate catches') === null) {
    inventory.problems.push('missing section: Faults no gate catches');
  }
  return inventory;
}

const listed = (dir: string, suffix: RegExp): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((name) => suffix.test(name)) : [];

const readJson = (path: string): any => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {});

/** tool, rule and stop ids from the harness settings and the repository's own rules. */
function settingsIds(root: string): string[] {
  const settings = readJson(join(root, '.agents', 'harness.json'));
  const engine = settings['rule-engine'] ?? {};
  const own = listed(join(root, '.agents', 'hooked-rules'), /\.md$/).map((name) => name.slice(0, -3));
  return [
    ...Object.keys(settings).map((key) => `tool:${key}`),
    ...[...(engine.rules ?? []), ...own].map((name: string) => `rule:${name}`),
    ...(engine.stops ?? []).map((name: string) => `stop:${name}`),
  ];
}

/** An installed tool whose plug-in has a `guard:` key brings a guard. */
function guardIds(root: string): string[] {
  const harness = join(root, '.agents', 'harness');
  return listed(harness, /./)
    .filter((tool) => {
      const plugin = join(harness, tool, 'plugin.mjs');
      return existsSync(plugin) && /^\s+guard:/m.test(readFileSync(plugin, 'utf8'));
    })
    .map((tool) => `guard:${tool}`);
}

/** One id for each step with `run`; a step without a name has no id and is a problem. */
function workflowIds(root: string, problems: string[]): string[] {
  const dir = join(root, '.github', 'workflows');
  return listed(dir, /\.yml$/).flatMap((file) => {
    const workflow = parse(readFileSync(join(dir, file), 'utf8'));
    return Object.entries<any>(workflow?.jobs ?? {}).flatMap(([job, { steps = [] }]) =>
      steps
        .filter((step: any) => step.run !== undefined)
        .flatMap((step: any) => {
          if (step.name !== undefined) return [`ci:${file}/${job}/${step.name}`];
          problems.push(`ci:${file}/${job}: a step with run has no name`);
          return [];
        }),
    );
  });
}

function releaseIds(root: string): string[] {
  const plugins: any[] = readJson(join(root, '.releaserc.json')).plugins ?? [];
  const exec = plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === '@semantic-release/exec');
  return ['verifyReleaseCmd', 'prepareCmd'].filter((key) => exec?.[1]?.[key]).map((key) => `release:${key}`);
}

export function installedGates(root: string): { ids: string[]; problems: string[] } {
  const problems: string[] = [];
  const hooks = listed(join(root, '.githooks'), /./).map((name) => `hook:${name}`);
  const ids = [...settingsIds(root), ...guardIds(root), ...workflowIds(root, problems), ...releaseIds(root), ...hooks];
  return { ids: [...new Set(ids)].sort(), problems };
}

/** Every id the inventory holds, in both tables and as often as it holds it. */
const inventoryIds = ({ gates, notGates }: Inventory): string[] => [
  ...gates.flatMap((gate) => gate.ids),
  ...notGates.map((row) => row.id),
];

function idProblems(inventory: Inventory, installed: readonly string[]): string[] {
  const held = inventoryIds(inventory);
  const twice = new Set(held.filter((id, index) => held.indexOf(id) !== index));
  return [
    ...installed.filter((id) => !held.includes(id)).map((id) => `${id}: not listed; add a row to ${INVENTORY}`),
    ...[...twice].map((id) => `${id}: listed twice`),
    ...[...new Set(held)].filter((id) => !installed.includes(id)).map((id) => `${id}: not installed`),
  ];
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `test('<name>'` in one of the three quotes; `test.skip`, `test.todo` and `it` do not count. */
const holdsTest = (text: string, name: string): boolean =>
  new RegExp(`(?<![\\w.])test\\(\\s*(['"\`])${escaped(name)}\\1`).test(text);

/** The controls a cell names, or null when it holds neither pairs only nor `unverified: <reason>`. */
function controls(cell: string): Control[] | null {
  if (/^unverified:\s*\S/.test(cell)) return [];
  const pairs = [...cell.matchAll(PAIR)].map((match) => ({ path: match[1]!, name: match[2]! }));
  const rest = cell.replace(PAIR, '').replace(/[\s;]/g, '');
  return pairs.length > 0 && rest === '' ? pairs : null;
}

function controlProblem({ path, name }: Control, readTest: (path: string) => string | null): string | null {
  const text = path.endsWith('.test.mts') ? readTest(path) : null;
  if (text === null) return `no test file ${path}`;
  return holdsTest(text, name) ? null : `${path} has no test '${name}'`;
}

function redProblems(cell: string, readTest: (path: string) => string | null): string[] {
  const found = controls(cell);
  if (found === null) return ['Goes red in must name a test file and a test, or say unverified: <reason>'];
  return found.map((control) => controlProblem(control, readTest)).filter((problem) => problem !== null);
}

const words = (cell: string): string[] => cell.split(',').map((word) => word.trim());

const wordProblem = (cell: string, allowed: string[], message: string): string[] =>
  words(cell).every((word) => allowed.includes(word)) ? [] : [message];

/** The problems of one filled row, without the id in front. */
function rowProblems(row: GateRow, readTest: (path: string) => string | null): string[] {
  const cells = [row.compares, row.effect, row.when, row.goesRedIn, row.passes];
  const empty = cells.flatMap((cell, index) => (cell === '' ? [`empty cell: ${COLUMNS[index + 1]}`] : []));
  if (empty.length > 0) return empty;
  return [
    ...wordProblem(row.effect, EFFECTS, 'Effect must hold blocks, once or advisory'),
    ...wordProblem(row.when, MOMENTS, 'When must hold step or end state'),
    ...redProblems(row.goesRedIn, readTest),
  ];
}

export function inventoryProblems(
  inventory: Inventory,
  ids: readonly string[],
  readTest: (path: string) => string | null,
): string[] {
  const rows = inventory.gates.flatMap((row) => {
    if (row.ids.length === 0) return ['Gates: a row has no gate id'];
    return rowProblems(row, readTest).map((problem) => `${row.ids[0]}: ${problem}`);
  });
  return [...inventory.problems, ...idProblems(inventory, ids), ...rows];
}
