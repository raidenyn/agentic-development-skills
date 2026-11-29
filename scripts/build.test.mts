// Unit tests for the build's specifier rewriting, which loads source by its real shared path and
// emits the in-tool copy. Biome-backed build tests live in tests/integrations/scripts/build.test.mts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BuildError, buildable, rewriteSpecifiers } from './build.mts';

const repo = join(import.meta.dirname, '..');

function throwsBuild(fn: () => unknown, ...parts: string[]): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof BuildError, `expected BuildError, got ${String(err)}`);
    for (const part of parts) assert.ok(err.message.includes(part), `message lacks ${part}: ${err.message}`);
    return true;
  });
}

test('rewrites a nested shared import', () => {
  const js = "import { a } from '../../shared/lib/state.mts';\n";
  assert.ok(rewriteSpecifiers(js, 'src/t1/lib/x.mts', ['lib/state.mts']).includes("'./state.mjs'"));
});

test('rewrites a top-level shared import', () => {
  const js = "import { c } from '../shared/lib/config.mts';\n";
  assert.ok(rewriteSpecifiers(js, 'src/t1/cli.mts', ['lib/config.mts']).includes("'./lib/config.mjs'"));
});

test('keeps a shared-to-shared import', () => {
  const js = "import { c } from './config.mts';\n";
  assert.ok(rewriteSpecifiers(js, 'src/shared/lib/install.mts').includes("'./config.mjs'"));
});

test('fails on an unlisted shared import', () => {
  const js = "import { o } from '../../shared/lib/other.mts';\n";
  throwsBuild(
    () => rewriteSpecifiers(js, 'src/t1/lib/x.mts'),
    'src/t1/lib/x.mts',
    '../../shared/lib/other.mts',
    'lib/other.mts',
  );
});

test('does not emit a colocated test', () => {
  assert.equal(buildable('lib/a.test.mts', 'src/t1/lib/a.test.mts'), false);
});

test('does not emit a shared test', () => {
  assert.equal(buildable('lib/a.test.mts', 'src/shared/lib/a.test.mts'), false);
});

test('rootDirs is gone and every shared file exists', () => {
  const tsconfig = JSON.parse(readFileSync(join(repo, 'tsconfig.json'), 'utf8'));
  assert.equal(tsconfig.compilerOptions.rootDirs, undefined);
  const manifest = JSON.parse(readFileSync(join(repo, 'src', 'build.json'), 'utf8')) as {
    tools: Record<string, { shared: string[] }>;
  };
  for (const entry of Object.values(manifest.tools)) {
    for (const rel of entry.shared) assert.ok(existsSync(join(repo, 'src', 'shared', rel)), rel);
  }
});
