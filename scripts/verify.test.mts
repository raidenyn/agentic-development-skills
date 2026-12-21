// Unit tests for the verify command's per-file edit checks and the full check list. The spawned-main
// tests live in tests/integrations/scripts/verify.test.mts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { BIOME, BUILD, BUILD_CHECK, CONTRACT_CHECK, LINT, MODULES_CHECK, VALIDATE } from './affected.mts';
import {
  editChecks,
  FULL_CHECKS,
  fullUnits,
  functionLimitHint,
  FUNCTION_LIMIT_HINT,
  NEVER_RECORDED,
  UNRECORDED,
} from './verify.mts';

const ROOT = resolve(import.meta.dirname, '..');
const POINTER_CHECK = ['node', '.agents/harness/hooked-rules/cli.mjs', 'pointers', '--check'];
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
  assert.deepEqual(editChecks('modules/planning/skills/feature-rfc/SKILL.md'), [VALIDATE, MODULES_CHECK]);
  assert.deepEqual(editChecks('.claude-plugin/marketplace.json'), [VALIDATE]);
  assert.deepEqual(editChecks('README.md'), []);
});

test('edit of a source file lints it, checks the boundaries, builds, and runs the tests that reach it', () => {
  assert.deepEqual(editChecks('modules/verify-gate/src/verify-gate/lib/run.mts'), [
    [BIOME, 'check', 'modules/verify-gate/src/verify-gate/lib/run.mts'],
    MODULES_CHECK,
    BUILD,
    UNIT([
      'modules/verify-gate/src/verify-gate/lib/gate.test.mts',
      'modules/verify-gate/src/verify-gate/lib/report.test.mts',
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

test('edit of the build script lints it, checks the build, and runs its unit test', () => {
  assert.deepEqual(editChecks('scripts/build.mts'), [
    [BIOME, 'check', 'scripts/build.mts'],
    BUILD_CHECK,
    UNIT(['scripts/build.test.mts']),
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

test('edit of a generated file validates, checks the boundaries, then checks the build', () => {
  const checks = editChecks('modules/verify-gate/skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs');
  assert.deepEqual(checks, [VALIDATE, MODULES_CHECK, BUILD_CHECK]);
  assert.ok(!checks.some((c) => c[0] === BIOME));
});

test('edit of an installed copy is not linted', () => {
  assert.ok(!editChecks('.agents/harness/verify-gate/cli.mjs').some((c) => c[0] === BIOME));
});

test('FULL_CHECKS is the full list: the full check without the integration tests', () => {
  assert.deepEqual(FULL_CHECKS, [
    ['node', 'scripts/skills.mts', 'validate'],
    ['node', 'scripts/build.mts', '--check'],
    ['node', 'scripts/modules.mts', 'check'],
    ['pnpm', 'run', 'typecheck'],
    ['pnpm', 'run', 'lint'],
    ['pnpm', 'run', 'test:unit'],
    ['node', 'scripts/harness-contract.mts', 'check'],
    ['node', '.agents/harness/hook-runtime/cli.mjs', 'check'],
    ['node', '.agents/harness/verify-gate/cli.mjs', 'check'],
    ['node', '.agents/harness/hooked-rules/cli.mjs', 'check'],
    ['node', '.agents/harness/instruction-files/cli.mjs', 'check'],
    COMMITS_CHECK,
    POINTER_CHECK,
    INSTRUCTION_LINT,
  ]);
  assert.ok(!FULL_CHECKS.some((c) => /^pnpm (run )?(check|test|test:integration)$/.test(c.join(' '))));
});

test('edit of a rule file or AGENTS.md runs the pointer check', () => {
  assert.deepEqual(editChecks('.agents/hooked-rules/repo-commit-types.md'), [POINTER_CHECK]);
  assert.deepEqual(editChecks('AGENTS.md'), [POINTER_CHECK, INSTRUCTION_LINT]);
});

test('fullUnits lints the code roots and runs the boundary check before the build check', () => {
  const planner = { plan: () => null, unitTests: () => [], integrationTests: () => [] };
  const units = fullUnits(planner).map((argv) => argv.join(' '));
  assert.ok(units.includes([BIOME, 'check', '--error-on-warnings', 'modules', 'scripts', 'tests'].join(' ')));
  const modules = units.indexOf(MODULES_CHECK.join(' '));
  assert.ok(modules >= 0);
  assert.ok(modules < units.indexOf(BUILD_CHECK.join(' ')));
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
  assert.ok(NEVER_RECORDED.has(BUILD.join(' ')), 'the build writes files and is never recorded either');
  assert.ok(!NEVER_RECORDED.has(['node', 'scripts/unit-tests.mts', 'modules/m/src/x.test.mts'].join(' ')));
});

test('functionLimitHint matches only the two rule names', () => {
  assert.equal(functionLimitHint('lint/complexity/noExcessiveCognitiveComplexity'), FUNCTION_LIMIT_HINT);
  assert.equal(functionLimitHint('lint/complexity/noUselessUndefined'), null);
  assert.equal(functionLimitHint(''), null);
});

// Local folders an existing clone keeps after pulling: ignored caches and generated sites. The walk
// skips them so a leftover scripts/__pycache__ does not fail the test.
const SKIP_DIRS = new Set([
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
