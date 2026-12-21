// Tests must never ship: no file under a built tool folder dist/skills/*/assets/*/ or .agents/harness may be
// a test. The built tool folders are listed from dist/skills/ itself, so a new tool is covered unnamed.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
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

/** Every dist/skills/<skill>/assets/<tool>/ folder the build wrote. */
function builtToolDirs(): string[] {
  const skills = join(root, 'dist', 'skills');
  const dirsOf = (dir: string): string[] =>
    existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => join(dir, entry.name))
      : [];
  return dirsOf(skills).flatMap((skill) => dirsOf(join(skill, 'assets')));
}

test('the built tool folders are found, the conductor among them', () => {
  const tools = builtToolDirs().map((dir) => basename(dir));
  assert.ok(tools.length > 0, 'no dist/skills/*/assets/*/ folder: run pnpm run build');
  assert.ok(tools.includes('conductor'), tools.join(', '));
});

test('no test file ships under dist/skills/*/assets/*/ or .agents/harness', () => {
  const shipped = [...builtToolDirs().flatMap(filesUnder), ...filesUnder(join(root, '.agents', 'harness'))];
  const tests = shipped.filter((p) => p.includes('.test.'));
  assert.deepEqual(tests, [], `tests shipped: ${tests.join(', ')}`);
});

test('the installed harness folder exists', () => {
  assert.ok(statSync(join(root, '.agents', 'harness')).isDirectory());
});
