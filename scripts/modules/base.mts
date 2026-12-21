// The shrink-only rule: known crossings and misplaced entries may only go away, measured against a base commit.
import { spawnSync } from 'node:child_process';
import type { GitRun } from './base.types.mts';
import { CROSSINGS_FILE, readCrossings } from './crossings.mts';
import type { Finding } from './finding.types.mts';
import type { MisplacedEntry, ModuleSet } from './manifest.types.mts';
import { MODULES_DIR } from './manifest.mts';

export function gitRun(root: string): GitRun {
  return (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
}

function sha(run: GitRun, args: string[]): string | null {
  const r = run(args);
  const out = r.stdout.trim();
  return r.code === 0 && out !== '' ? out : null;
}

export function resolveBase(run: GitRun, env: NodeJS.ProcessEnv): string {
  const wanted = env.VERIFY_BASE;
  if (wanted) {
    const base = sha(run, ['rev-parse', '--verify', `${wanted}^{commit}`]);
    if (base === null) throw new Error(`VERIFY_BASE ${wanted} is not a commit`);
    return base;
  }
  return sha(run, ['merge-base', 'HEAD', 'origin/main']) ?? sha(run, ['rev-parse', '--verify', 'HEAD^{commit}']) ?? '';
}

class Unreadable extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`cannot read ${path} at the base`);
    this.path = path;
  }
}

function presentAt(run: GitRun, base: string, path: string): boolean {
  const r = run(['ls-tree', '--name-only', base, '--', path]);
  if (r.code !== 0) throw new Unreadable(path);
  return r.stdout.trim() !== '';
}

function jsonAt(run: GitRun, base: string, path: string): any {
  const r = run(['show', `${base}:${path}`]);
  if (r.code !== 0) throw new Unreadable(path);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new Unreadable(path);
  }
}

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function crossingKey(c: any): string {
  return `${c.rule} ${c.file} -> ${c.target}`;
}

function misplacedKey(m: MisplacedEntry): string {
  return `${m.path} -> ${m.target}${m.marker === undefined ? '' : ` @ ${m.marker}`}`;
}

function addedCrossings(set: ModuleSet, run: GitRun, base: string): Finding[] {
  const atBase = new Set(asArray(jsonAt(run, base, CROSSINGS_FILE)?.crossings).map(crossingKey));
  const work = readCrossings(set.root, { allowMissing: true });
  if (!('crossings' in work)) return [];
  return work.crossings
    .map(crossingKey)
    .filter((k) => !atBase.has(k))
    .map((target) => ({ rule: 'shrink', file: CROSSINGS_FILE, target }));
}

function addedMisplaced(set: ModuleSet, run: GitRun, base: string, name: string): Finding[] {
  const path = `${MODULES_DIR}/${name}/module.json`;
  const old = presentAt(run, base, path) ? asArray(jsonAt(run, base, path)?.misplaced) : [];
  const atBase = new Set(old.map(misplacedKey));
  return set.modules
    .get(name)!
    .misplaced.map(misplacedKey)
    .filter((k) => !atBase.has(k))
    .map((target) => ({ rule: 'shrink', file: path, target }));
}

function added(set: ModuleSet, run: GitRun, base: string): Finding[] {
  if (!presentAt(run, base, CROSSINGS_FILE)) return [];
  const findings = addedCrossings(set, run, base);
  for (const name of [...set.modules.keys()].sort()) findings.push(...addedMisplaced(set, run, base, name));
  return findings;
}

export function checkShrink(set: ModuleSet, run: GitRun, base: string): Finding[] {
  if (base === '') return [];
  try {
    return added(set, run, base);
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    return [{ rule: 'shrink', file: error.path, target: 'base-unreadable' }];
  }
}
