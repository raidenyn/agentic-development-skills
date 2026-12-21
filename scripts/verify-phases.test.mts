// Unit tests for the verify command's phase lines: the phase each check belongs to, and the log
// that appends `{"phase","ms","ok"[,"cached"]}` lines to VERIFY_PHASES_FILE. The wiring into
// scripts/verify.mts is covered by tests/integrations/scripts/verify.test.mts.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import {
  BIOME,
  BUILD,
  BUILD_CHECK,
  INSTALL_CHECKS,
  LINT,
  MODULES_CHECK,
  POINTERS,
  TYPECHECK,
  VALIDATE,
} from './affected.mts';
import { PhaseLog, phaseOf } from './verify-phases.mts';

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'verify-phases-'));
  dirs.push(dir);
  return dir;
}

function lines(path: string): Array<Record<string, unknown>> {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test('each check maps to its phase', () => {
  assert.equal(phaseOf(VALIDATE), 'other');
  for (const argv of INSTALL_CHECKS) assert.equal(phaseOf(argv), 'other', argv.join(' '));
  assert.equal(phaseOf(POINTERS), 'other');
  assert.equal(phaseOf(LINT), 'other');
  assert.equal(phaseOf(MODULES_CHECK), 'other');
  assert.equal(phaseOf(['pnpm', 'run', 'check']), 'other');
  assert.equal(phaseOf([BIOME, 'check', '--error-on-warnings', 'modules', 'scripts', 'tests']), 'lint');
  assert.equal(phaseOf([BIOME, 'check', 'modules/m/src/tool/a.mts']), 'lint');
  assert.equal(phaseOf(TYPECHECK), 'typecheck');
  assert.equal(phaseOf(BUILD), 'build');
  assert.equal(phaseOf(BUILD_CHECK), 'build');
  assert.equal(phaseOf(['node', 'scripts/unit-tests.mts', 'modules/m/src/tool/a.test.mts']), 'test');
  assert.equal(
    phaseOf([
      'node',
      '--disable-warning=ExperimentalWarning',
      '--import',
      './tests/support/isolate-home.mts',
      '--test',
      'modules/m/tests/integration/a.test.mts',
    ]),
    'test',
  );
  assert.equal(phaseOf(['node', 'scripts/other.mts']), 'other');
});

test('a log without a path writes nothing', () => {
  const dir = scratch();
  const log = new PhaseLog(undefined);
  log.executed(VALIDATE, 4, true);
  log.cached('lint');
  log.flushCached();
  assert.deepEqual(readdirSync(dir), []);
});

test('a path in a missing folder never throws and writes no file', () => {
  const dir = scratch();
  const log = new PhaseLog(join(dir, 'missing', 'phases.jsonl'));
  assert.doesNotThrow(() => {
    log.executed(VALIDATE, 4, true);
    log.cached('lint');
    log.flushCached();
    log.executed(TYPECHECK, 2, false);
  });
  assert.equal(existsSync(join(dir, 'missing')), false);
});

test('a phase cached twice is written once', () => {
  const path = join(scratch(), 'phases.jsonl');
  const log = new PhaseLog(path);
  log.cached('lint');
  log.cached('lint');
  log.flushCached();
  assert.deepEqual(lines(path), [{ phase: 'lint', ms: 0, ok: true, cached: true }]);
});

test('an executed check writes its phase, time and result', () => {
  const path = join(scratch(), 'phases.jsonl');
  const log = new PhaseLog(path);
  log.executed(TYPECHECK, 12, true);
  log.executed([BIOME, 'check', 'modules/m/src/tool/a.mts'], 7, false);
  assert.deepEqual(lines(path), [
    { phase: 'typecheck', ms: 12, ok: true },
    { phase: 'lint', ms: 7, ok: false },
  ]);
});
