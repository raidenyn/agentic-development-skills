// Unit tests for the verify command's per-file edit checks. The spawned-main tests live in
// tests/integrations/scripts/verify.test.mts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { editChecks, FULL_CHECKS, functionLimitHint, FUNCTION_LIMIT_HINT } from './verify.mts';

const VALIDATE = ['python3', 'scripts/skills.py', 'validate'];
const BIOME = 'node_modules/.bin/biome';
const BUILD = ['node', 'scripts/build.mts'];
const UNIT = ['pnpm', 'run', 'test:unit'];

test('editChecks maps a file to its argv list', () => {
  assert.deepEqual(editChecks('scripts/x.py'), [['python3', '-m', 'py_compile', 'scripts/x.py']]);
  assert.deepEqual(editChecks('skills/feature-rfc/SKILL.md'), [VALIDATE]);
  assert.deepEqual(editChecks('.claude-plugin/marketplace.json'), [VALIDATE]);
  assert.deepEqual(editChecks('README.md'), []);
});

test('edit of a source file lints it, builds, and runs the unit suite', () => {
  assert.deepEqual(editChecks('src/verify-gate/lib/run.mts'), [
    [BIOME, 'check', 'src/verify-gate/lib/run.mts'],
    BUILD,
    UNIT,
  ]);
});

test('edit of a data file under src builds', () => {
  assert.deepEqual(editChecks('src/hook-runtime/tool.json'), [BUILD]);
});

test('edit of a repo script lints it and runs the unit suite', () => {
  assert.deepEqual(editChecks('scripts/build.mts'), [[BIOME, 'check', 'scripts/build.mts'], UNIT]);
});

test('edit of a unit test lints it and runs the unit suite', () => {
  assert.deepEqual(editChecks('tests/integrations/verify-gate/tree.test.mts')?.slice(-1), [UNIT]);
  assert.ok(!editChecks('tests/integrations/verify-gate/tree.test.mts').some((c) => c.includes('test:integration')));
});

test('edit of a recorded fixture is not linted', () => {
  assert.deepEqual(editChecks('tests/integrations/fixtures/capability-handler/handler.mjs'), []);
});

test('edit of an integration fixture runs nothing', () => {
  assert.deepEqual(editChecks('tests/integrations/fixtures/x.mjs'), []);
});

test('edit of a unit support fixture runs the unit suite', () => {
  assert.deepEqual(editChecks('tests/support/fixtures/claude/Stop.json'), [UNIT]);
});

test('edit of a generated file runs the build check', () => {
  const checks = editChecks('skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs');
  assert.deepEqual(checks, [[...BUILD, '--check'], VALIDATE]);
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
    ['node', '.agents/harness/hooked-rules/cli.mjs', 'pointers', '--check'],
  ]);
  assert.ok(!FULL_CHECKS.some((c) => c.join(' ') === 'pnpm test'));
});

test('edit of a rule file or AGENTS.md runs the pointer check', () => {
  const POINTER_CHECK = ['node', '.agents/harness/hooked-rules/cli.mjs', 'pointers', '--check'];
  assert.deepEqual(editChecks('.agents/hooked-rules/repo-commit-types.md'), [POINTER_CHECK]);
  assert.deepEqual(editChecks('AGENTS.md'), [POINTER_CHECK]);
});

test('functionLimitHint matches only the two rule names', () => {
  assert.equal(functionLimitHint('lint/complexity/noExcessiveCognitiveComplexity'), FUNCTION_LIMIT_HINT);
  assert.equal(functionLimitHint('lint/complexity/noUselessUndefined'), null);
  assert.equal(functionLimitHint(''), null);
});
