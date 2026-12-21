// Unit tests for the build's tool list and specifier rewriting, which loads source by its real api/ path
// and emits the in-tool copy. Biome-backed build tests live in tests/integrations/scripts/build.test.mts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../tests/support/temp.mts';
import { BuildError, buildable, reachable, readTools, rewriteSpecifiers } from './build.mts';
import { loadModules } from './modules/manifest.mts';
import { manifest, tree } from './modules/test-fixtures.mts';

const repo = join(import.meta.dirname, '..');

function throwsBuild(fn: () => unknown, ...parts: string[]): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof BuildError, `expected BuildError, got ${String(err)}`);
    for (const part of parts) assert.ok(err.message.includes(part), `message lacks ${part}: ${err.message}`);
    return true;
  });
}

const COPY = ['hook-runtime/api/lib/config.mts', 'telemetry/api/lib/telemetry.mts'];
const telemetry = manifest('telemetry', { layer: 'foundation' });
const hookRuntime = manifest('hook-runtime', { layer: 'foundation', uses: ['telemetry'] });
const commits = (tools: unknown, uses = ['hook-runtime']) => manifest('commits', { uses, tools });
const files = {
  'modules/hook-runtime/api/lib/config.mts': 'export const c = 1;\n',
  'modules/telemetry/api/lib/telemetry.mts': 'export const t = 1;\n',
  'modules/verify-gate/api/lib/gate.mts': 'export const g = 1;\n',
  'modules/commits/src/commits/cli.mts': 'export {};\n',
  'modules/commits/skills/agent-harness-commits/SKILL.md': '# commits\n',
  'modules/verify-gate/skills/agent-harness-verify-gate/SKILL.md': '# gate\n',
};

async function inTree<T>(mods: unknown[], extra: Record<string, string>, fn: (root: string) => T): Promise<T> {
  const t = await tempDir({ files: { ...tree(mods as never), ...files, ...extra } });
  try {
    return fn(t.dir);
  } finally {
    await t.cleanup();
  }
}

const verifyGate = manifest('verify-gate', { uses: ['hook-runtime', 'telemetry'] });
const base = [telemetry, hookRuntime, verifyGate];

test('readTools maps a tool to its module paths', async () => {
  const tools = await inTree(
    [...base, commits({ commits: { skill: 'agent-harness-commits', copy: COPY } })],
    {},
    readTools,
  );
  assert.deepEqual(tools, [
    {
      module: 'commits',
      tool: 'commits',
      skill: 'agent-harness-commits',
      copy: COPY,
      sourceDir: 'modules/commits/src/commits',
      assetsDir: 'modules/commits/skills/agent-harness-commits/assets/commits',
    },
  ]);
});

test('reachable follows uses transitively', async () => {
  const reached = await inTree([...base, commits({})], {}, (root) => reachable(loadModules(root), 'commits'));
  assert.deepEqual([...reached].sort(), ['commits', 'hook-runtime', 'telemetry']);
});

test('a file reached through a used module is accepted', async () => {
  const tools = await inTree(
    [...base, commits({ commits: { skill: 'agent-harness-commits', copy: COPY } })],
    {},
    readTools,
  );
  assert.equal(tools.length, 1);
});

test('a file from a module not reached', async () => {
  const mods = [
    ...base,
    commits({ commits: { skill: 'agent-harness-commits', copy: ['verify-gate/api/lib/gate.mts'] } }),
  ];
  await inTree(mods, {}, (root) => throwsBuild(() => readTools(root), 'verify-gate/api/lib/gate.mts', 'commits'));
});

test('a missing file', async () => {
  const mods = [
    ...base,
    commits({ commits: { skill: 'agent-harness-commits', copy: ['hook-runtime/api/lib/absent.mts'] } }),
  ];
  await inTree(mods, {}, (root) =>
    throwsBuild(() => readTools(root), 'hook-runtime/api/lib/absent.mts', 'modules/hook-runtime/api/lib/absent.mts'),
  );
});

test('a tool names a skill of another module', async () => {
  const mods = [...base, commits({ commits: { skill: 'agent-harness-verify-gate', copy: [] } })];
  await inTree(mods, {}, (root) => throwsBuild(() => readTools(root), 'commits', 'agent-harness-verify-gate'));
});

test('an unlisted tool folder', async () => {
  const mods = [...base, commits({ commits: { skill: 'agent-harness-commits', copy: [] } })];
  await inTree(mods, { 'modules/commits/src/new-tool/a.mts': 'export {};\n' }, (root) =>
    throwsBuild(() => readTools(root), 'modules/commits/src/new-tool is not listed in modules/commits/module.json'),
  );
});

test('a listed tool without its folder', async () => {
  const mods = [
    ...base,
    commits({
      commits: { skill: 'agent-harness-commits', copy: [] },
      gone: { skill: 'agent-harness-commits', copy: [] },
    }),
  ];
  await inTree(mods, {}, (root) => throwsBuild(() => readTools(root), 'modules/commits/src/gone'));
});

test('an invalid manifest fails the build', async () => {
  await inTree(base, { 'modules/commits/module.json': '{' }, (root) =>
    throwsBuild(() => readTools(root), 'modules/commits/module.json'),
  );
});

test('rewrites a nested api import', () => {
  const js = "import { a } from '../../../../hook-runtime/api/lib/state.mts';\n";
  const out = rewriteSpecifiers(js, 'modules/commits/src/commits/lib/x.mts', ['hook-runtime/api/lib/state.mts']);
  assert.ok(out.includes("'./state.mjs'"), out);
});

test('rewrites a top-level api import of the own module', () => {
  const js = "import { c } from '../../api/lib/config.mts';\n";
  const out = rewriteSpecifiers(js, 'modules/hook-runtime/src/hook-runtime/cli.mts', [
    'hook-runtime/api/lib/config.mts',
  ]);
  assert.ok(out.includes("'./lib/config.mjs'"), out);
});

test('an import between copied files of two modules', () => {
  const js = "import { t } from '../../../telemetry/api/lib/telemetry.mts';\n";
  assert.ok(rewriteSpecifiers(js, 'modules/hook-runtime/api/lib/install.mts', COPY).includes("'./telemetry.mjs'"));
});

test('keeps an import between copied files of one module', () => {
  const js = "import { c } from './config.mts';\n";
  assert.ok(rewriteSpecifiers(js, 'modules/hook-runtime/api/lib/install.mts').includes("'./config.mjs'"));
});

test('fails on an unlisted api import', () => {
  const js = "import { o } from '../../../../hook-runtime/api/lib/other.mts';\n";
  throwsBuild(
    () => rewriteSpecifiers(js, 'modules/commits/src/commits/lib/x.mts'),
    'modules/commits/src/commits/lib/x.mts',
    '../../../../hook-runtime/api/lib/other.mts',
    'hook-runtime/api/lib/other.mts',
  );
});

test('does not emit a colocated test', () => {
  assert.equal(buildable('lib/a.test.mts', 'modules/m/src/t1/lib/a.test.mts'), false);
});

test('does not emit an api test', () => {
  assert.equal(buildable('lib/a.test.mts', 'modules/m/api/lib/a.test.mts'), false);
});

test('rootDirs is gone, src/build.json is gone and every copied file exists', () => {
  const tsconfig = JSON.parse(readFileSync(join(repo, 'tsconfig.json'), 'utf8'));
  assert.equal(tsconfig.compilerOptions.rootDirs, undefined);
  assert.ok(readTools(repo).length >= 6);
});
