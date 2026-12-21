// Unit tests for the import rule: which specifiers are read, and which imports cross a boundary.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import { checkImports, specifiers } from './imports.mts';
import { loadModules } from './manifest.mts';
import { type Json, manifest, tree } from './test-fixtures.mts';

test('specifiers: static, type, re-export and literal dynamic imports', () => {
  const src = [
    "import { a } from './a.mts';",
    "import type { B } from '../b.mts';",
    "export { c } from './c.mts';",
    "export * from './d.mts';",
    "import './side.mts';",
    "const e = await import('./e.mts');",
    'const f = await import(pathToFileURL(x).href);',
    "import raw from './g.mts?raw';",
    "import h from './h.mts#frag';",
    "// import { z } from './comment.mts';",
    'const s = \'import { q } from "./not-real.mts"\';',
  ].join('\n');
  assert.deepEqual(specifiers(src), [
    './a.mts',
    '../b.mts',
    './c.mts',
    './d.mts',
    './side.mts',
    './e.mts',
    './g.mts',
    './h.mts',
  ]);
});

test('specifiers: a multi-line import', () => {
  assert.deepEqual(specifiers("import {\n  a,\n  b,\n} from '../x.mts';\n"), ['../x.mts']);
});

const hookRuntime = manifest('hook-runtime', {
  layer: 'foundation',
  offers: { api: ['lib/install.mts', 'lib/handler.types.mts'], contracts: [], extensionPoints: [] },
});
const verifyGate = manifest('verify-gate', { uses: ['hook-runtime'] });
const commits = manifest('commits', { uses: ['hook-runtime'] });
const execution = manifest('execution');
const base: Json[] = [hookRuntime, verifyGate, commits, execution];

const support: Record<string, string> = {
  'modules/hook-runtime/api/lib/install.mts': 'export const x = 1;\n',
  'modules/hook-runtime/api/lib/handler.types.mts': 'export type T = 1;\n',
  'modules/hook-runtime/api/lib/lock.types.mts': 'export type L = 1;\n',
  'modules/hook-runtime/src/hook-runtime/lib/runtime.mts': 'export const r = 1;\n',
  'modules/verify-gate/api/lib/gate.mts': 'export const g = 1;\n',
  'tests/support/temp.mts': 'export const t = 1;\n',
  'scripts/build.mts': 'export const b = 1;\n',
};

async function findings(file: string, source: string, extra: Record<string, string> = {}) {
  const t = await tempDir({ files: { ...tree(base), ...support, ...extra, [file]: source } });
  try {
    return checkImports(loadModules(t.dir));
  } finally {
    await t.cleanup();
  }
}

test('an offered api file of a used module passes', async () => {
  const found = await findings(
    'modules/commits/src/commits/cli.mts',
    "import { x } from '../../../hook-runtime/api/lib/install.mts';\nimport type { T } from '../../../hook-runtime/api/lib/handler.types.mts';\n",
  );
  assert.deepEqual(found, []);
});

test('an undeclared use', async () => {
  const found = await findings(
    'modules/commits/src/commits/cli.mts',
    "import { g } from '../../../verify-gate/api/lib/gate.mts';\n",
  );
  assert.deepEqual(found, [
    {
      rule: 'import',
      file: 'modules/commits/src/commits/cli.mts',
      target: 'modules/verify-gate/api/lib/gate.mts',
      module: 'verify-gate',
    },
  ]);
});

test('two imports into one undeclared module are two findings', async () => {
  const found = await findings(
    'modules/execution/src/conductor/cli.mts',
    "import { x } from '../../../hook-runtime/api/lib/install.mts';\nimport type { T } from '../../../hook-runtime/api/lib/handler.types.mts';\n",
  );
  assert.deepEqual(
    found.map((f) => f.target),
    ['modules/hook-runtime/api/lib/install.mts', 'modules/hook-runtime/api/lib/handler.types.mts'],
  );
});

test('past the public entry', async () => {
  const found = await findings(
    'modules/verify-gate/src/verify-gate/cli.mts',
    "import { r } from '../../../hook-runtime/src/hook-runtime/lib/runtime.mts';\n",
  );
  assert.deepEqual(found, [
    {
      rule: 'api',
      file: 'modules/verify-gate/src/verify-gate/cli.mts',
      target: 'modules/hook-runtime/src/hook-runtime/lib/runtime.mts',
      module: 'hook-runtime',
    },
  ]);
});

test('an api file not offered', async () => {
  const found = await findings(
    'modules/verify-gate/src/verify-gate/cli.mts',
    "import type { L } from '../../../hook-runtime/api/lib/lock.types.mts';\n",
  );
  assert.equal(found[0]?.rule, 'api');
  assert.equal(found[0]?.target, 'modules/hook-runtime/api/lib/lock.types.mts');
});

test('a re-export of private code', async () => {
  const found = await findings(
    'modules/verify-gate/src/verify-gate/cli.mts',
    "export { r } from '../../../hook-runtime/src/hook-runtime/lib/runtime.mts';\n",
  );
  assert.equal(found[0]?.rule, 'api');
});

test('a literal dynamic import', async () => {
  const found = await findings(
    'modules/commits/src/commits/cli.mts',
    "const m = await import('../../../verify-gate/api/lib/gate.mts');\n",
  );
  assert.equal(found[0]?.module, 'verify-gate');
});

test('a computed load of a built asset', async () => {
  const found = await findings(
    'modules/verify-gate/tests/integration/hosts.test.mts',
    "const m = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'opencode-adapter.mjs')).href);\n",
  );
  assert.deepEqual(found, []);
});

test('a test helper', async () => {
  const found = await findings(
    'modules/commits/src/commits/cli.test.mts',
    "import { t } from '../../../../tests/support/temp.mts';\n",
  );
  assert.deepEqual(found, []);
});

test("a module's helper uses a shared helper", async () => {
  const found = await findings(
    'modules/execution/tests/support/doc-fence.mts',
    "import { t } from '../../../../tests/support/temp.mts';\n",
  );
  assert.deepEqual(found, []);
});

test('source importing a shared test helper', async () => {
  const found = await findings(
    'modules/commits/src/commits/cli.mts',
    "import { t } from '../../../../tests/support/temp.mts';\n",
  );
  assert.deepEqual(found, [
    {
      rule: 'import',
      file: 'modules/commits/src/commits/cli.mts',
      target: 'tests/support/temp.mts',
      module: 'tests/support',
    },
  ]);
});

test('an import into scripts/', async () => {
  const found = await findings(
    'modules/commits/src/commits/cli.test.mts',
    "import { b } from '../../../../scripts/build.mts';\n",
  );
  assert.equal(found[0]?.module, 'scripts');
});

test('a ./-prefixed specifier resolves like the plain form, and own-module imports pass', async () => {
  const found = await findings(
    'modules/hook-runtime/src/hook-runtime/cli.mts',
    "import { r } from './lib/runtime.mts';\nimport { x } from '../../api/lib/install.mts';\n",
  );
  assert.deepEqual(found, []);
});

test('a backslash specifier is ignored without an error', async () => {
  const found = await findings('modules/commits/src/commits/cli.mts', "import { g } from '..\\\\x.mts';\n");
  assert.deepEqual(found, []);
});

test('a package import is ignored', async () => {
  const found = await findings('modules/commits/src/commits/cli.mts', "import { readFileSync } from 'node:fs';\n");
  assert.deepEqual(found, []);
});
