import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { CallResult } from './conductor.types.mts';
import { decodeRequiredChecks } from './pr.mts';

const fixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../../../tests/support/fixtures/conductor/${name}`, import.meta.url), 'utf8'));

const result = (over: Partial<CallResult>): CallResult => ({
  code: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  ...over,
});
const captured = (name: string): CallResult => {
  const fx = fixture(name);
  return result({ code: fx.code, stdout: JSON.stringify(fx.stdout) });
};

// ---- the checks decoder ----

test('each captured checks output decodes to its class, the failing one with exit 0', () => {
  assert.equal(fixture('gh-pr-checks-fail.json').code, 0);
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-pass.json')), 'passed');
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-fail.json')), 'failed');
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-pending.json')), 'pending');
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-skipping.json')), 'passed');
});

test('the two captured diagnostics and an empty list are none', () => {
  const { noChecks, noRequiredChecks } = fixture('gh-pr-checks-diagnostics.json');
  assert.equal(decodeRequiredChecks(result(noChecks)), 'none');
  assert.equal(decodeRequiredChecks(result(noRequiredChecks)), 'none');
  assert.equal(decodeRequiredChecks(result({ stdout: '[]' })), 'none');
});

test('exit 1 with another stderr and a non-array stdout throw', () => {
  assert.throws(() => decodeRequiredChecks(result({ code: 1, stderr: 'HTTP 502' })), /gh pr checks: exit 1: HTTP 502/);
  assert.throws(() => decodeRequiredChecks(result({ stdout: '{"bucket":"pass"}' })), /unexpected output/);
  assert.throws(() => decodeRequiredChecks(result({ stdout: '[{"bucket":7}]' })), /unexpected output/);
});
