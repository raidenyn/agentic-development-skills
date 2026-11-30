// Unit tests for the verify command's per-file edit checks and the full check list. The spawned-main
// tests live in tests/integrations/scripts/verify.test.mts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BIOME, BUILD, BUILD_CHECK, VALIDATE } from './affected.mts';
import { editChecks, FULL_CHECKS, functionLimitHint, FUNCTION_LIMIT_HINT } from './verify.mts';

const POINTER_CHECK = ['node', '.agents/harness/hooked-rules/cli.mjs', 'pointers', '--check'];
const UNIT = (files: string[]) => [
  'node',
  '--disable-warning=ExperimentalWarning',
  '--import',
  './tests/support/unit-preload.mts',
  '--test',
  ...files,
];
const INTEGRATION = (files: string[]) => ['node', '--disable-warning=ExperimentalWarning', '--test', ...files];

test('editChecks maps a file to its argv list', () => {
  assert.deepEqual(editChecks('scripts/x.py'), [['python3', '-m', 'py_compile', 'scripts/x.py']]);
  assert.deepEqual(editChecks('skills/feature-rfc/SKILL.md'), [VALIDATE]);
  assert.deepEqual(editChecks('.claude-plugin/marketplace.json'), [VALIDATE]);
  assert.deepEqual(editChecks('README.md'), []);
});

test('edit of a source file lints it, builds, and runs the tests that reach it', () => {
  assert.deepEqual(editChecks('src/verify-gate/lib/run.mts'), [
    [BIOME, 'check', 'src/verify-gate/lib/run.mts'],
    BUILD,
    UNIT(['tests/support/source-tool.test.mts']),
  ]);
});

test('edit of a data file under src builds', () => {
  assert.deepEqual(editChecks('src/hook-runtime/tool.json'), [BUILD]);
});

test('edit of the build manifest runs the build', () => {
  assert.deepEqual(editChecks('src/build.json'), [BUILD]);
});

test('edit of the build script lints it, checks the build, and runs its unit test', () => {
  assert.deepEqual(editChecks('scripts/build.mts'), [
    [BIOME, 'check', 'scripts/build.mts'],
    BUILD_CHECK,
    UNIT(['scripts/build.test.mts']),
  ]);
});

test('edit of an integration test runs only that test', () => {
  assert.deepEqual(editChecks('tests/integrations/verify-gate/tree.test.mts'), [
    [BIOME, 'check', 'tests/integrations/verify-gate/tree.test.mts'],
    INTEGRATION(['tests/integrations/verify-gate/tree.test.mts']),
  ]);
});

test('edit of a unit test runs only that test', () => {
  assert.deepEqual(editChecks('src/hook-runtime/lib/runtime.test.mts'), [
    [BIOME, 'check', 'src/hook-runtime/lib/runtime.test.mts'],
    BUILD,
    UNIT(['src/hook-runtime/lib/runtime.test.mts']),
  ]);
});

test('edit of a recorded fixture is not linted', () => {
  assert.deepEqual(editChecks('tests/integrations/fixtures/capability-handler/handler.mjs'), []);
});

test('edit of an integration fixture runs nothing', () => {
  assert.deepEqual(editChecks('tests/integrations/fixtures/x.mjs'), []);
});

test('edit of a unit support fixture runs nothing', () => {
  assert.deepEqual(editChecks('tests/support/fixtures/claude/Stop.json'), []);
});

test('edit of a generated file runs the build check and validates the skill', () => {
  const checks = editChecks('skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs');
  assert.deepEqual(checks, [VALIDATE, BUILD_CHECK]);
  assert.ok(!checks.some((c) => c[0] === BIOME));
});

test('edit of an installed copy is not linted', () => {
  assert.ok(!editChecks('.agents/harness/verify-gate/cli.mjs').some((c) => c[0] === BIOME));
});

test('FULL_CHECKS is the full list and contains the full check', () => {
  assert.ok(FULL_CHECKS.some((c) => c.join(' ') === 'pnpm run check'));
  assert.deepEqual(FULL_CHECKS, [
    VALIDATE,
    ['python3', '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'test_*.py'],
    ['pnpm', 'run', 'check'],
    ['node', '.agents/harness/hook-runtime/cli.mjs', 'check'],
    ['node', '.agents/harness/verify-gate/cli.mjs', 'check'],
    ['node', '.agents/harness/hooked-rules/cli.mjs', 'check'],
    POINTER_CHECK,
  ]);
  assert.ok(!FULL_CHECKS.some((c) => c.join(' ') === 'pnpm test'));
});

test('edit of a rule file or AGENTS.md runs the pointer check', () => {
  assert.deepEqual(editChecks('.agents/hooked-rules/repo-commit-types.md'), [POINTER_CHECK]);
  assert.deepEqual(editChecks('AGENTS.md'), [POINTER_CHECK]);
});

test('functionLimitHint matches only the two rule names', () => {
  assert.equal(functionLimitHint('lint/complexity/noExcessiveCognitiveComplexity'), FUNCTION_LIMIT_HINT);
  assert.equal(functionLimitHint('lint/complexity/noUselessUndefined'), null);
  assert.equal(functionLimitHint(''), null);
});
