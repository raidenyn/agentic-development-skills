// Unit tests for the changed-file planner: which checks and which tests a set of changed
// paths selects. The planner only reads the file system; no outside program starts here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { after } from 'node:test';

import {
  BIOME,
  BUILD,
  CONTRACT_CHECK,
  editChecks,
  INSTALL_CHECKS,
  LINT,
  LINT_PATHS,
  MODULES_CHECK,
  POINTERS,
  planChecks,
  runtimeEdges,
  selectsModulesCheck,
  TYPECHECK,
  VALIDATE,
} from './affected.mts';
import { loadModules } from './modules/manifest.mts';

// Two fixture repositories: `root` for most cases, `root2` for the commits, shipped-rule and module-chain
// cases. Neither has a dist/ folder unless a test writes a stale one, and none reads the real dist/.
const root = await mkdtemp(join(tmpdir(), 'affected-'));
const root2 = await mkdtemp(join(tmpdir(), 'affected-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(root2, { recursive: true, force: true });
});

async function putIn(dir: string, relPath: string, text: string): Promise<void> {
  await mkdir(dirname(join(dir, relPath)), { recursive: true });
  await writeFile(join(dir, relPath), text);
}

const put = (relPath: string, text: string): Promise<void> => putIn(root, relPath, text);

const GENERATED = (source: string) => `// Generated from ${source} by scripts/build.mts. Do not edit.\n`;
const DOLLAR = '$';

/** A valid module.json with these uses and tools. */
const manifest = (name: string, uses: string[], tools: Record<string, { skill: string; copy: string[] }>): string =>
  `${JSON.stringify({
    name,
    description: 'x',
    layer: 'checks',
    uses,
    external: [],
    offers: { api: [], contracts: [], extensionPoints: [] },
    specs: [],
    tools,
    misplaced: [],
  })}\n`;
const M_MANIFEST = (copy: string[]) => manifest('m', [], { tool: { skill: 's', copy } });

const fixture: Record<string, string> = {
  'modules/m/module.json': M_MANIFEST(['m/api/lib/shared.mts']),
  'modules/m/src/tool/tool.json': '{"name":"tool","version":"1.0.0"}\n',
  'modules/m/src/tool/lib/deep.mts': 'export const deep = 1;\n',
  'modules/n/module.json': manifest('n', ['m'], { ntool: { skill: 'ns', copy: ['m/api/lib/shared.mts'] } }),
  'modules/n/src/ntool/cli.mts': 'export const cli = 1;\n',
  'modules/n/skills/ns/SKILL.md': '---\nname: ns\n---\n',
  'modules/n/tests/integration/n.test.mts': 'installTool({ sourceDir: ASSETS.ntool });\n',
  'modules/m/tests/integration/deep.test.mts': "const D = join(ASSETS.tool, 'lib', 'deep.mjs');\n",
  'modules/m/src/tool/a.mts': 'export const a = 1;\n',
  'modules/m/src/tool/a.test.mts':
    "import test from 'node:test';\nimport { a } from './a.mts';\ntest('a', () => {});\n",
  'modules/m/src/tool/b.mts': 'export const b = 1;\n',
  'modules/m/src/tool/b.test.mts':
    "import test from 'node:test';\nimport { b } from './b.mts';\ntest('b', () => {});\n",
  'modules/m/src/tool/cli.mts': 'export const cli = 1;\n',
  'modules/m/api/lib/shared.mts': 'export const shared = 1;\n',
  'scripts/unit-tests.mts': 'export {};\n',
  'modules/hook-runtime/src/hook-runtime/lib/supervisor.mts': 'export const supervisor = 1;\n',
  'modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts': 'export const worker = 1;\n',
  'modules/hook-runtime/src/hook-runtime/lib/supervisor.test.mts':
    "import { supervisor } from './supervisor.mts';\nexport const x = supervisor;\n",
  'modules/rule-engine/src/rule-engine/handler.mts': 'export default 1;\n',
  'modules/verify-gate/src/verify-gate/handler.mts': 'export default 1;\n',
  'modules/m/skills/s/SKILL.md': '---\nname: s\n---\n',
  'modules/m/skills/s/scripts/x.mjs': 'export {};\n',
  'modules/m/tests/support/helper.mts': "import { b } from '../../src/tool/b.mts';\nexport const helper = b;\n",
  'modules/m/tests/support/fixtures/x.json': '{}\n',
  'modules/m/tests/integration/a.test.mts': "const A = join(ASSETS.tool, 'a.mjs');\n",
  'modules/m/tests/integration/b.test.mts': "const B = join(ASSETS.tool, 'b.mjs');\n",
  'modules/m/tests/integration/cli.test.mts': "const CLI = join(ASSETS.tool, 'cli.mjs');\n",
  'modules/m/tests/integration/install.test.mts': 'installTool({ sourceDir: ASSETS.tool });\n',
  'modules/m/tests/integration/helper.test.mts': "import { helper } from '../support/helper.mts';\n",
  'modules/m/tests/integration/template.test.mts': `const body = \`x ${DOLLAR}{JSON.stringify(join(ASSETS.tool, 'a.mjs'))}\`;\n`,
  'modules/m/tests/unit/demo.test.mts': "import { test } from 'node:test';\n",
  'tests/integrations/scripts/build.test.mts': '// integration build test\n',
  'tests/integrations/scripts/verify.test.mts': '// spawned verify test\n',
  'tests/integrations/build/no-tests-shipped.test.mts': '// no tests shipped test\n',
  'tests/integrations/build/vendored.test.mts': '// vendored test\n',
  'tests/integrations/build/x.test.mts': '// build output test\n',
  'tests/support/unit-preload.mts':
    "import { helper } from './preload-helper.mts';\nimport './isolate-home.mts';\nexport const preload = helper;\n",
  'tests/support/isolate-home.mts': 'export const preload = 1;\n',
  'tests/support/preload-helper.mts': 'export const helper = 1;\n',
  'tests/support/source-tool.mts': 'export const sourceTool = 1;\n',
  'tests/support/source-tool.test.mts':
    "import { sourceTool } from './source-tool.mts';\nexport const x = sourceTool;\n",
  'scripts/affected.mts': 'export const affected = 1;\n',
  'scripts/affected.test.mts': "import { affected } from './affected.mts';\nexport const x = affected;\n",
  'scripts/verify.mts': "import { affected } from './affected.mts';\nexport const verify = affected;\n",
  'scripts/build.mts': 'export const build = 1;\n',
  'scripts/build.test.mts': "import { build } from './build.mts';\nexport const x = build;\n",
  'scripts/harness-contract.mts': 'export const contract = 1;\n',
  'tests/unit/harness-contract.test.mts': 'export const x = 1;\n',
  'contracts/harness-events/contract.json': '{"eventVersion":1}\n',
  'contracts/harness-events/README.md': '# contract\n',
  'scripts/skills.mts': "import { pages } from './skills/pages.mts';\nexport const skills = pages;\n",
  'scripts/skills.test.mts': "import { skills } from './skills.mts';\nexport const y = skills;\n",
  'scripts/skills/pages.mts': 'export const pages = 1;\n',
  'scripts/skills/pages.test.mts': "import { pages } from './pages.mts';\nexport const x = pages;\n",
  'tests/integrations/scripts/skills.test.mts': '// skills integration test\n',
  'README.md': '# readme\n',
  'AGENTS.md': '# agents\n',
  'docs/CLAUDE.md': '@../AGENTS.md\n',
  '.agents/rules/repo-x.md': '# rule\n',
  'openspec/specs/x/spec.md': '# spec\n',
};

for (const [relPath, text] of Object.entries(fixture)) await put(relPath, text);

const UNIT = (files: string[]): string[] => ['node', 'scripts/unit-tests.mts', ...files];
const INTEGRATION = (files: string[]): string[] => [
  'node',
  '--disable-warning=ExperimentalWarning',
  '--import',
  './tests/support/isolate-home.mts',
  '--test',
  ...files,
];
const BUILD_GUARDS = ['tests/integrations/build/no-tests-shipped.test.mts'];
// Every integration test that loads the tool of module m.
const M_TOOL_TESTS = [
  'modules/m/tests/integration/a.test.mts',
  'modules/m/tests/integration/b.test.mts',
  'modules/m/tests/integration/cli.test.mts',
  'modules/m/tests/integration/deep.test.mts',
  'modules/m/tests/integration/install.test.mts',
  'modules/m/tests/integration/template.test.mts',
];
const ALL_UNIT = [
  'modules/hook-runtime/src/hook-runtime/lib/supervisor.test.mts',
  'modules/m/src/tool/a.test.mts',
  'modules/m/src/tool/b.test.mts',
  'modules/m/tests/unit/demo.test.mts',
  'scripts/affected.test.mts',
  'scripts/build.test.mts',
  'scripts/skills.test.mts',
  'scripts/skills/pages.test.mts',
  'tests/support/source-tool.test.mts',
  'tests/unit/harness-contract.test.mts',
];
const ALL_INTEGRATION = [
  'modules/m/tests/integration/a.test.mts',
  'modules/m/tests/integration/b.test.mts',
  'modules/m/tests/integration/cli.test.mts',
  'modules/m/tests/integration/deep.test.mts',
  'modules/m/tests/integration/helper.test.mts',
  'modules/m/tests/integration/install.test.mts',
  'modules/m/tests/integration/template.test.mts',
  'modules/n/tests/integration/n.test.mts',
  'tests/integrations/build/no-tests-shipped.test.mts',
  'tests/integrations/build/vendored.test.mts',
  'tests/integrations/build/x.test.mts',
  'tests/integrations/scripts/build.test.mts',
  'tests/integrations/scripts/skills.test.mts',
  'tests/integrations/scripts/verify.test.mts',
];

const hasCheck = (plan: string[][] | null, argv: string[]): boolean =>
  (plan ?? []).some((check) => check.join(' ') === argv.join(' '));
const hasTest = (plan: string[][] | null): boolean =>
  (plan ?? []).some((argv) => argv.includes('--test') || argv[1] === 'scripts/unit-tests.mts');

test('README.md selects the lint alone, and skill docs or AGENTS.md select the doc checks', () => {
  assert.deepEqual(planChecks(['README.md'], 'full', root), [[BIOME, 'check', 'README.md']]);
  assert.deepEqual(planChecks(['openspec/specs/x/spec.md'], 'full', root), [MODULES_CHECK]);
  assert.deepEqual(planChecks(['modules/m/skills/s/SKILL.md'], 'full', root), [
    VALIDATE,
    [BIOME, 'check', 'modules/m/skills/s/SKILL.md'],
    MODULES_CHECK,
  ]);
  assert.deepEqual(planChecks(['AGENTS.md'], 'full', root), [POINTERS, LINT]);
});

test('an instruction path selects the instruction-file lint and no test', () => {
  assert.deepEqual(planChecks(['AGENTS.md'], 'edit', root), [POINTERS, LINT]);
  for (const file of ['docs/CLAUDE.md', '.agents/rules/repo-x.md'])
    assert.deepEqual(planChecks([file], 'full', root), [LINT], file);
  for (const file of ['docs/CLAUDE.local.md', '.claude/rules/repo-x.md'])
    assert.deepEqual(planChecks([file], 'edit', root), [LINT], file);
  assert.deepEqual(planChecks(['modules/m/AGENTS.md'], 'full', root), [MODULES_CHECK, LINT]);
});

test('the boundary check is selected by module and spec paths', () => {
  for (const file of [
    'modules/rule-engine/src/rule-engine/handler.mts',
    'modules/planning/module.json',
    'modules/repo.json',
    'modules/crossings.json',
    'modules/planning/skills/feature-rfc/SKILL.md',
    'modules/commits/AGENTS.md',
    'openspec/specs/new-capability/spec.md',
    'openspec/specs/code-quality-checks/spec.md',
    'openspec/changes/some-change/specs/new-capability/spec.md',
  ])
    assert.equal(selectsModulesCheck(file), true, file);
  for (const file of [
    'openspec/changes/archive/2026-12-01-old/specs/x/spec.md',
    'openspec/changes/some-change/design.md',
    'openspec/changes/some-change/specs',
    'docs/other.md',
    'README.md',
    'scripts/modules.mts',
    'tests/unit/harness-contract.test.mts',
  ])
    assert.equal(selectsModulesCheck(file), false, file);
});

test('a manifest or the crossings list selects the boundary check', () => {
  assert.deepEqual(planChecks(['modules/repo.json'], 'full', root), [MODULES_CHECK]);
  assert.deepEqual(planChecks(['modules/crossings.json'], 'full', root), [MODULES_CHECK]);
  const plan = planChecks(['modules/m/module.json'], 'full', root);
  assert.ok(hasCheck(plan, MODULES_CHECK));
  assert.ok(hasCheck(plan, BUILD), 'a module manifest lists the tools the build makes');
});

test('a spec path selects the boundary check and no test, whether added, edited or deleted', () => {
  for (const file of [
    'openspec/specs/new-capability/spec.md',
    'openspec/specs/x/spec.md',
    'openspec/changes/some-change/specs/new-capability/spec.md',
  ]) {
    assert.deepEqual(planChecks([file], 'full', root), [MODULES_CHECK], file);
    assert.deepEqual(planChecks([file], 'edit', root), [MODULES_CHECK], file);
  }
});

test('an archived change or a change document outside its specs selects no check', () => {
  assert.deepEqual(planChecks(['openspec/changes/archive/2026-12-01-old/specs/x/spec.md'], 'full', root), []);
  assert.deepEqual(planChecks(['openspec/changes/some-change/design.md'], 'full', root), []);
});

test('an unknown path, a fixture or an empty list falls back to the full checks', () => {
  assert.equal(planChecks(['unknown.xyz'], 'full', root), null);
  assert.equal(planChecks(['tests/support/fixtures/claude/Stop.json'], 'full', root), null);
  assert.equal(planChecks(['modules/m/tests/support/fixtures/x.json'], 'full', root), null);
  assert.equal(planChecks([], 'full', root), null);
});

test('an edited fixture runs no test; a module fixture keeps the boundary check', () => {
  assert.deepEqual(planChecks(['tests/support/fixtures/claude/Stop.json'], 'edit', root), []);
  assert.deepEqual(planChecks(['modules/m/tests/support/fixtures/x.json'], 'edit', root), [MODULES_CHECK]);
});

test('a source selects its own unit test and the tests that load its generated copy', () => {
  assert.deepEqual(planChecks(['modules/m/src/tool/a.mts'], 'full', root), [
    [BIOME, 'check', 'modules/m/src/tool/a.mts'],
    MODULES_CHECK,
    BUILD,
    TYPECHECK,
    UNIT(['modules/m/src/tool/a.test.mts']),
    INTEGRATION([
      'modules/m/tests/integration/a.test.mts',
      'modules/m/tests/integration/cli.test.mts',
      'modules/m/tests/integration/install.test.mts',
      'modules/m/tests/integration/template.test.mts',
      ...BUILD_GUARDS,
    ]),
  ]);
});

test('a module api file is a build input, and selects the tests that load a tool copying it', () => {
  assert.deepEqual(planChecks(['modules/m/api/lib/shared.mts'], 'full', root), [
    [BIOME, 'check', 'modules/m/api/lib/shared.mts'],
    MODULES_CHECK,
    BUILD,
    TYPECHECK,
    INTEGRATION([
      'modules/m/tests/integration/cli.test.mts',
      'modules/m/tests/integration/install.test.mts',
      'modules/n/tests/integration/n.test.mts',
      ...BUILD_GUARDS,
    ]),
  ]);
  assert.ok(hasCheck(editChecks('modules/m/api/lib/shared.mts', root), BUILD));
  assert.ok(hasCheck(editChecks('modules/m/module.json', root), BUILD));
});

test('a module support helper selects the module integration test that imports it', () => {
  const plan = planChecks(['modules/m/tests/support/helper.mts'], 'full', root);
  assert.ok(hasCheck(plan, INTEGRATION(['modules/m/tests/integration/helper.test.mts'])));
});

test('an ASSETS path inside a template interpolation is a dependency', () => {
  const plan = planChecks(['modules/m/src/tool/a.mts'], 'full', root) ?? [];
  assert.ok(plan.some((argv) => argv.includes('modules/m/tests/integration/template.test.mts')));
});

test('a deleted tool source is not linted and selects every test of its module tools', () => {
  assert.deepEqual(planChecks(['modules/m/src/tool/gone.mts'], 'full', root), [
    MODULES_CHECK,
    BUILD,
    TYPECHECK,
    INTEGRATION([...M_TOOL_TESTS, ...BUILD_GUARDS]),
  ]);
  assert.deepEqual(planChecks(['modules/m/src/tool/lib/gone.mts'], 'full', root), [
    MODULES_CHECK,
    BUILD,
    TYPECHECK,
    INTEGRATION([...M_TOOL_TESTS, ...BUILD_GUARDS]),
  ]);
});

test('a deleted script is not linted and plans the type check and no build', () => {
  assert.deepEqual(planChecks(['scripts/skills/gone.mts'], 'full', root), [TYPECHECK]);
});

test('a deleted api file selects the tests of its module and of the modules that use it, copy entry or not', async () => {
  const expected = [
    MODULES_CHECK,
    BUILD,
    TYPECHECK,
    INTEGRATION([...M_TOOL_TESTS, 'modules/n/tests/integration/n.test.mts', ...BUILD_GUARDS]),
  ];
  await put('modules/m/module.json', M_MANIFEST(['m/api/lib/shared.mts', 'm/api/lib/gone.mts']));
  try {
    assert.deepEqual(planChecks(['modules/m/api/lib/gone.mts'], 'full', root), expected, 'copy entry present');
  } finally {
    await put('modules/m/module.json', M_MANIFEST(['m/api/lib/shared.mts']));
  }
  assert.deepEqual(planChecks(['modules/m/api/lib/gone.mts'], 'full', root), expected, 'copy entry removed');
});

test('a source under lib/ selects the test naming its built file and not one naming another', () => {
  const plan = planChecks(['modules/m/src/tool/lib/deep.mts'], 'full', root) ?? [];
  assert.ok(hasTest(plan));
  assert.ok(plan.some((argv) => argv.includes('modules/m/tests/integration/deep.test.mts')));
  assert.ok(!plan.some((argv) => argv.includes('modules/m/tests/integration/b.test.mts')));
});

test('the plan is the same with no dist/ and with a stale one', async () => {
  const paths = ['modules/m/src/tool/lib/deep.mts', 'modules/m/src/tool/a.mts', 'modules/m/api/lib/shared.mts'];
  const before = paths.map((path) => planChecks([path], 'full', root));
  await put('dist/skills/s/assets/tool/lib/deep.mjs', `${GENERATED('modules/m/src/tool/b.mts')}import './a.mjs';\n`);
  await put('dist/skills/s/assets/tool/extra.mjs', `${GENERATED('modules/m/src/tool/a.mts')}\n`);
  await put('dist/skills/old/assets/tool/cli.mjs', `${GENERATED('modules/m/src/tool/cli.mts')}\n`);
  try {
    assert.deepEqual(
      paths.map((path) => planChecks([path], 'full', root)),
      before,
    );
  } finally {
    await rm(join(root, 'dist'), { recursive: true, force: true });
  }
});

test('a whole-tool reference depends on every source of the tool, its tool.json and its copied api files', () => {
  for (const file of [
    'modules/m/src/tool/a.mts',
    'modules/m/src/tool/b.mts',
    'modules/m/src/tool/cli.mts',
    'modules/m/src/tool/lib/deep.mts',
    'modules/m/src/tool/tool.json',
    'modules/m/api/lib/shared.mts',
  ]) {
    const plan = planChecks([file], 'full', root) ?? [];
    assert.ok(
      plan.some((argv) => argv.includes('modules/m/tests/integration/install.test.mts')),
      `${file} does not select the whole-tool test`,
    );
  }
});

test('an edited or listed built file plans only the build', () => {
  for (const file of [
    'dist/skills/s/assets/tool/a.mjs',
    'dist/skills/s/assets/tool/tool.json',
    'dist/skills/s/SKILL.md',
  ]) {
    assert.deepEqual(planChecks([file], 'edit', root), [BUILD], file);
    assert.deepEqual(planChecks([file], 'full', root), [BUILD], file);
  }
});

test('a build input does not select the removed vendored test', () => {
  for (const file of ['modules/m/src/tool/a.mts', 'modules/m/api/lib/shared.mts', 'modules/m/module.json']) {
    const plan = planChecks([file], 'full', root) ?? [];
    assert.ok(!plan.some((argv) => argv.includes('tests/integrations/build/vendored.test.mts')), file);
  }
});

test('a changed script selects the integration test of the script that imports it', () => {
  assert.deepEqual(planChecks(['scripts/affected.mts'], 'full', root), [
    [BIOME, 'check', 'scripts/affected.mts'],
    TYPECHECK,
    UNIT(['scripts/affected.test.mts']),
    INTEGRATION(['tests/integrations/scripts/verify.test.mts']),
  ]);
});

test('a change to the unit preload runs every unit test', () => {
  assert.deepEqual(planChecks(['tests/support/unit-preload.mts'], 'full', root), [
    [BIOME, 'check', 'tests/support/unit-preload.mts'],
    TYPECHECK,
    UNIT(ALL_UNIT),
  ]);
});

test('a change to the unit runner runs every unit test', () => {
  assert.deepEqual(planChecks(['scripts/unit-tests.mts'], 'full', root), [
    [BIOME, 'check', 'scripts/unit-tests.mts'],
    TYPECHECK,
    UNIT(ALL_UNIT),
  ]);
});

test('a change to a module the unit preload imports runs every unit test', () => {
  assert.deepEqual(planChecks(['tests/support/preload-helper.mts'], 'full', root), [
    [BIOME, 'check', 'tests/support/preload-helper.mts'],
    TYPECHECK,
    UNIT(ALL_UNIT),
  ]);
});

test('a change to the isolation preload runs every unit and integration test', () => {
  assert.deepEqual(planChecks(['tests/support/isolate-home.mts'], 'full', root), [
    [BIOME, 'check', 'tests/support/isolate-home.mts'],
    TYPECHECK,
    UNIT(ALL_UNIT),
    INTEGRATION(ALL_INTEGRATION),
  ]);
});

test('a runtime-loaded worker selects its source-mode test', () => {
  assert.deepEqual(planChecks(['modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts'], 'full', root), [
    [BIOME, 'check', 'modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts'],
    MODULES_CHECK,
    BUILD,
    TYPECHECK,
    UNIT(['modules/hook-runtime/src/hook-runtime/lib/supervisor.test.mts']),
    INTEGRATION(BUILD_GUARDS),
  ]);
});

test('a handler loaded by the source-tool helper selects its test', () => {
  assert.deepEqual(planChecks(['modules/rule-engine/src/rule-engine/handler.mts'], 'full', root), [
    [BIOME, 'check', 'modules/rule-engine/src/rule-engine/handler.mts'],
    MODULES_CHECK,
    BUILD,
    TYPECHECK,
    UNIT(['tests/support/source-tool.test.mts']),
    INTEGRATION(BUILD_GUARDS),
  ]);
});

const fixture2: Record<string, string> = {
  'modules/commits/module.json': manifest('commits', [], { commits: { skill: 'agent-harness-commits', copy: [] } }),
  'modules/commits/src/commits/cli.mts': "import { lint } from './lib/lint.mts';\nexport const cli = lint;\n",
  'modules/commits/src/commits/lib/lint.mts': 'export const lint = 1;\n',
  'modules/commits/skills/agent-harness-commits/SKILL.md': '---\nname: agent-harness-commits\n---\n',
  'scripts/skills/commit-msg.mts': 'export const wrapper = 1;\n',
  'scripts/skills/commit-msg.test.mts': "import { wrapper } from './commit-msg.mts';\nexport const x = wrapper;\n",
  'scripts/skills.mts': "import { wrapper } from './skills/commit-msg.mts';\nexport const skills = wrapper;\n",
  'scripts/skills.test.mts': "import { skills } from './skills.mts';\nexport const y = skills;\n",
  'tests/integrations/scripts/skills.test.mts': '// skills integration test\n',
  'modules/rule-engine/module.json': manifest('rule-engine', [], {
    'rule-engine': { skill: 'agent-harness-hooked-rules', copy: [] },
  }),
  'modules/rule-engine/src/rule-engine/cli.mts': 'export const cli = 1;\n',
  'modules/rule-engine/skills/agent-harness-hooked-rules/SKILL.md': '---\nname: agent-harness-hooked-rules\n---\n',
  'modules/rule-engine/tests/integration/shipped-rules.test.mts': "const R = join(ASSETS.ruleEngine, 'cli.mjs');\n",
  'modules/rule-engine/tests/integration/other.test.mts': '// loads no tool\n',
  'tests/unit/shipped-rules.test.mts': 'export {};\n',
  'modules/execution/rules/conductor-run.md': '# rule\n',
  'modules/execution/module.json': manifest('execution', ['rule-engine'], {
    'conductor-guards': { skill: 'guards-skill', copy: [] },
  }),
  'modules/execution/skills/guards-skill/SKILL.md': '---\nname: guards-skill\n---\n',
  'modules/execution/src/conductor-guards/tool.json': '{ "name": "conductor-guards", "plugin": 1 }\n',
  'modules/execution/src/conductor-guards/cli.mts': 'export const guards = 1;\n',
  'modules/execution/tests/integration/guards.test.mts': "const G = join(ASSETS.conductorGuards, 'cli.mjs');\n",
  'modules/a/module.json': manifest('a', [], {}),
  'modules/a/api/lib/kept.mts': 'export const kept = 1;\n',
  'modules/b/module.json': manifest('b', ['a'], {}),
  'modules/c/module.json': manifest('c', ['b'], { ctool: { skill: 'cs', copy: ['a/api/lib/gone.mts'] } }),
  'modules/c/src/ctool/cli.mts': 'export const cli = 1;\n',
  'modules/c/skills/cs/SKILL.md': '---\nname: cs\n---\n',
  'modules/c/tests/integration/c.test.mts': 'installTool({ sourceDir: ASSETS.ctool });\n',
};
for (const [relPath, text] of Object.entries(fixture2)) await putIn(root2, relPath, text);

/** A copy of the `root2` fixture tree whose commits manifest names these tools. */
async function runtimeTree(tools: Record<string, { skill: string; copy: string[] }>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'affected-runtime-'));
  for (const [relPath, text] of Object.entries(fixture2)) {
    await putIn(dir, relPath, relPath === 'modules/commits/module.json' ? manifest('commits', [], tools) : text);
  }
  return dir;
}

test('runtimeEdges takes the commits CLI from its manifest', async () => {
  const dir = await runtimeTree({ commits: { skill: 'agent-harness-commits', copy: [] } });
  try {
    const edges = new Map(runtimeEdges(loadModules(dir)));
    assert.deepEqual(edges.get('scripts/skills/commit-msg.mts'), [
      'dist/skills/agent-harness-commits/assets/commits/cli.mjs',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('runtimeEdges ties the scan command to the built skill-authoring CLI', async () => {
  const dir = await runtimeTree({ commits: { skill: 'agent-harness-commits', copy: [] } });
  try {
    const tools = { 'skill-authoring': { skill: 'skill-authoring', copy: [] } };
    await putIn(dir, 'modules/skill-authoring/module.json', manifest('skill-authoring', [], tools));
    const edges = new Map(runtimeEdges(loadModules(dir)));
    const cli = 'dist/skills/skill-authoring/assets/skill-authoring/cli.mjs';
    assert.deepEqual(edges.get('scripts/skills.mts'), [cli]);
    assert.ok(edges.get('tests/integrations/scripts/skills.test.mts')!.includes(cli));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('runtimeEdges without a commits tool keeps the other edges', async () => {
  const dir = await runtimeTree({});
  try {
    const edges = new Map(runtimeEdges(loadModules(dir)));
    assert.equal(edges.has('scripts/skills/commit-msg.mts'), false);
    assert.deepEqual(edges.get('modules/hook-runtime/src/hook-runtime/lib/supervisor.mts'), [
      'modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a commits source selects the wrapper tests and the skills integration test, with no dist/ or a stale one', async () => {
  const wanted = [
    'scripts/skills/commit-msg.test.mts',
    'scripts/skills.test.mts',
    'tests/integrations/scripts/skills.test.mts',
  ];
  const check = (label: string): void => {
    const plan = planChecks(['modules/commits/src/commits/lib/lint.mts'], 'full', root2) ?? [];
    for (const testFile of wanted)
      assert.ok(
        plan.some((argv) => argv.includes(testFile)),
        `${label}: ${testFile}`,
      );
  };
  check('no dist/');
  await putIn(root2, 'dist/skills/agent-harness-commits/assets/commits/cli.mjs', '// stale\nexport {};\n');
  try {
    check('stale dist/');
  } finally {
    await rm(join(root2, 'dist'), { recursive: true, force: true });
  }
});

test("a shipped rule selects the build, the shipped-rules test and the tests of its module's plug-in tool", () => {
  const plan = planChecks(['modules/execution/rules/conductor-run.md'], 'full', root2) ?? [];
  assert.ok(hasCheck(plan, BUILD), plan.map((argv) => argv.join(' ')).join('\n'));
  assert.ok(hasCheck(plan, UNIT(['tests/unit/shipped-rules.test.mts'])));
  assert.ok(hasCheck(plan, INTEGRATION(['modules/execution/tests/integration/guards.test.mts'])));
  assert.ok(hasCheck(editChecks('modules/execution/rules/conductor-run.md', root2), BUILD));
});

test('a deleted api file selects the tests of a module that reaches it through another, copy entry or not', async () => {
  const pick = (): string[][] => planChecks(['modules/a/api/lib/gone.mts'], 'full', root2) ?? [];
  assert.ok(hasCheck(pick(), INTEGRATION(['modules/c/tests/integration/c.test.mts'])), 'copy entry present');
  await putIn(root2, 'modules/c/module.json', manifest('c', ['b'], { ctool: { skill: 'cs', copy: [] } }));
  try {
    assert.ok(hasCheck(pick(), INTEGRATION(['modules/c/tests/integration/c.test.mts'])), 'copy entry removed');
  } finally {
    await putIn(root2, 'modules/c/module.json', fixture2['modules/c/module.json']!);
  }
});

test('the build check comes before every test command', () => {
  const plan = planChecks(['modules/m/src/tool/a.mts'], 'full', root) ?? [];
  const build = plan.findIndex((argv) => argv.join(' ') === BUILD.join(' '));
  const firstTest = plan.findIndex((argv) => argv.includes('--test'));
  assert.ok(build >= 0);
  assert.ok(firstTest > build);
});

test('an edited built file whose source has unit tests plans only the build, unlinted', () => {
  assert.deepEqual(editChecks('dist/skills/s/assets/tool/a.mjs', root), [BUILD]);
  assert.deepEqual(editChecks('dist/skills/s/assets/tool/lib/deep.mjs', root), [BUILD]);
});

test('a script under a module skill is linted like other code', () => {
  assert.ok(
    hasCheck(planChecks(['modules/m/skills/s/scripts/x.mjs'], 'full', root), [
      BIOME,
      'check',
      'modules/m/skills/s/scripts/x.mjs',
    ]),
  );
});

// markdownRepo writes every file of these lists, so a path is skipped for its place, not for being gone.
const LINTED_MARKDOWN = [
  'README.md',
  'CLAUDE.md',
  'modules/planning/skills/feature-rfc/SKILL.md',
  'modules/commits/AGENTS.md',
  'modules/commits/rules/commit-types.md',
  '.agents/hooked-rules/repo-commit-types.md',
];
const CONTRACT_README = 'contracts/harness-events/README.md';
const UNLINTED = [
  'AGENTS.md',
  'docs/CLAUDE.md',
  'README.md.bak/x.md',
  'modules/execution/skills/project-conductor/templates/restart-start.md',
  'openspec/changes/some-change/design.md',
  'openspec/specs/x/spec.md',
  '.agents/harness/hooked-rules/README.md',
  'dist/skills/s/SKILL.md',
  'tests/support/fixtures/x.md',
  'modules/m/tests/support/fixtures/x.md',
];

async function markdownRepo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'affected-md-'));
  for (const file of [...LINTED_MARKDOWN, CONTRACT_README, ...UNLINTED]) await putIn(dir, file, '# x\n');
  return dir;
}

const lints = (plan: string[][] | null): string[][] => (plan ?? []).filter((argv) => argv[0] === BIOME);

test('Biome runs on the Markdown the lint covers, on an edit and on a full run', async () => {
  const dir = await markdownRepo();
  try {
    for (const file of LINTED_MARKDOWN)
      for (const mode of ['edit', 'full'] as const)
        assert.deepEqual(lints(planChecks([file], mode, dir)), [[BIOME, 'check', file]], `${file} ${mode}`);
    assert.deepEqual(lints(planChecks([CONTRACT_README], 'edit', dir)), [[BIOME, 'check', CONTRACT_README]]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Biome does not run on Markdown the lint skips or on a deleted file', async () => {
  const dir = await markdownRepo();
  try {
    for (const file of [...UNLINTED, 'modules/commits/skills/x/gone.md'])
      for (const mode of ['edit', 'full'] as const)
        assert.deepEqual(lints(planChecks([file], mode, dir)), [], `${file} ${mode}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an edited file in a fixtures folder outside tests/ is linted, and a full run still runs every check', async () => {
  const files = ['modules/m/skills/s/references/fixtures/x.md', 'scripts/fixtures/x.mts', 'contracts/fixtures/x.md'];
  const dir = await mkdtemp(join(tmpdir(), 'affected-fixtures-'));
  try {
    for (const file of files) {
      await putIn(dir, file, '\n');
      assert.deepEqual(lints(planChecks([file], 'edit', dir)), [[BIOME, 'check', file]], file);
      assert.equal(planChecks([file], 'full', dir), null, file);
    }
    assert.ok(hasCheck(planChecks([files[0]!], 'edit', dir), MODULES_CHECK), 'a module path keeps the boundary check');
    assert.deepEqual(lints(planChecks(['scripts/fixtures/gone.mts'], 'edit', dir)), [], 'a deleted fixture');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LINT_PATHS holds the folders and files the lint covers', () => {
  assert.deepEqual(LINT_PATHS, [
    'modules',
    'scripts',
    'tests',
    'contracts',
    '.agents/hooked-rules',
    'README.md',
    'CLAUDE.md',
  ]);
});

test('an edit selects lint, the boundary check, the build and only the related unit tests', () => {
  assert.deepEqual(editChecks('modules/m/src/tool/b.mts', root), [
    [BIOME, 'check', 'modules/m/src/tool/b.mts'],
    MODULES_CHECK,
    BUILD,
    UNIT(['modules/m/src/tool/b.test.mts']),
  ]);
  assert.deepEqual(editChecks('README.md', root), [[BIOME, 'check', 'README.md']]);
});

test('an edited module integration test is linted and boundary-checked, and only itself is planned', () => {
  assert.deepEqual(editChecks('modules/m/tests/integration/a.test.mts', root), [
    [BIOME, 'check', 'modules/m/tests/integration/a.test.mts'],
    MODULES_CHECK,
    INTEGRATION(['modules/m/tests/integration/a.test.mts']),
  ]);
});

test('a script selects its named integration test and the build tests', () => {
  assert.deepEqual(planChecks(['scripts/build.mts'], 'full', root), [
    [BIOME, 'check', 'scripts/build.mts'],
    BUILD,
    TYPECHECK,
    UNIT(['scripts/build.test.mts']),
    INTEGRATION([
      'tests/integrations/build/no-tests-shipped.test.mts',
      'tests/integrations/build/vendored.test.mts',
      'tests/integrations/build/x.test.mts',
      'tests/integrations/scripts/build.test.mts',
    ]),
  ]);
});

test('a skill tooling module selects its unit tests and the skills integration test', () => {
  assert.deepEqual(planChecks(['scripts/skills/pages.mts'], 'full', root), [
    [BIOME, 'check', 'scripts/skills/pages.mts'],
    TYPECHECK,
    UNIT(['scripts/skills.test.mts', 'scripts/skills/pages.test.mts']),
    INTEGRATION(['tests/integrations/scripts/skills.test.mts']),
  ]);
});

test('a skill file selects its content test in its module', () => {
  assert.deepEqual(planChecks(['modules/m/skills/demo/references/x.md'], 'full', root), [
    VALIDATE,
    MODULES_CHECK,
    UNIT(['modules/m/tests/unit/demo.test.mts']),
  ]);
});

test('a skill without a content test selects none', () => {
  assert.deepEqual(planChecks(['modules/m/skills/s/SKILL.md'], 'full', root), [
    VALIDATE,
    [BIOME, 'check', 'modules/m/skills/s/SKILL.md'],
    MODULES_CHECK,
  ]);
});

test('a .py path runs the full checks', () => {
  assert.equal(planChecks(['scripts/x.py'], 'full', root), null);
});

test('a spec or module path plans no test', () => {
  for (const file of ['openspec/specs/x/spec.md', 'modules/commits/AGENTS.md', 'modules/repo.json'])
    assert.ok(!hasTest(planChecks([file], 'full', root)), file);
});

test('the harness config and the installed instruction files select the lint', () => {
  assert.ok(hasCheck(planChecks(['.agents/harness.json'], 'edit', root), LINT));
  assert.ok(hasCheck(planChecks(['.agents/harness/instruction-files/cli.mjs'], 'edit', root), LINT));
});

test('the harness config and an installed copy select every install check', () => {
  const commitsCheck = ['node', '.agents/harness/commits/cli.mjs', 'check'];
  for (const file of ['.agents/harness.json', '.agents/harness/commits/cli.mjs']) {
    const plan = planChecks([file], 'edit', root);
    assert.ok(hasCheck(plan, commitsCheck), `${file} does not select the commits check`);
    for (const check of INSTALL_CHECKS) assert.ok(hasCheck(plan, check), `${file}: ${check.join(' ')}`);
  }
});

test('an edit of the guard or a contract test does not run the contract check', () => {
  assert.ok(!hasCheck(planChecks(['scripts/harness-contract.mts'], 'edit', root), CONTRACT_CHECK));
  assert.ok(
    !hasCheck(planChecks(['modules/verify-gate/tests/integration/contract.test.mts'], 'edit', root), CONTRACT_CHECK),
  );
  const unit = planChecks(['tests/unit/harness-contract.test.mts'], 'edit', root);
  assert.ok(!hasCheck(unit, CONTRACT_CHECK));
  assert.ok(hasCheck(unit, UNIT(['tests/unit/harness-contract.test.mts'])));
});

test('a full run for the guard or a contract test runs the contract check', () => {
  assert.ok(hasCheck(planChecks(['scripts/harness-contract.mts'], 'full', root), CONTRACT_CHECK));
  assert.ok(
    hasCheck(planChecks(['modules/verify-gate/tests/integration/contract.test.mts'], 'full', root), CONTRACT_CHECK),
  );
  assert.ok(
    hasCheck(planChecks(['modules/hook-runtime/tests/integration/contract.test.mts'], 'full', root), CONTRACT_CHECK),
  );
  assert.ok(hasCheck(planChecks(['tests/unit/harness-contract.test.mts'], 'full', root), CONTRACT_CHECK));
  assert.ok(
    hasCheck(planChecks(['modules/rule-engine/tests/integration/contract.test.mts'], 'full', root), CONTRACT_CHECK),
  );
});

test('an edit under contracts/harness-events runs the contract unit test but not the guard', () => {
  for (const file of ['contracts/harness-events/contract.json', 'contracts/harness-events/README.md']) {
    const plan = planChecks([file], 'edit', root);
    assert.ok(!hasCheck(plan, CONTRACT_CHECK), file);
    assert.ok(hasCheck(plan, UNIT(['tests/unit/harness-contract.test.mts'])), file);
    assert.equal(planChecks([file], 'full', root), null, file);
  }
});

test('a README edit does not run the contract check', () => {
  assert.ok(!hasCheck(planChecks(['README.md'], 'edit', root), CONTRACT_CHECK));
});

// -- the gate inventory -------------------------------------------------------------------------

const root3 = await mkdtemp(join(tmpdir(), 'affected-'));

after(async () => {
  await rm(root3, { recursive: true, force: true });
});

const INVENTORY_TEST = 'scripts/gate-inventory.test.mts';
const NAMED = 'modules/m/tests/integration/a.test.mts';
const DELETED = 'modules/m/src/tool/gone.test.mts';

for (const [relPath, text] of Object.entries({
  ...fixture,
  [INVENTORY_TEST]: '// reads the inventory\n',
  'tests/gate-inventory.md': `| \`${NAMED}\`: \`a\`; \`${DELETED}\`: \`gone\` |\n`,
}))
  await putIn(root3, relPath, text);

const runsInventory = (plan: string[][] | null): boolean =>
  (plan ?? []).some((argv) => argv[1] === 'scripts/unit-tests.mts' && argv.includes(INVENTORY_TEST));

test('a change to a gate or to a named test selects the inventory test on a full run', () => {
  for (const file of [
    'tests/gate-inventory.md',
    '.agents/harness.json',
    '.agents/hooked-rules/x.md',
    '.agents/harness/t/cli.mjs',
    NAMED,
    DELETED,
  ])
    assert.ok(runsInventory(planChecks([file], 'full', root3)), file);
});

test('the inventory alone selects the lint and that test', () => {
  assert.deepEqual(planChecks(['tests/gate-inventory.md'], 'full', root3), [
    [BIOME, 'check', 'tests/gate-inventory.md'],
    UNIT([INVENTORY_TEST]),
  ]);
});

test('an unnamed test and an edit do not select the inventory test', () => {
  assert.ok(!runsInventory(planChecks(['modules/m/tests/integration/b.test.mts'], 'full', root3)));
  assert.ok(!runsInventory(planChecks([NAMED], 'edit', root3)));
  assert.ok(!runsInventory(planChecks(['tests/gate-inventory.md'], 'edit', root3)));
});

test('a repository without an inventory plans as before', () => {
  const plan = planChecks(['.agents/harness.json'], 'full', root);
  assert.ok(!runsInventory(plan));
});

test('the planner loads no yaml', () => {
  const repo = resolve(import.meta.dirname, '..');
  const specifier = /(?:\bfrom\s*|\bimport\s*|import\s*\(\s*)(['"])([^'"\n]+)\1/g;
  const seen = new Set<string>();
  const stack = [join(repo, 'scripts', 'affected.mts')];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, , name] of readFileSync(file, 'utf8').matchAll(specifier)) {
      assert.notEqual(name, 'yaml', file);
      if (name!.startsWith('.')) stack.push(resolve(dirname(file), name!));
    }
  }
  assert.ok(seen.size > 1, 'the walk follows the imports');
});
