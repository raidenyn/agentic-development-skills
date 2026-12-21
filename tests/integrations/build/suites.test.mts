// Every `--test` glob in package.json matches at least one file: node --test exits 0 when a glob
// matches nothing, which would silently drop a suite.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

function globsOf(script: string): string[] {
  const out: string[] = [];
  for (const match of script.matchAll(/"([^"]+\.(?:test\.[cm]?[jt]s))"/g)) out.push(match[1]);
  return out;
}

test('every test glob matches at least one file', () => {
  for (const [name, script] of Object.entries(pkg.scripts)) {
    for (const pattern of globsOf(script)) {
      const files = globSync(pattern, { cwd: root });
      assert.ok(files.length > 0, `${name}: ${pattern} matches no file`);
    }
  }
});

// Unit tests read nothing under dist/, so none may load the built-tool paths; only the guard's own test does.
const ASSETS_HELPER = 'tests/support/assets.mts';
const SPECIFIER = /\bfrom\s*['"](\.[^'"]+)['"]/g;

/** True when a file imports tests/support/assets.mts through a relative specifier. */
function importsAssets(file: string): boolean {
  const text = readFileSync(join(root, file), 'utf8');
  return [...text.matchAll(SPECIFIER)].some(
    (match) => posix.normalize(posix.join(posix.dirname(file), match[1] as string)) === ASSETS_HELPER,
  );
}

test('no unit test imports tests/support/assets.mts', () => {
  const unitGlobs = globsOf(pkg.scripts['test:unit'] ?? '');
  assert.ok(unitGlobs.length > 0, 'test:unit lists no glob');
  const files = unitGlobs.flatMap((pattern) => globSync(pattern, { cwd: root }).map((f) => f.split(sep).join('/')));
  const offenders = files.filter((file) => file !== 'tests/support/assets.test.mts').filter(importsAssets);
  assert.deepEqual(offenders, [], `unit tests import ${ASSETS_HELPER}: ${offenders.join(', ')}`);
});
