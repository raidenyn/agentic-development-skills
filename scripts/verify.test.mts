// Unit tests for the verify command's per-file edit checks and the full check list. The spawned-main
// tests live in tests/integrations/scripts/verify.test.mts.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { after } from 'node:test';
import {
  BIOME,
  BUILD,
  CONTRACT_CHECK,
  createPlanner,
  LINT,
  LINT_PATHS,
  MODULES_CHECK,
  planChecks,
  TYPECHECK,
  VALIDATE,
} from './affected.mts';
import { PassFilter, PassStore, unitsOf } from './verify-cache.mts';
import type { Snapshot } from './verify-cache.mts';
import { PhaseLog } from './verify-phases.mts';
import {
  editChecks,
  FULL_CHECKS,
  fullUnits,
  functionLimitHint,
  FUNCTION_LIMIT_HINT,
  keptChecks,
  NEVER_RECORDED,
  UNRECORDED,
} from './verify.mts';

const ROOT = resolve(import.meta.dirname, '..');
const POINTER_CHECK = ['node', '.agents/harness/rule-engine/cli.mjs', 'pointers', '--check'];
const INSTRUCTION_LINT = ['node', '.agents/harness/instruction-files/cli.mjs', 'lint'];
const COMMITS_CHECK = ['node', '.agents/harness/commits/cli.mjs', 'check'];
const UNIT = (files: string[]) => ['node', 'scripts/unit-tests.mts', ...files];
const INTEGRATION = (files: string[]) => [
  'node',
  '--disable-warning=ExperimentalWarning',
  '--import',
  './tests/support/isolate-home.mts',
  '--test',
  ...files,
];

test('editChecks maps a file to its argv list', () => {
  assert.deepEqual(editChecks('scripts/x.py'), []);
  assert.deepEqual(editChecks('modules/planning/skills/feature-rfc/SKILL.md'), [
    VALIDATE,
    [BIOME, 'check', 'modules/planning/skills/feature-rfc/SKILL.md'],
    MODULES_CHECK,
    UNIT(['tests/unit/board-tasks.test.mts']),
  ]);
  assert.deepEqual(editChecks('.claude-plugin/marketplace.json'), [VALIDATE]);
  assert.deepEqual(editChecks('README.md'), [[BIOME, 'check', 'README.md']]);
});

test('edit of a source file lints it, checks the boundaries, builds, and runs the tests that reach it', () => {
  assert.deepEqual(editChecks('modules/verify-gate/src/verify-gate/lib/run.mts'), [
    [BIOME, 'check', 'modules/verify-gate/src/verify-gate/lib/run.mts'],
    MODULES_CHECK,
    BUILD,
    UNIT([
      'modules/verify-gate/src/verify-gate/lib/baselines.test.mts',
      'modules/verify-gate/src/verify-gate/lib/gate.test.mts',
      'modules/verify-gate/src/verify-gate/lib/guard.test.mts',
      'modules/verify-gate/src/verify-gate/lib/levels.test.mts',
      'modules/verify-gate/src/verify-gate/lib/report.test.mts',
      'modules/verify-gate/src/verify-gate/lib/schedule.test.mts',
      'modules/verify-gate/tests/unit/agent-harness-verify-gate.test.mts',
      'tests/support/source-tool.test.mts',
      'tests/unit/harness-contract.test.mts',
    ]),
  ]);
});

test('edit of a data file under a module source builds', () => {
  assert.deepEqual(editChecks('modules/hook-runtime/src/hook-runtime/tool.json'), [MODULES_CHECK, BUILD]);
});

test('edit of a module manifest runs the boundary check and the build', () => {
  assert.deepEqual(editChecks('modules/verify-gate/module.json'), [MODULES_CHECK, BUILD]);
});

test('edit of a shared api file builds', () => {
  const checks = editChecks('modules/hook-runtime/api/lib/config.mts');
  assert.deepEqual(checks.slice(0, 3), [
    [BIOME, 'check', 'modules/hook-runtime/api/lib/config.mts'],
    MODULES_CHECK,
    BUILD,
  ]);
});

test('edit of the build script lints it, builds, and runs its unit test', () => {
  assert.deepEqual(editChecks('scripts/build.mts'), [
    [BIOME, 'check', 'scripts/build.mts'],
    BUILD,
    // The planner and the pages builder import the build, so their tests reach it too.
    UNIT([
      'scripts/affected.test.mts',
      'scripts/build.test.mts',
      'scripts/harness-pin.test.mts',
      'scripts/publish-built.test.mts',
      'scripts/skills.test.mts',
      'scripts/skills/pages.test.mts',
      'scripts/verify-cache.test.mts',
      'scripts/verify-phases.test.mts',
      'scripts/verify.test.mts',
      'tests/unit/board-tasks.test.mts',
    ]),
  ]);
});

test('edit of a module integration test plans only that test, which the command filters out', () => {
  assert.deepEqual(editChecks('modules/verify-gate/tests/integration/tree.test.mts'), [
    [BIOME, 'check', 'modules/verify-gate/tests/integration/tree.test.mts'],
    MODULES_CHECK,
    INTEGRATION(['modules/verify-gate/tests/integration/tree.test.mts']),
  ]);
});

test('edit of a unit test runs only that test', () => {
  assert.deepEqual(editChecks('modules/hook-runtime/src/hook-runtime/lib/runtime.test.mts'), [
    [BIOME, 'check', 'modules/hook-runtime/src/hook-runtime/lib/runtime.test.mts'],
    MODULES_CHECK,
    BUILD,
    UNIT(['modules/hook-runtime/src/hook-runtime/lib/runtime.test.mts']),
  ]);
});

test('edit of a module fixture is not linted and runs only the boundary check', () => {
  assert.deepEqual(editChecks('modules/hook-runtime/tests/support/fixtures/report-handler/handler.mjs'), [
    MODULES_CHECK,
  ]);
});

test('edit of a unit support fixture runs nothing', () => {
  assert.deepEqual(editChecks('tests/support/fixtures/claude/Stop.json'), []);
});

test('edit of a built file plans exactly the build, which writes it again', () => {
  for (const file of [
    'dist/skills/harness-setup/assets/verify-gate/cli.mjs',
    // Its source has unit tests; an edit of the built copy still runs none of them.
    'dist/skills/harness-setup/assets/verify-gate/lib/run.mjs',
  ])
    assert.deepEqual(editChecks(file), [['node', 'scripts/build.mts']], file);
});

test('a deleted tool source alone plans the build, the type check and the boundary check, unlinted', () => {
  const plan = planChecks(['modules/verify-gate/src/verify-gate/lib/gone.mts'], 'full', ROOT) ?? [];
  for (const check of [BUILD, TYPECHECK, MODULES_CHECK]) assert.ok(has(plan, check), check.join(' '));
  assert.ok(!plan.some((argv) => argv[0] === BIOME));
});

test('a deleted script alone plans the type check and no build', () => {
  const plan = planChecks(['scripts/skills/gone.mts'], 'full', ROOT) ?? [];
  assert.ok(has(plan, TYPECHECK));
  assert.ok(!has(plan, BUILD));
  assert.ok(!plan.some((argv) => argv[0] === BIOME));
});

test('edit of an installed copy is not linted', () => {
  assert.ok(!editChecks('.agents/harness/verify-gate/cli.mjs').some((c) => c[0] === BIOME));
});

test('FULL_CHECKS is the full list: the full check without the integration tests', () => {
  assert.deepEqual(FULL_CHECKS, [
    ['node', 'scripts/skills.mts', 'validate'],
    ['node', 'scripts/build.mts'],
    ['node', 'scripts/modules.mts', 'check'],
    ['pnpm', 'run', 'typecheck'],
    ['pnpm', 'run', 'lint'],
    ['pnpm', 'run', 'test:unit'],
    ['node', 'scripts/harness-contract.mts', 'check'],
    ['node', '.agents/harness/hook-runtime/cli.mjs', 'check'],
    ['node', '.agents/harness/verify-gate/cli.mjs', 'check'],
    ['node', '.agents/harness/rule-engine/cli.mjs', 'check'],
    ['node', '.agents/harness/hooked-rules/cli.mjs', 'check'],
    ['node', '.agents/harness/conductor-guards/cli.mjs', 'check'],
    ['node', '.agents/harness/superspec-guards/cli.mjs', 'check'],
    ['node', '.agents/harness/instruction-files/cli.mjs', 'check'],
    COMMITS_CHECK,
    POINTER_CHECK,
    INSTRUCTION_LINT,
  ]);
  assert.ok(!FULL_CHECKS.some((c) => /^pnpm (run )?(check|test|test:integration)$/.test(c.join(' '))));
  assert.ok(!FULL_CHECKS.some((c) => c.join(' ') === 'node scripts/build.mts --check'));
  assert.ok(
    FULL_CHECKS.some((c) => c.join(' ') === POINTER_CHECK.join(' ')),
    'the pointer check keeps its --check',
  );
});

test('edit of a rule file or AGENTS.md runs the pointer check', () => {
  assert.deepEqual(editChecks('.agents/hooked-rules/repo-release-bump.md'), [
    [BIOME, 'check', '.agents/hooked-rules/repo-release-bump.md'],
    POINTER_CHECK,
  ]);
  assert.deepEqual(editChecks('AGENTS.md'), [POINTER_CHECK, INSTRUCTION_LINT]);
});

test('fullUnits lints LINT_PATHS and runs the boundary check before the build', () => {
  const planner = { plan: () => null, unitTests: () => [], integrationTests: () => [] };
  const units = fullUnits(planner).map((argv) => argv.join(' '));
  assert.ok(units.includes([BIOME, 'check', '--error-on-warnings', ...LINT_PATHS].join(' ')));
  const modules = units.indexOf(MODULES_CHECK.join(' '));
  assert.ok(modules >= 0);
  assert.ok(modules < units.indexOf(BUILD.join(' ')));
});

test('the lint and format scripts of package.json run over LINT_PATHS', () => {
  const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(scripts.lint, ['biome', 'check', '--error-on-warnings', ...LINT_PATHS].join(' '));
  assert.equal(scripts.format, ['biome', 'check', '--write', ...LINT_PATHS].join(' '));
});

test('fullUnits runs the instruction-file lint right after the pointer check', () => {
  const planner = { plan: () => null, unitTests: () => [], integrationTests: () => [] };
  const units = fullUnits(planner);
  const pointers = units.findIndex((argv) => argv.join(' ') === POINTER_CHECK.join(' '));
  assert.ok(pointers >= 0);
  assert.equal(units[pointers + 1]?.join(' '), LINT.join(' '));
  assert.equal(LINT.join(' '), INSTRUCTION_LINT.join(' '));
});

test('fullUnits runs the commits install check with the other install checks', () => {
  const planner = { plan: () => null, unitTests: () => [], integrationTests: () => [] };
  const units = fullUnits(planner);
  const commits = units.findIndex((argv) => argv.join(' ') === COMMITS_CHECK.join(' '));
  const pointers = units.findIndex((argv) => argv.join(' ') === POINTER_CHECK.join(' '));
  assert.ok(commits >= 0);
  assert.ok(pointers > commits);
});

test('fullUnits runs the contract check after the tests', () => {
  const planner = { plan: () => null, unitTests: () => ['modules/m/src/x.test.mts'], integrationTests: () => [] };
  const units = fullUnits(planner);
  const contract = units.findIndex((argv) => argv.join(' ') === CONTRACT_CHECK.join(' '));
  const tests = units.findIndex((argv) => argv.join(' ') === UNIT(['modules/m/src/x.test.mts']).join(' '));
  assert.ok(contract >= 0);
  assert.ok(tests >= 0);
  assert.ok(contract > tests);
});

test('the contract check is never recorded, so a later Git base cannot be hidden', () => {
  const planner = { plan: () => null, unitTests: () => [], integrationTests: () => [] };
  assert.ok(fullUnits(planner).some((argv) => argv.join(' ') === CONTRACT_CHECK.join(' ')));
  assert.ok(!UNRECORDED.has(CONTRACT_CHECK.join(' ')), 'path selection must still decide whether the guard runs');
  assert.ok(NEVER_RECORDED.has(CONTRACT_CHECK.join(' ')));
  assert.ok(!NEVER_RECORDED.has(BUILD.join(' ')), 'on task and turn end the build follows the pass record');
  assert.ok(UNRECORDED.has(BUILD.join(' ')), 'an edit that plans the build always runs it');
  assert.ok(!NEVER_RECORDED.has(['node', 'scripts/unit-tests.mts', 'modules/m/src/x.test.mts'].join(' ')));
});

test('functionLimitHint matches only the two rule names', () => {
  assert.equal(functionLimitHint('lint/complexity/noExcessiveCognitiveComplexity'), FUNCTION_LIMIT_HINT);
  assert.equal(functionLimitHint('lint/complexity/noUselessUndefined'), null);
  assert.equal(functionLimitHint(''), null);
});

const has = (plan: string[][], argv: string[]): boolean => plan.some((check) => check.join(' ') === argv.join(' '));

const scratch = mkdtempSync(join(tmpdir(), 'verify-unit-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

// The pass record of a turn end that passed every unit of the full list on snapshot `before`.
function passedEverything(planner: ReturnType<typeof createPlanner>, before: Snapshot, dir: string): PassStore {
  const store = new PassStore(dir);
  store.record(
    fullUnits(planner).flatMap((argv) => unitsOf(argv, 'base').map((unit) => unit.key)),
    before,
  );
  return store;
}

// What the next turn end runs after one file changed since the pass, as recordedPlan decides it.
function turnEndAfterPass(changed: string, name: string): string[][] {
  const planner = createPlanner(ROOT);
  const before: Snapshot = { id: `before-${name}`, files: { [changed]: 'old' } };
  const now: Snapshot = { id: `now-${name}`, files: { [changed]: 'new' } };
  const store = passedEverything(planner, before, join(scratch, name));
  const gate = planner.plan([changed], 'full');
  const filter = new PassFilter(store, now, planner);
  return keptChecks('turn-end', fullUnits(planner), filter, (unit) => gate === null || unit.selectedBy(gate), {
    base: 'base',
    log: new PhaseLog(undefined),
  });
}

test('a turn end after a pass with only README.md changed plans the lint alone', () => {
  assert.deepEqual(turnEndAfterPass('README.md', 'readme'), [[BIOME, 'check', '--error-on-warnings', ...LINT_PATHS]]);
});

test('a turn end after a pass with one build source changed plans the build', () => {
  const plan = turnEndAfterPass('modules/verify-gate/src/verify-gate/lib/run.mts', 'source');
  assert.ok(has(plan, BUILD), plan.map((argv) => argv.join(' ')).join('\n'));
});

// Local folders an existing clone keeps after pulling: ignored caches and generated sites. The walk
// skips them so a leftover scripts/__pycache__ does not fail the test.
const SKIP_DIRS = new Set([
  'dist',
  'openspec',
  'node_modules',
  '.git',
  '.venv',
  'venv',
  'env',
  '__pycache__',
  '_release-check',
  '_site',
  '.claude',
]);

/** Repo-relative paths of every file under `rel`, skipping the folders an existing clone may keep. */
function walk(rel: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
    const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...walk(path));
    } else {
      out.push(path);
    }
  }
  return out;
}

const NO_PYTHON = /setup-python|\bpython3\b|\bpip install\b/;

test('no Python toolchain', () => {
  const files = walk('');
  assert.deepEqual(
    files.filter((file) => file.endsWith('.py')),
    [],
  );
  assert.deepEqual(
    files.filter((file) => /(^|\/)requirements[^/]*\.txt$/.test(file)),
    [],
  );
  const workflows = files.filter((file) => /^\.github\/workflows\/[^/]+\.yml$/.test(file));
  assert.ok(workflows.length > 0, 'no workflow files found');
  for (const file of workflows) assert.doesNotMatch(readFileSync(join(ROOT, file), 'utf8'), NO_PYTHON, file);
  for (const argv of FULL_CHECKS) assert.notEqual(argv[0], 'python3', `FULL_CHECKS runs ${argv.join(' ')}`);
});
