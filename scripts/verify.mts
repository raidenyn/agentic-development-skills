// This repository's verify command. The verify gate (.agents/harness/verify-gate) runs it with
// VERIFY_TRIGGER=edit|task|turn-end and, for edits, VERIFY_FILE; task and turn-end also receive
// VERIFY_CHANGED_FILES. A list the gate wrote with no paths means nothing changed, so it runs only
// recorded units whose own diff selects them; only a missing list (unset, empty, or a path that names
// no file) runs everything.
// Run by hand with `node .agents/harness/verify-gate/cli.mjs run`.
// It runs no integration test: CI runs them all, and `pnpm run test:integration` runs them here.
// It resolves the boundary check's base commit once per run, hands it to that check as VERIFY_BASE
// and keys the check's pass record with it, so the checked and the recorded base are the same commit.
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Planner } from './affected.mts';
import {
  BIOME,
  BUILD,
  CONTRACT_CHECK,
  createPlanner,
  INSTALL_CHECKS,
  isIntegrationPath,
  LINT,
  MODULES_CHECK,
  POINTERS,
  selectsModulesCheck,
  TYPECHECK,
  testChecks,
  UNIT_RUNNER,
  VALIDATE,
} from './affected.mts';
import type { Snapshot, Unit } from './verify-cache.mts';
import {
  cacheDir,
  fileArgs,
  isTestArgv,
  narrow,
  PassFilter,
  PassStore,
  takeSnapshot,
  unitsOf,
} from './verify-cache.mts';
import { gitRun, resolveBase } from './modules/base.mts';
import { PhaseLog, phaseOf } from './verify-phases.mts';

export { editChecks } from './affected.mts';

// `pnpm run check` without its integration tests.
export const FULL_CHECKS: string[][] = [
  VALIDATE,
  BUILD,
  MODULES_CHECK,
  TYPECHECK,
  ['pnpm', 'run', 'lint'],
  ['pnpm', 'run', 'test:unit'],
  CONTRACT_CHECK,
  ...INSTALL_CHECKS,
  POINTERS,
  LINT,
];

/** A `node --test` run of integration tests; CI runs those, the verify command does not. */
const isIntegrationRun = (argv: readonly string[]): boolean => argv.includes('--test') && argv.some(isIntegrationPath);

const MODULES_KEY = MODULES_CHECK.join(' ');

// A built file under dist/ is not checked: the build-only plan writes it again from its source.
function jsonProblem(relPath: string): string | null {
  if (!relPath.endsWith('.json') || relPath.startsWith('dist/') || !existsSync(relPath)) return null;
  try {
    JSON.parse(readFileSync(relPath, 'utf8'));
    return null;
  } catch (error) {
    return `${relPath}: ${(error as Error).message}`;
  }
}

// The two Biome rules that report a function too big to pass. Neither has an automatic fix, so the hint
// names the only acceptable change: split the function by responsibility, never silence the rule.
const FUNCTION_LIMIT_RULES = [
  'lint/complexity/noExcessiveCognitiveComplexity',
  'lint/complexity/noExcessiveLinesPerFunction',
];

export const FUNCTION_LIMIT_HINT =
  'verify: split the function by responsibility; do not raise an override in biome.json, add biome-ignore or split the file to pass';

// A hint for a function-limit failure, and nothing for any other failure.
export function functionLimitHint(output: string): string | null {
  return FUNCTION_LIMIT_RULES.some((rule) => output.includes(rule)) ? FUNCTION_LIMIT_HINT : null;
}

// Owns the conditional so the failure path in `run` adds no branch.
function printFunctionLimitHint(output: string): void {
  const hint = functionLimitHint(output);
  if (hint !== null) console.error(hint);
}

// The quiet variant captures both streams; the interactive one shares them with the terminal.
// Checks never inherit VERIFY_PHASES_FILE: one that runs scripts/verify.mts again must not write
// into the outer run's phase file.
// The boundary check gets the run's base, so it compares against the commit its record names.
function spawnCheck(argv: string[], quiet: boolean, base: string): SpawnSyncReturns<string | Buffer> {
  const env: NodeJS.ProcessEnv = { ...process.env, VERIFY_PHASES_FILE: undefined };
  if (argv.join(' ') === MODULES_KEY) env.VERIFY_BASE = base;
  return quiet
    ? spawnSync(argv[0] as string, argv.slice(1), {
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
        maxBuffer: Infinity,
        env,
      })
    : spawnSync(argv[0] as string, argv.slice(1), { stdio: 'inherit', env });
}

// Writes a quiet check's captured output to stderr and returns the captured text, so the fix
// hint can be read from it after the streams are shown.
function replayOutput(result: SpawnSyncReturns<string | Buffer>): string {
  const stdout = typeof result.stdout === 'string' ? result.stdout : '';
  const stderr = typeof result.stderr === 'string' ? result.stderr : '';
  // The last captured chunk: the failure line must start on a new line after an unterminated one.
  let last = '';
  if (stdout) {
    process.stderr.write(stdout);
    last = stdout;
  }
  if (stderr) {
    // Keep the two streams apart as the gate's tailOf does when stdout has no trailing newline.
    if (last && !last.endsWith('\n')) process.stderr.write('\n');
    process.stderr.write(stderr);
    last = stderr;
  }
  if (last && !last.endsWith('\n')) process.stderr.write('\n');
  return stdout + stderr;
}

function failureReason(result: SpawnSyncReturns<string | Buffer>): string {
  return result.error ? result.error.message : result.signal ? `signal ${result.signal}` : `exit ${result.status}`;
}

// With `quiet` the check's output is held back and shown only when it fails, so a passing edit prints nothing.
// Every invocation reports one phase line, timed over the spawn only.
function run(argv: string[], quiet: boolean, log: PhaseLog, base: string): boolean {
  const start = performance.now();
  const result = spawnCheck(argv, quiet, base);
  const ok = result.status === 0;
  log.executed(argv, performance.now() - start, ok);
  if (ok) return true;
  const captured = quiet ? replayOutput(result) : '';
  printFunctionLimitHint(captured);
  console.error(`verify: failed (${failureReason(result)}): ${argv.join(' ')}`);
  return false;
}

/** The changed list the gate wrote, one repo-relative path per line; null when it wrote no list. */
function changedFiles(path: string | undefined): string[] | null {
  if (!path || !existsSync(path)) return null;
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * The checks the gate's list selects: a missing list (`null`) runs everything, and a list with no
 * paths means nothing changed, so it selects nothing.
 */
function gatePlan(planner: Planner, changed: string[] | null): string[][] | null {
  if (changed === null) return null;
  return changed.length === 0 ? [] : planner.plan(changed, 'full');
}

/** The full check list split into units a pass record can skip one by one; `pnpm run check` in parts. */
export function fullUnits(planner: Planner): string[][] {
  const tests = testChecks({ unit: planner.unitTests().sort(), integration: planner.integrationTests().sort() });
  return [
    VALIDATE,
    MODULES_CHECK,
    [BIOME, 'check', '--error-on-warnings', 'modules', 'scripts', 'tests'],
    TYPECHECK,
    BUILD,
    ...INSTALL_CHECKS,
    POINTERS,
    LINT,
    ...tests,
    CONTRACT_CHECK,
  ];
}

const REPORTER = fileURLToPath(new URL('./verify-reporter.mts', import.meta.url));

interface Recorder {
  store: PassStore;
  snapshot: Snapshot;
}

/** What every check of one run shares: the quiet flag, the phase log and the boundary check's base. */
interface RunContext {
  quiet: boolean;
  log: PhaseLog;
  base: string;
}

// The build writes files, so an edit that plans it always runs it, bypassing the pass record. On task
// and turn end it follows the record like any other unit, so a run in which no build input changed
// does not build.
export const UNRECORDED = new Set([BUILD.join(' ')]);

// The contract check compares contract.json against the resolved Git base and that base's
// availability, which the file snapshot does not cover: a base that was unavailable when the check
// passed can appear later, so a cached pass could hide a compatibility break. It is never recorded,
// but path selection still decides whether it runs at all.
export const NEVER_RECORDED = new Set([CONTRACT_CHECK.join(' ')]);

/** A test run that lists the files that passed in `results`, next to the usual output. */
function withReporter(argv: string[], results: string): string[] {
  if (argv.join(' ').startsWith(UNIT_RUNNER.join(' '))) {
    return [...UNIT_RUNNER, `--results=${results}`, ...argv.slice(UNIT_RUNNER.length)];
  }
  const at = argv.indexOf('--test') + 1;
  return [
    ...argv.slice(0, at),
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    `--test-reporter=${REPORTER}`,
    `--test-reporter-destination=${results}`,
    ...argv.slice(at),
  ];
}

function reportedPasses(results: string, files: readonly string[]): string[] {
  if (!existsSync(results)) return [];
  const passed = new Set(
    readFileSync(results, 'utf8')
      .split('\n')
      .map((line) => line.split('\t'))
      .filter(([status, file]) => status === 'pass' && file)
      .map(([, file]) => relative(process.cwd(), file as string).replaceAll('\\', '/')),
  );
  return files.filter((file) => passed.has(file));
}

/** Runs a test check and records each file that passed, even when another file failed. */
function runTests(argv: string[], ctx: RunContext, recorder: Recorder): boolean {
  // A worktree's record folder can be missing on its first run; the results file lives inside it.
  mkdirSync(recorder.store.dir, { recursive: true });
  const results = join(recorder.store.dir, `results-${process.pid}.txt`);
  rmSync(results, { force: true });
  const ok = run(withReporter(argv, results), ctx.quiet, ctx.log, ctx.base);
  const passed = reportedPasses(results, fileArgs(argv));
  rmSync(results, { force: true });
  recorder.store.record(
    passed.map((file) => `test:${file}`),
    recorder.snapshot,
  );
  return ok;
}

function runRecorded(argv: string[], ctx: RunContext, recorder: Recorder | null): boolean {
  if (recorder === null || NEVER_RECORDED.has(argv.join(' '))) return run(argv, ctx.quiet, ctx.log, ctx.base);
  if (isTestArgv(argv)) return runTests(argv, ctx, recorder);
  const ok = run(argv, ctx.quiet, ctx.log, ctx.base);
  if (ok)
    recorder.store.record(
      unitsOf(argv, ctx.base).map((unit) => unit.key),
      recorder.snapshot,
    );
  return ok;
}

interface Plan {
  checks: string[][];
  recorder: Recorder | null;
}

/**
 * The edit checks for one file. A missing file has nothing to lint, build or test, but its path alone
 * still selects the boundary check: deleting a module file, a module's AGENTS.md or a spec can break it.
 */
function editCandidates(planner: Planner, file: string): string[][] {
  if (!file) return [];
  // A built file the edit removed is written again by the build its path plans.
  if (existsSync(file) || file.startsWith('dist/')) return planner.plan([file], 'edit') ?? [];
  return selectsModulesCheck(file) ? [MODULES_CHECK] : [];
}

/** Without a pass record (outside a git work tree): the checks the changed paths select. */
function plainPlan(trigger: string): Plan {
  if (trigger === 'edit')
    return { checks: editCandidates(createPlanner(), process.env.VERIFY_FILE || ''), recorder: null };
  const gate = gatePlan(createPlanner(), changedFiles(process.env.VERIFY_CHANGED_FILES));
  return { checks: gate ?? FULL_CHECKS, recorder: null };
}

/**
 * With a pass record: an edit runs its checks minus the units that passed on content that would
 * not select them again; a full run starts from every unit and keeps those the gate's changed list
 * selects when no record says otherwise.
 */
function recordedPlan(trigger: string, recorder: Recorder, ctx: RunContext): Plan {
  const planner = createPlanner();
  const filter = new PassFilter(recorder.store, recorder.snapshot, planner);
  let candidates: string[][];
  let fallback: (unit: Unit) => boolean = () => true;
  if (trigger === 'edit') {
    candidates = editCandidates(planner, process.env.VERIFY_FILE || '');
  } else {
    const gate = gatePlan(planner, changedFiles(process.env.VERIFY_CHANGED_FILES));
    candidates = fullUnits(planner);
    fallback = (unit) => gate === null || unit.selectedBy(gate);
  }
  return { checks: keptChecks(trigger, candidates, filter, fallback, ctx), recorder };
}

/**
 * The candidates a recorded run keeps: on an edit an unrecorded check (the build) always runs; a
 * never-recorded check follows path selection (`fallback`); every other unit runs when the pass
 * record or, without a usable record, `fallback` says so.
 */
export function keptChecks(
  trigger: string,
  candidates: string[][],
  filter: PassFilter,
  fallback: (unit: Unit) => boolean,
  ctx: Pick<RunContext, 'base' | 'log'>,
): string[][] {
  return candidates
    .map((argv) => {
      const key = argv.join(' ');
      if (trigger === 'edit' && UNRECORDED.has(key)) return argv;
      if (NEVER_RECORDED.has(key)) return narrow(argv, fallback, ctx.base) ? argv : null;
      return narrow(argv, keepFor(argv, filter, fallback, ctx.log), ctx.base);
    })
    .filter((argv): argv is string[] => argv !== null);
}

/**
 * `PassFilter.mustRun` for one check. When it answers false without asking the fallback, a usable
 * record skipped the unit, so the check's phase was cached.
 */
function keepFor(
  argv: readonly string[],
  filter: PassFilter,
  fallback: (unit: Unit) => boolean,
  log: PhaseLog,
): (unit: Unit) => boolean {
  return (unit: Unit): boolean => {
    let askedFallback = false;
    const mustRun = filter.mustRun(unit, () => {
      askedFallback = true;
      return fallback(unit);
    });
    if (!mustRun && !askedFallback) log.cached(phaseOf(argv));
    return mustRun;
  };
}

function openRecorder(): Recorder | null {
  if (process.env.VERIFY_NO_CACHE) return null;
  const snapshot = takeSnapshot(process.cwd());
  const dir = snapshot === null ? null : cacheDir(process.cwd());
  return snapshot === null || dir === null ? null : { store: new PassStore(dir), snapshot };
}

/** The boundary check's base for this run; null, after saying why, when VERIFY_BASE names no commit. */
function runBase(): string | null {
  try {
    return resolveBase(gitRun(process.cwd()), process.env);
  } catch (error) {
    console.error(`verify: ${(error as Error).message}`);
    return null;
  }
}

function main(): number {
  const trigger = process.env.VERIFY_TRIGGER || 'turn-end';
  if (trigger === 'edit') {
    const problem = jsonProblem(process.env.VERIFY_FILE || '');
    if (problem) {
      console.error(`verify: invalid JSON in ${problem}`);
      return 1;
    }
  }
  const base = runBase();
  if (base === null) return 1;
  const ctx: RunContext = { quiet: trigger === 'edit', log: new PhaseLog(process.env.VERIFY_PHASES_FILE), base };
  const recorder = openRecorder();
  const { checks } = recorder === null ? plainPlan(trigger) : recordedPlan(trigger, recorder, ctx);
  ctx.log.flushCached();
  const local = checks.filter((argv) => !isIntegrationRun(argv));
  for (const argv of local) if (!runRecorded(argv, ctx, recorder)) return 1;
  return 0;
}

if (import.meta.main) process.exitCode = main();
