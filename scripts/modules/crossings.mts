// Misplaced entries and the known-crossings list: both name what a later change removes, and both must stay true.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Crossing, CrossingList } from './crossings.types.mts';
import type { Finding } from './finding.types.mts';
import type { ModuleSet } from './manifest.types.mts';

export const CROSSINGS_FILE = 'modules/crossings.json';
const LISTABLE = ['import', 'api', 'skill-name', 'link'];
const KEYS = ['rule', 'file', 'target', 'module', 'removedBy'];

export function checkMisplaced(set: ModuleSet): Finding[] {
  const findings: Finding[] = [];
  for (const name of [...set.modules.keys()].sort()) {
    for (const entry of set.modules.get(name)!.misplaced) {
      const path = join(set.root, entry.path);
      const holds =
        existsSync(path) && (entry.marker === undefined || readFileSync(path, 'utf8').includes(entry.marker));
      if (!holds) {
        findings.push({
          rule: 'misplaced',
          file: entry.path,
          target: entry.marker ?? entry.path,
          module: entry.target,
        });
      }
    }
  }
  return findings;
}

function isCrossing(value: unknown): value is Crossing {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  const keys = Object.keys(entry);
  const shaped = keys.length === KEYS.length && KEYS.every((k) => typeof entry[k] === 'string');
  return shaped && LISTABLE.includes(entry.rule as string);
}

function parseList(text: string): CrossingList | null {
  try {
    const value = JSON.parse(text) as unknown;
    const list = value as Record<string, unknown>;
    const ok =
      typeof value === 'object' &&
      value !== null &&
      Object.keys(list).length === 1 &&
      Array.isArray(list.crossings) &&
      list.crossings.every(isCrossing);
    return ok ? (value as CrossingList) : null;
  } catch {
    return null;
  }
}

export function readCrossings(root: string, opts: { allowMissing: boolean }): CrossingList | Finding {
  const path = join(root, CROSSINGS_FILE);
  if (!existsSync(path)) {
    return opts.allowMissing ? { crossings: [] } : { rule: 'crossings', file: CROSSINGS_FILE, target: 'missing' };
  }
  return parseList(readFileSync(path, 'utf8')) ?? { rule: 'crossings', file: CROSSINGS_FILE, target: 'json' };
}

function key(x: { rule: string; file: string; target: string }): string {
  return JSON.stringify([x.rule, x.file, x.target]);
}

function entryFinding(c: Crossing, what: 'stale' | 'removedBy'): Finding {
  return { rule: 'crossings', file: c.file, target: `${what}: ${c.rule} ${c.target}`, module: c.module };
}

export function applyCrossings(findings: Finding[], list: CrossingList): Finding[] {
  const listed = new Set(list.crossings.map(key));
  const found = new Set(findings.filter((f) => LISTABLE.includes(f.rule)).map(key));
  const kept = findings.filter((f) => !(LISTABLE.includes(f.rule) && listed.has(key(f))));
  for (const c of list.crossings) {
    if (!found.has(key(c))) kept.push(entryFinding(c, 'stale'));
    if (c.removedBy === '') kept.push(entryFinding(c, 'removedBy'));
  }
  return kept;
}

function order(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compare(a: Crossing, b: Crossing): number {
  return order(a.file, b.file) || order(a.rule, b.rule) || order(a.target, b.target);
}

export function writeCrossings(root: string, findings: Finding[], old: CrossingList): void {
  const owners = new Map(old.crossings.map((c) => [key(c), c.removedBy]));
  const seen = new Set<string>();
  const crossings: Crossing[] = [];
  for (const f of findings) {
    if (!LISTABLE.includes(f.rule) || seen.has(key(f))) continue;
    seen.add(key(f));
    const removedBy = owners.get(key(f)) ?? '';
    crossings.push({
      rule: f.rule as Crossing['rule'],
      file: f.file,
      target: f.target,
      module: f.module ?? '',
      removedBy,
    });
  }
  const path = join(root, CROSSINGS_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ crossings: crossings.sort(compare) }, null, 2)}\n`);
}
