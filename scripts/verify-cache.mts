// The verify command's pass record: which check units passed on which content, so a later run
// skips a unit when nothing it depends on changed since it passed. A unit is one test file, one
// linted file, or one whole check (an argv list). Its record names the snapshot it passed on: a
// map of every tracked or untracked, not ignored file to the SHA-1 of its bytes. A later run diffs
// that snapshot against the current one and asks the planner whether the changed paths select
// the unit, so a skip follows exactly the rules that pick tests for a changed path. The boundary
// check also compares against a base commit the snapshot does not cover, so its unit key names that
// base: a record made against another base never counts.
//
// The record lives in the worktree's own git dir, so worktrees never share it: a pass recorded in
// one worktree never decides what another runs, and `git worktree remove` deletes the record with
// the worktree. Snapshots stay content-addressed, so a record names exactly the tree it passed on.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { BIOME, MODULES_CHECK, UNIT_RUNNER } from './affected.mts';
import type { Planner } from './affected.mts';

// Bump to drop every recorded pass, for example after a change to how the checks are run.
export const CACHE_VERSION = 1;
// A pseudo path that changes with the Node version; the planner does not know it, so a new Node
// version reruns everything.
export const NODE_KEY = '<node>';

export interface Snapshot {
  id: string;
  files: Record<string, string>;
}

export interface Unit {
  key: string;
  /** True when a plan for the changed paths would run this unit. */
  selectedBy(plan: string[][]): boolean;
}

interface PassFile {
  version: number;
  passes: Record<string, string>;
}

function git(root: string, args: string[]): string | null {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: Infinity });
  return result.status === 0 ? result.stdout : null;
}

function hashPath(root: string, rel: string): string | null {
  const abs = join(root, rel);
  try {
    const stat = lstatSync(abs);
    if (stat.isSymbolicLink()) return `link:${readlinkSync(abs)}`;
    if (!stat.isFile()) return null;
    return createHash('sha1').update(readFileSync(abs)).digest('hex');
  } catch {
    return null;
  }
}

/** The content of every tracked or untracked, not ignored file; null outside a git work tree. */
export function takeSnapshot(root: string): Snapshot | null {
  const listing = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (listing === null) return null;
  const files: Record<string, string> = { [NODE_KEY]: process.version };
  for (const rel of [...new Set(listing.split('\0').filter(Boolean))].sort()) {
    const hash = hashPath(root, rel);
    if (hash !== null) files[rel] = hash;
  }
  const id = createHash('sha1').update(JSON.stringify(files)).digest('hex');
  return { id, files };
}

/** Paths whose content differs between two snapshots, including paths only one of them has. */
export function changedPaths(before: Record<string, string>, after: Record<string, string>): string[] {
  const out = new Set<string>();
  for (const [path, hash] of Object.entries(after)) if (before[path] !== hash) out.add(path);
  for (const path of Object.keys(before)) if (!(path in after)) out.add(path);
  return [...out].sort();
}

/** The record folder under the worktree's git dir, or null outside a git work tree. */
export function cacheDir(root: string): string | null {
  const override = process.env.VERIFY_CACHE_DIR;
  if (override) return override;
  const dir = git(root, ['rev-parse', '--path-format=absolute', '--git-dir']);
  return dir === null ? null : join(dir.trim(), 'verify-cache');
}

function writeAtomic(path: string, text: string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

const isPassFile = (value: unknown): value is PassFile =>
  typeof value === 'object' &&
  value !== null &&
  (value as PassFile).version === CACHE_VERSION &&
  typeof (value as PassFile).passes === 'object';

/** The recorded passes and their snapshots, read from and written to one folder. */
export class PassStore {
  readonly dir: string;
  private readonly snapshots = new Map<string, Record<string, string> | null>();

  constructor(dir: string) {
    this.dir = dir;
  }

  passes(): Record<string, string> {
    const file = readJson(join(this.dir, 'passes.json'));
    return isPassFile(file) ? file.passes : {};
  }

  snapshot(id: string): Record<string, string> | null {
    if (!this.snapshots.has(id)) {
      const files = readJson(join(this.dir, 'snapshots', `${id}.json`));
      this.snapshots.set(id, typeof files === 'object' && files !== null ? (files as Record<string, string>) : null);
    }
    return this.snapshots.get(id) ?? null;
  }

  /** Records that these units passed on this snapshot; merges with passes another run wrote. */
  record(keys: readonly string[], snapshot: Snapshot): void {
    if (keys.length === 0) return;
    mkdirSync(join(this.dir, 'snapshots'), { recursive: true });
    const snapshotPath = join(this.dir, 'snapshots', `${snapshot.id}.json`);
    if (!existsSync(snapshotPath)) writeAtomic(snapshotPath, JSON.stringify(snapshot.files));
    const passes = this.passes();
    for (const key of keys) passes[key] = snapshot.id;
    writeAtomic(join(this.dir, 'passes.json'), JSON.stringify({ version: CACHE_VERSION, passes }));
    this.prune(new Set(Object.values(passes)));
  }

  private prune(live: Set<string>): void {
    for (const name of readdirSync(join(this.dir, 'snapshots'))) {
      if (name.endsWith('.json') && !live.has(name.slice(0, -'.json'.length))) {
        rmSync(join(this.dir, 'snapshots', name), { force: true });
      }
    }
  }
}

/**
 * Decides per unit whether it must run: a unit with no record, or whose snapshot is gone, runs when
 * the fallback says so; a recorded unit runs when the paths changed since its pass select it.
 */
export class PassFilter {
  private readonly passes: Record<string, string>;
  private readonly plans = new Map<string, string[][] | null | undefined>();
  private readonly store: PassStore;
  private readonly now: Snapshot;
  private readonly planner: Planner;

  constructor(store: PassStore, now: Snapshot, planner: Planner) {
    this.store = store;
    this.now = now;
    this.planner = planner;
    this.passes = store.passes();
  }

  /** True when the unit must run; `fallback` answers for a unit with no usable record. */
  mustRun(unit: Unit, fallback: () => boolean): boolean {
    const id = this.passes[unit.key];
    if (id === undefined) return fallback();
    if (id === this.now.id) return false;
    const plan = this.planSince(id);
    if (plan === undefined) return fallback();
    return plan === null || unit.selectedBy(plan);
  }

  // The plan for the paths changed since a snapshot: undefined when the snapshot is gone, null
  // when the planner asks for the full check list.
  private planSince(id: string): string[][] | null | undefined {
    if (!this.plans.has(id)) {
      const before = this.store.snapshot(id);
      this.plans.set(id, before === null ? undefined : this.planFor(changedPaths(before, this.now.files)));
    }
    return this.plans.get(id) as string[][] | null | undefined;
  }

  private planFor(changed: string[]): string[][] | null {
    return changed.length === 0 ? [] : this.planner.plan(changed, 'full');
  }
}

const isRunnerArgv = (argv: readonly string[]): boolean => argv.join(' ').startsWith(UNIT_RUNNER.join(' '));
/** True for a node:test run or a unit runner run. */
export const isTestArgv = (argv: readonly string[]): boolean =>
  isRunnerArgv(argv) || (argv[0] === 'node' && argv.includes('--test'));
const isLintArgv = (argv: readonly string[]): boolean => argv[0] === BIOME && argv[1] === 'check';
const argvKey = (argv: readonly string[]): string => argv.join(' ');

/** The files an argv list runs or lints: the arguments after its last flag. */
export function fileArgs(argv: readonly string[]): string[] {
  const start = isRunnerArgv(argv) ? UNIT_RUNNER.length : isTestArgv(argv) ? argv.indexOf('--test') + 1 : 2;
  return argv.slice(start).filter((arg) => !arg.startsWith('-'));
}

const testUnit = (file: string): Unit => ({
  key: `test:${file}`,
  selectedBy: (plan) => plan.some((argv) => isTestArgv(argv) && fileArgs(argv).includes(file)),
});

const lintUnit = (file: string): Unit => ({
  key: `lint:${file}`,
  selectedBy: (plan) => plan.some((argv) => isLintArgv(argv) && fileArgs(argv).includes(file)),
});

// A lint of whole folders (the full list's lint step) runs again after any change a lint would see.
const folderLintUnit = (argv: readonly string[]): Unit => ({
  key: `check:${argvKey(argv)}`,
  selectedBy: (plan) => plan.some(isLintArgv),
});

const checkUnit = (argv: readonly string[]): Unit => ({
  key: `check:${argvKey(argv)}`,
  selectedBy: (plan) => plan.some((other) => argvKey(other) === argvKey(argv)),
});

// The boundary check against one base; selection still compares the plan's argv without the base.
const baseUnit = (argv: readonly string[], base: string): Unit => ({
  key: `check:${argvKey(argv)}@${base}`,
  selectedBy: checkUnit(argv).selectedBy,
});

/** True when the argv list runs or lints named files, which become one unit each. */
export const isPerFile = (argv: readonly string[]): boolean =>
  isTestArgv(argv) ||
  (isLintArgv(argv) && fileArgs(argv).length > 0 && fileArgs(argv).every((arg) => /\.\w+$/.test(arg)));

/**
 * The units of one check: one per named file for tests and lint, else the check itself. `base` is the
 * commit the boundary check compares against; it is part of that check's key only.
 */
export function unitsOf(argv: readonly string[], base = ''): Unit[] {
  if (isTestArgv(argv)) return fileArgs(argv).map(testUnit);
  if (isLintArgv(argv)) return isPerFile(argv) ? fileArgs(argv).map(lintUnit) : [folderLintUnit(argv)];
  if (argvKey(argv) === argvKey(MODULES_CHECK)) return [baseUnit(argv, base)];
  return [checkUnit(argv)];
}

/** The argv list narrowed to the files that must run, or null when none must; `base` as in unitsOf. */
export function narrow(argv: readonly string[], keep: (unit: Unit) => boolean, base = ''): string[] | null {
  if (!isPerFile(argv)) return unitsOf(argv, base).some(keep) ? [...argv] : null;
  const files = fileArgs(argv);
  const units = unitsOf(argv, base);
  const kept = new Set(files.filter((_file, i) => keep(units[i] as Unit)));
  if (kept.size === 0) return null;
  return argv.filter((arg, i) => i < argv.length - files.length || kept.has(arg));
}
