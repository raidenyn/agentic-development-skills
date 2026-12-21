// Tests must never ship: no file under modules/*/skills/*/assets or .agents/harness may be a test.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

const assetRoots = [
  'agent-harness-commits',
  'agent-harness-hook-runtime',
  'agent-harness-hooked-rules',
  'agent-harness-instruction-files',
  'agent-harness-verify-gate',
].map((skill) => join(root, 'modules', skill.replace('agent-harness-', ''), 'skills', skill, 'assets'));

test('no test file ships under modules/*/skills/*/assets or .agents/harness', () => {
  const shipped = [...assetRoots.flatMap(filesUnder), ...filesUnder(join(root, '.agents', 'harness'))];
  const tests = shipped.filter((p) => p.includes('.test.'));
  assert.deepEqual(tests, [], `tests shipped: ${tests.join(', ')}`);
});

test('the shipped folders exist', () => {
  for (const path of [...assetRoots, join(root, '.agents', 'harness')]) {
    assert.ok(statSync(path).isDirectory(), path);
  }
});
