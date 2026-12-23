// Unit tests for the build's tool list and specifier rewriting, which loads source by its real api/ path
// and emits the in-tool copy. Biome-backed build tests live in tests/integrations/scripts/build.test.mts.
import assert from 'node:assert/strict';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../tests/support/temp.mts';
import {
  BuildError,
  buildable,
  collectRules,
  main,
  outputSources,
  reachable,
  readTools,
  rewriteSpecifiers,
} from './build.mts';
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
      assetsDir: 'dist/skills/agent-harness-commits/assets/commits',
      plugin: false,
    },
  ]);
});

const toolJson = (rest: object) => ({
  'modules/commits/src/commits/tool.json': JSON.stringify({ name: 'commits', version: '1.0.0', ...rest }),
});
const oneTool = [...base, commits({ commits: { skill: 'agent-harness-commits', copy: [] } })];

test('a plug-in tool is marked, a tool without the key is not', async () => {
  const marked = await inTree(oneTool, toolJson({ plugin: 1 }), readTools);
  assert.equal(marked[0]?.plugin, true);
  const plain = await inTree(oneTool, toolJson({ handler: false }), readTools);
  assert.equal(plain[0]?.plugin, false);
});

for (const [name, rest] of Object.entries({
  zero: { plugin: 0 },
  fraction: { plugin: 1.5 },
  text: { plugin: '1' },
  boolean: { plugin: true },
  'with a handler': { plugin: 1, handler: true },
})) {
  test(`a bad plugin key fails the build naming the tool: ${name}`, async () => {
    await inTree(oneTool, toolJson(rest), (root) => throwsBuild(() => readTools(root), 'tool commits'));
    const skipped = await inTree(oneTool, toolJson(rest), (root) => readTools(root, true));
    assert.deepEqual(skipped, []);
  });
}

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

test('a tool ships from a skill of a module that uses it', async () => {
  const tools = await inTree(
    [
      ...base,
      commits({ commits: { skill: 'harness-setup', copy: [] } }),
      manifest('onboarding', { uses: ['commits'] }),
    ],
    { 'modules/onboarding/skills/harness-setup/SKILL.md': '# setup\n' },
    readTools,
  );
  assert.equal(tools[0]!.assetsDir, 'dist/skills/harness-setup/assets/commits');
});

test("a module that reaches the tool's module only indirectly cannot ship it", async () => {
  const mods = [
    ...base,
    commits({ commits: { skill: 'harness-setup', copy: [] } }),
    manifest('planning', { uses: ['commits'] }),
    manifest('onboarding', { uses: ['planning'] }),
  ];
  await inTree(mods, { 'modules/onboarding/skills/harness-setup/SKILL.md': '# setup\n' }, (root) =>
    throwsBuild(() => readTools(root), 'commits', 'harness-setup'),
  );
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

const commitsTool = (copy: string[] = COPY) => commits({ commits: { skill: 'agent-harness-commits', copy } });
const SKILL = 'dist/skills/agent-harness-commits';
const SKILL_SRC = 'modules/commits/skills/agent-harness-commits';
const sourcesIn = (extra: Record<string, string>, copy?: string[], opts?: { tolerant?: boolean }) =>
  inTree([...base, commitsTool(copy)], extra, (root) => outputSources(root, opts));

test('outputSources maps a tool file to its source', async () => {
  const map = await sourcesIn({ 'modules/commits/src/commits/tool.json': '{}' });
  assert.equal(map.get(`${SKILL}/assets/commits/cli.mjs`), 'modules/commits/src/commits/cli.mts');
  assert.equal(map.get(`${SKILL}/assets/commits/tool.json`), 'modules/commits/src/commits/tool.json');
});

test('outputSources maps a copied api file to the api source', async () => {
  const map = await sourcesIn({});
  assert.equal(map.get(`${SKILL}/assets/commits/lib/config.mjs`), 'modules/hook-runtime/api/lib/config.mts');
  assert.equal(map.get(`${SKILL}/assets/commits/lib/telemetry.mjs`), 'modules/telemetry/api/lib/telemetry.mts');
});

test('outputSources maps skill files to themselves under dist/skills', async () => {
  const map = await sourcesIn({ 'modules/commits/skills/agent-harness-commits/references/a.md': 'a\n' });
  assert.equal(map.get(`${SKILL}/SKILL.md`), `${SKILL_SRC}/SKILL.md`);
  assert.equal(map.get(`${SKILL}/references/a.md`), `${SKILL_SRC}/references/a.md`);
});

test('outputSources leaves out dotfiles, tests and type files', async () => {
  const map = await sourcesIn({
    'modules/commits/src/commits/.hidden.mts': 'export {};\n',
    'modules/commits/src/commits/cli.test.mts': 'export {};\n',
    'modules/commits/src/commits/t.types.mts': 'export {};\n',
    'modules/commits/skills/agent-harness-commits/.DS_Store': 'x',
    'modules/commits/skills/agent-harness-commits/references/a.test.mts': 'export {};\n',
    'modules/commits/skills/agent-harness-commits/references/a.types.mts': 'export {};\n',
  });
  const keys = [...map.keys()];
  assert.ok(!keys.some((k) => /\.hidden|\.test\.|\.types\.|DS_Store/.test(k)), keys.join('\n'));
});

test('outputSources has a skill without a tool and no key under modules/', async () => {
  const map = await sourcesIn({});
  assert.equal(
    map.get('dist/skills/agent-harness-verify-gate/SKILL.md'),
    'modules/verify-gate/skills/agent-harness-verify-gate/SKILL.md',
  );
  assert.ok([...map.keys()].every((k) => k.startsWith('dist/skills/')));
});

test('outputSources throws on a missing copy entry and skips it when tolerant', async () => {
  const copy = [...COPY, 'hook-runtime/api/lib/absent.mts'];
  await inTree([...base, commitsTool(copy)], {}, (root) => throwsBuild(() => outputSources(root), 'absent.mts'));
  const map = await sourcesIn({}, copy, { tolerant: true });
  assert.equal(map.get(`${SKILL}/assets/commits/lib/config.mjs`), 'modules/hook-runtime/api/lib/config.mts');
  assert.equal(map.get(`${SKILL}/SKILL.md`), `${SKILL_SRC}/SKILL.md`);
});

test('outputSources skips a tool it cannot resolve when tolerant', async () => {
  const mods = [...base, commits({ gone: { skill: 'agent-harness-commits', copy: [] } })];
  await inTree(mods, {}, (root) => {
    throwsBuild(() => outputSources(root), 'is not listed');
    assert.equal(outputSources(root, { tolerant: true }).get(`${SKILL}/SKILL.md`), `${SKILL_SRC}/SKILL.md`);
  });
});

test('outputSources, when tolerant, keeps the first of two sources and the tool file over a skill file', async () => {
  const twice = {
    'modules/commits/src/commits/lib/config.mts': 'export const own = 1;\n',
    [`${SKILL_SRC}/assets/commits/cli.mjs`]: 'export {};\n',
  };
  await assert.rejects(sourcesIn(twice), BuildError);
  const map = await sourcesIn(twice, COPY, { tolerant: true });
  assert.equal(map.get(`${SKILL}/assets/commits/cli.mjs`), 'modules/commits/src/commits/cli.mts');
  assert.equal(map.get(`${SKILL}/SKILL.md`), `${SKILL_SRC}/SKILL.md`);
});

test('outputSources, when tolerant, skips a skill file inside a tool folder', async () => {
  const inside = { [`${SKILL_SRC}/assets/commits/cli.mjs`]: 'export {};\n' };
  await assert.rejects(sourcesIn(inside), /sits where the build writes a tool/);
  const map = await sourcesIn(inside, COPY, { tolerant: true });
  assert.equal(map.get(`${SKILL}/assets/commits/cli.mjs`), 'modules/commits/src/commits/cli.mts');
});

test('main rejects --check', (t) => {
  const errors: string[] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => errors.push(args.join(' ')));
  assert.equal(main(['--check'], repo), 2);
  assert.ok(
    errors.some((e) => e.includes('--check was removed: run node scripts/build.mts')),
    errors.join('\n'),
  );
});

const ruleEngine = manifest('rule-engine', { uses: ['hook-runtime'] });
const ruleUser = (name: string, uses = ['rule-engine']) => manifest(name, { uses });
const OUT = (tool: string) => `dist/skills/agent-harness-${tool}/assets/${tool}`;
const plugin = (module: string, tool = module) =>
  ({ module, tool, plugin: true, assetsDir: OUT(tool) }) as unknown as Parameters<typeof collectRules>[2][number];
const rulesIn = (
  mods: unknown[],
  tools: ReturnType<typeof plugin>[],
  extra: Record<string, string>,
  opts?: { tolerant?: boolean },
) =>
  inTree([telemetry, hookRuntime, ruleEngine, ...mods], extra, (root) =>
    collectRules(root, loadModules(root), tools, opts?.tolerant === true),
  );
const rule = (tool: string, name: string) => `${OUT(tool)}/rules/${name}`;

test('collectRules maps each rule into the plug-in tool of its own module', async () => {
  const map = await rulesIn(
    [ruleUser('commits'), ruleUser('planning')],
    [plugin('commits'), plugin('planning', 'guards')],
    {
      'modules/commits/rules/a.md': 'a\n',
      'modules/planning/rules/b-1.md': 'b\n',
    },
  );
  assert.equal(map.get(rule('commits', 'a.md')), 'modules/commits/rules/a.md');
  assert.equal(map.get(rule('guards', 'b-1.md')), 'modules/planning/rules/b-1.md');
  assert.equal(map.size, 2);
});

test('collectRules reaches rule-engine through uses transitively', async () => {
  const map = await rulesIn([ruleUser('planning'), ruleUser('commits', ['planning'])], [plugin('commits')], {
    'modules/commits/rules/a.md': 'a\n',
  });
  assert.equal(map.get(rule('commits', 'a.md')), 'modules/commits/rules/a.md');
});

test('a rule of a module without one plug-in tool fails and names the file', async () => {
  const extra = { 'modules/commits/rules/a.md': 'a\n' };
  const mods = [telemetry, hookRuntime, ruleEngine, ruleUser('commits')];
  for (const [tools, why] of [
    [[], 'no plug-in tool'],
    [[plugin('commits'), plugin('commits', 'other')], 'more than one plug-in tool'],
  ] as const) {
    await inTree(mods, extra, (root) => {
      throwsBuild(() => collectRules(root, loadModules(root), [...tools]), 'modules/commits/rules/a.md', why);
      assert.deepEqual([...collectRules(root, loadModules(root), [...tools], true)], []);
    });
  }
});

test('collectRules throws for a module that does not reach rule-engine', async () => {
  await inTree(
    [telemetry, hookRuntime, ruleEngine, ruleUser('commits', ['telemetry'])],
    { 'modules/commits/rules/a.md': 'a\n' },
    (root) =>
      throwsBuild(
        () => collectRules(root, loadModules(root), [plugin('commits')]),
        'modules/commits/rules/a.md',
        'rule-engine',
      ),
  );
});

test('collectRules throws when two modules ship the same rule name', async () => {
  const mods = [ruleUser('commits'), ruleUser('planning')];
  await inTree(
    [telemetry, hookRuntime, ruleEngine, ...mods],
    { 'modules/commits/rules/a.md': '1\n', 'modules/planning/rules/a.md': '2\n' },
    (root) =>
      throwsBuild(
        () => collectRules(root, loadModules(root), [plugin('commits'), plugin('planning')]),
        'modules/commits/rules/a.md',
        'modules/planning/rules/a.md',
      ),
  );
});

test('collectRules throws on a bad name, a non-markdown file and a symlink', async () => {
  const mods = [telemetry, hookRuntime, ruleEngine, ruleUser('commits')];
  const tools = [plugin('commits')];
  for (const file of ['Bad_Name.md', 'note.txt', '.gitkeep']) {
    await inTree(mods, { [`modules/commits/rules/${file}`]: 'x\n' }, (root) =>
      throwsBuild(() => collectRules(root, loadModules(root), tools), `modules/commits/rules/${file}`),
    );
  }
  await inTree(mods, { 'modules/commits/rules/real.md': 'x\n' }, (root) => {
    symlinkSync('real.md', join(root, 'modules/commits/rules/link.md'));
    throwsBuild(() => collectRules(root, loadModules(root), tools), 'modules/commits/rules/link.md');
  });
});

test('collectRules skips what would throw when tolerant', async () => {
  const map = await rulesIn(
    [ruleUser('commits')],
    [plugin('commits')],
    { 'modules/commits/rules/ok.md': 'x\n', 'modules/commits/rules/Bad_Name.md': 'x\n' },
    { tolerant: true },
  );
  assert.deepEqual([...map.keys()], [rule('commits', 'ok.md')]);
});

test('collectRules, when tolerant, keeps the first of a duplicate, skips a symlink and an unreachable module', async () => {
  const mods = [
    telemetry,
    hookRuntime,
    ruleEngine,
    ruleUser('commits'),
    ruleUser('planning'),
    ruleUser('stray', ['telemetry']),
  ];
  const extra = {
    'modules/commits/rules/a.md': '1\n',
    'modules/planning/rules/a.md': '2\n',
    'modules/commits/rules/real.md': 'x\n',
    'modules/stray/rules/s.md': 's\n',
  };
  await inTree(mods, extra, (root) => {
    symlinkSync('real.md', join(root, 'modules/commits/rules/link.md'));
    const tools = [plugin('commits'), plugin('planning'), plugin('stray')];
    const map = collectRules(root, loadModules(root), tools, true);
    assert.deepEqual([...map].sort(), [
      [rule('commits', 'a.md'), 'modules/commits/rules/a.md'],
      [rule('commits', 'real.md'), 'modules/commits/rules/real.md'],
    ]);
  });
});

test('outputSources includes rules and does not crash on a bad one when tolerant', async () => {
  const mods = [
    telemetry,
    hookRuntime,
    ruleEngine,
    manifest('commits', { uses: ['rule-engine'], tools: { commits: { skill: 'agent-harness-commits', copy: COPY } } }),
  ];
  const extra = {
    'modules/commits/src/commits/tool.json': '{ "name": "commits", "version": "1.0.0", "plugin": 1 }',
    'modules/commits/rules/ok.md': 'x\n',
    'modules/commits/rules/Bad_Name.md': 'x\n',
  };
  await inTree(mods, extra, (root) => {
    assert.equal(
      outputSources(root, { tolerant: true }).get('dist/skills/agent-harness-commits/assets/commits/rules/ok.md'),
      'modules/commits/rules/ok.md',
    );
    throwsBuild(() => outputSources(root), 'Bad_Name.md');
  });
});
