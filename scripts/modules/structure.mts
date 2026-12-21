// Structural rules of the boundary check: files and manifests under modules/, one owner per spec,
// and no cycle in the declared uses. Layers are not compared.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding } from './finding.types.mts';
import { MODULES_DIR } from './manifest.mts';
import type { ModuleSet } from './manifest.types.mts';

const TOP_FILES = ['repo.json', 'crossings.json'];
const SPECS_DIR = 'openspec/specs';
const CHANGES_DIR = 'openspec/changes';

const listDir = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);
const isDir = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();

/** Stray files under modules/, folders without a manifest, and offered api files that do not exist. */
export function checkFiles(set: ModuleSet): Finding[] {
  const findings: Finding[] = [];
  const dir = join(set.root, MODULES_DIR);
  for (const name of listDir(dir)) {
    const rel = `${MODULES_DIR}/${name}`;
    if (!isDir(join(dir, name))) {
      if (!TOP_FILES.includes(name)) findings.push({ rule: 'files', file: rel, target: rel });
    } else if (!existsSync(join(dir, name, 'module.json'))) {
      findings.push({ rule: 'files', file: rel, target: 'module.json' });
    }
  }
  for (const [name, m] of set.modules) {
    for (const api of m.offers.api) {
      if (!existsSync(join(dir, name, 'api', api))) {
        findings.push({ rule: 'files', file: `${MODULES_DIR}/${name}/module.json`, target: `api/${api}` });
      }
    }
  }
  return findings;
}

/** Capability names that an active change adds with an `## ADDED Requirements` section. */
export function pendingCapabilities(root: string): Set<string> {
  const pending = new Set<string>();
  for (const change of listDir(join(root, CHANGES_DIR))) {
    if (change === 'archive') continue;
    const specs = join(root, CHANGES_DIR, change, 'specs');
    for (const cap of listDir(specs)) {
      const file = join(specs, cap, 'spec.md');
      if (existsSync(file) && /^## ADDED Requirements\s*$/m.test(readFileSync(file, 'utf8'))) pending.add(cap);
    }
  }
  return pending;
}

/** Owners of each claimed spec name: module names, or `repo` for modules/repo.json. */
function owners(set: ModuleSet): Map<string, string[]> {
  const claims = new Map<string, string[]>();
  const claim = (spec: string, owner: string) => claims.set(spec, [...(claims.get(spec) ?? []), owner]);
  for (const [name, m] of set.modules) for (const spec of m.specs) claim(spec, name);
  for (const spec of set.repo.specs) claim(spec, 'repo');
  return claims;
}

/** Every live spec has exactly one owner; every claimed spec exists or is pending in an active change. */
export function checkSpecOwners(set: ModuleSet): Finding[] {
  const findings: Finding[] = [];
  const claims = owners(set);
  const live = listDir(join(set.root, SPECS_DIR)).filter((n) => isDir(join(set.root, SPECS_DIR, n)));
  for (const spec of live) {
    const who = claims.get(spec) ?? [];
    if (who.length !== 1) {
      const target = who.length === 0 ? spec : [...who].sort().join(', ');
      findings.push({ rule: 'spec-owner', file: `${SPECS_DIR}/${spec}`, target });
    }
  }
  const pending = pendingCapabilities(set.root);
  for (const [spec, who] of claims) {
    if (live.includes(spec) || pending.has(spec)) continue;
    const file = who[0] === 'repo' ? 'modules/repo.json' : `${MODULES_DIR}/${who[0]}/module.json`;
    findings.push({ rule: 'spec-owner', file, target: spec });
  }
  return findings;
}

/** Finds a cycle through `start`, returned as the path from start back to start. */
function cycleFrom(start: string, uses: Map<string, string[]>): string[] | null {
  const stack: { node: string; path: string[] }[] = [{ node: start, path: [start] }];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const { node, path } = stack.pop()!;
    for (const next of uses.get(node) ?? []) {
      if (next === start) return [...path, start];
      if (!seen.has(next)) {
        seen.add(next);
        stack.push({ node: next, path: [...path, next] });
      }
    }
  }
  return null;
}

/** Reports each cycle in `uses` once, starting at its alphabetically first module. */
export function checkCycles(set: ModuleSet): Finding[] {
  const uses = new Map([...set.modules].map(([name, m]) => [name, m.uses]));
  const reported = new Set<string>();
  const findings: Finding[] = [];
  for (const name of [...uses.keys()].sort()) {
    const cycle = cycleFrom(name, uses);
    if (cycle === null) continue;
    const key = [...new Set(cycle)].sort().join(',');
    if (reported.has(key) || cycle.slice(0, -1).some((n) => n < name)) continue;
    reported.add(key);
    findings.push({ rule: 'cycle', file: `${MODULES_DIR}/${name}/module.json`, target: cycle.join(' -> ') });
  }
  return findings;
}
