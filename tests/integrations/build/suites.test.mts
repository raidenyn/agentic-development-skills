// Every `--test` glob in package.json matches at least one file: node --test exits 0 when a glob
// matches nothing, which would silently drop a suite.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
