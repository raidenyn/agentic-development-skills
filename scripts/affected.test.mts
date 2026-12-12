// Unit tests for the changed-file planner: which checks and which tests a set of changed
// paths selects. The planner only reads the file system; no outside program starts here.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { after } from 'node:test';

import {
  BIOME,
  BUILD,
  BUILD_CHECK,
  CONTRACT_CHECK,
  editChecks,
  INSTALL_CHECKS,
  LINT,
  POINTERS,
  planChecks,
  TYPECHECK,
  VALIDATE,
} from './affected.mts';

// The planner over this repository, for the cases whose graph the fixture does not model.
const ROOT = resolve(import.meta.dirname, '..');
const root = await mkdtemp(join(tmpdir(), 'affected-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

async function put(relPath: string, text: string): Promise<void> {
  await mkdir(dirname(join(root, relPath)), { recursive: true });
  await writeFile(join(root, relPath), text);
}

const GENERATED = (source: string) => `// Generated from ${source} by scripts/build.mts. Do not edit.\n`;
const DOLLAR = '$';

const fixture: Record<string, string> = {
  'src/tool/a.mts': 'export const a = 1;\n',
  'src/tool/a.test.mts': "import test from 'node:test';\nimport { a } from './a.mts';\ntest('a', () => {});\n",
  'src/tool/b.mts': 'export const b = 1;\n',
  'src/tool/b.test.mts': "import test from 'node:test';\nimport { b } from './b.mts';\ntest('b', () => {});\n",
  'src/tool/cli.mts': 'export const cli = 1;\n',
  'scripts/unit-tests.mts': 'export {};\n',
  'src/hook-runtime/lib/supervisor.mts': 'export const supervisor = 1;\n',
  'src/hook-runtime/lib/worker-entry.mts': 'export const worker = 1;\n',
  'src/hook-runtime/lib/supervisor.test.mts':
    "import { supervisor } from './supervisor.mts';\nexport const x = supervisor;\n",
  'src/hooked-rules/handler.mts': 'export default 1;\n',
  'src/verify-gate/handler.mts': 'export default 1;\n',
  'skills/s/assets/tool/a.mjs': `${GENERATED('src/tool/a.mts')}export const a = 1;\n`,
  'skills/s/assets/tool/b.mjs': `${GENERATED('src/tool/b.mts')}export const b = 1;\n`,
  'skills/s/assets/tool/cli.mjs': `${GENERATED('src/tool/cli.mts')}export const cli = 1;\n`,
  'skills/s/assets/tool/tool.json': '{"name":"tool"}\n',
  'skills/s/SKILL.md': '---\nname: s\n---\n',
  'tests/support/helper.mts': "import { b } from '../../src/tool/b.mts';\nexport const helper = b;\n",
  'tests/integrations/tool/a.test.mts': "const A = join(ASSETS.tool, 'a.mjs');\n",
  'tests/integrations/tool/b.test.mts': "const B = join(ASSETS.tool, 'b.mjs');\n",
  'tests/integrations/tool/cli.test.mts': "const CLI = join(ASSETS.tool, 'cli.mjs');\n",
  'tests/integrations/tool/install.test.mts': 'installTool({ sourceDir: ASSETS.tool });\n',
  'tests/integrations/tool/helper.test.mts': "import { helper } from '../../support/helper.mts';\n",
  'tests/integrations/tool/template.test.mts': `const body = \`x ${DOLLAR}{JSON.stringify(join(ASSETS.tool, 'a.mjs'))}\`;\n`,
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
  'scripts/skill-tests/demo.test.mts': "import { test } from 'node:test';\n",
  'scripts/harness-contract.mts': 'export const contract = 1;\n',
  'src/shared/lib/harness-contract.test.mts': 'export const x = 1;\n',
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
const ALL_UNIT = [
  'scripts/affected.test.mts',
  'scripts/build.test.mts',
  'scripts/skill-tests/demo.test.mts',
  'scripts/skills.test.mts',
  'scripts/skills/pages.test.mts',
  'src/hook-runtime/lib/supervisor.test.mts',
  'src/shared/lib/harness-contract.test.mts',
  'src/tool/a.test.mts',
  'src/tool/b.test.mts',
  'tests/support/source-tool.test.mts',
];
const ALL_INTEGRATION = [
  'tests/integrations/build/no-tests-shipped.test.mts',
  'tests/integrations/build/vendored.test.mts',
  'tests/integrations/build/x.test.mts',
  'tests/integrations/scripts/build.test.mts',
  'tests/integrations/scripts/skills.test.mts',
  'tests/integrations/scripts/verify.test.mts',
  'tests/integrations/tool/a.test.mts',
  'tests/integrations/tool/b.test.mts',
  'tests/integrations/tool/cli.test.mts',
  'tests/integrations/tool/helper.test.mts',
  'tests/integrations/tool/install.test.mts',
  'tests/integrations/tool/template.test.mts',
];

test('docs select no checks, and skill docs or AGENTS.md select the doc checks', () => {
  assert.deepEqual(planChecks(['README.md'], 'full', root), []);
  assert.deepEqual(planChecks(['openspec/specs/x/spec.md'], 'full', root), []);
  assert.deepEqual(planChecks(['skills/s/SKILL.md'], 'full', root), [VALIDATE]);
  assert.deepEqual(planChecks(['AGENTS.md'], 'full', root), [POINTERS, LINT]);
});

test('an instruction path selects the instruction-file lint and no test', () => {
  assert.deepEqual(planChecks(['AGENTS.md'], 'edit', root), [POINTERS, LINT]);
  for (const file of ['docs/CLAUDE.md', '.agents/rules/repo-x.md'])
    assert.deepEqual(planChecks([file], 'full', root), [LINT], file);
  for (const file of ['docs/CLAUDE.local.md', '.claude/rules/repo-x.md'])
    assert.deepEqual(planChecks([file], 'edit', root), [LINT], file);
});

test('an unknown path, a fixture or an empty list falls back to the full checks', () => {
  assert.equal(planChecks(['unknown.xyz'], 'full', root), null);
  assert.equal(planChecks(['tests/support/fixtures/claude/Stop.json'], 'full', root), null);
  assert.equal(planChecks([], 'full', root), null);
});

test('a source selects its own unit test and the tests that load its generated copy', () => {
  assert.deepEqual(planChecks(['src/tool/a.mts'], 'full', root), [
    [BIOME, 'check', 'src/tool/a.mts'],
    BUILD_CHECK,
    TYPECHECK,
    UNIT(['src/tool/a.test.mts']),
    INTEGRATION([
      'tests/integrations/build/no-tests-shipped.test.mts',
      'tests/integrations/build/vendored.test.mts',
      'tests/integrations/tool/a.test.mts',
      'tests/integrations/tool/cli.test.mts',
      'tests/integrations/tool/install.test.mts',
      'tests/integrations/tool/template.test.mts',
    ]),
  ]);
});

test('an ASSETS path inside a template interpolation is a dependency', () => {
  const plan = planChecks(['src/tool/a.mts'], 'full', root) ?? [];
  assert.ok(plan.some((argv) => argv.includes('tests/integrations/tool/template.test.mts')));
});

test('a deleted path is not passed to a command that cannot accept it', () => {
  assert.deepEqual(planChecks(['src/tool/gone.mts', 'scripts/skills/gone.mts'], 'full', root), [
    BUILD_CHECK,
    TYPECHECK,
    INTEGRATION(['tests/integrations/build/no-tests-shipped.test.mts', 'tests/integrations/build/vendored.test.mts']),
  ]);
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
  assert.deepEqual(planChecks(['src/hook-runtime/lib/worker-entry.mts'], 'full', root), [
    [BIOME, 'check', 'src/hook-runtime/lib/worker-entry.mts'],
    BUILD_CHECK,
    TYPECHECK,
    UNIT(['src/hook-runtime/lib/supervisor.test.mts']),
    INTEGRATION(['tests/integrations/build/no-tests-shipped.test.mts', 'tests/integrations/build/vendored.test.mts']),
  ]);
});

test('a handler loaded by the source-tool helper selects its test', () => {
  assert.deepEqual(planChecks(['src/hooked-rules/handler.mts'], 'full', root), [
    [BIOME, 'check', 'src/hooked-rules/handler.mts'],
    BUILD_CHECK,
    TYPECHECK,
    UNIT(['tests/support/source-tool.test.mts']),
    INTEGRATION(['tests/integrations/build/no-tests-shipped.test.mts', 'tests/integrations/build/vendored.test.mts']),
  ]);
});

test('a commits source selects the wrapper tests and the skills integration test', () => {
  const plan = planChecks(['src/commits/lib/lint.mts'], 'full', ROOT) ?? [];
  for (const testFile of [
    'scripts/skills/commit-msg.test.mts',
    'scripts/skills.test.mts',
    'tests/integrations/scripts/skills.test.mts',
  ])
    assert.ok(
      plan.some((argv) => argv.includes(testFile)),
      `${testFile} is not in the plan`,
    );
});

test('the build check comes before every test command', () => {
  const plan = planChecks(['src/tool/a.mts'], 'full', root) ?? [];
  const build = plan.findIndex((argv) => argv.join(' ') === BUILD_CHECK.join(' '));
  const firstTest = plan.findIndex((argv) => argv.includes('--test'));
  assert.ok(build >= 0);
  assert.ok(firstTest > build);
});

test('a changed generated file selects the same tests as its source', () => {
  const fromSource = planChecks(['src/tool/a.mts'], 'full', root) ?? [];
  const fromAsset = planChecks(['skills/s/assets/tool/a.mjs'], 'full', root) ?? [];
  const sourceTests = fromSource.filter((argv) => argv.includes('--test'));
  const assetTests = fromAsset.filter((argv) => argv.includes('--test'));
  assert.deepEqual(assetTests, sourceTests);
  assert.deepEqual(fromAsset[0], VALIDATE);
  assert.ok(fromAsset.some((argv) => argv.join(' ') === BUILD_CHECK.join(' ')));
});

test('an edit selects lint, the build and only the related unit tests', () => {
  assert.deepEqual(editChecks('src/tool/b.mts', root), [
    [BIOME, 'check', 'src/tool/b.mts'],
    BUILD,
    UNIT(['src/tool/b.test.mts']),
  ]);
  assert.deepEqual(editChecks('README.md', root), []);
});

test('a script selects its named integration test and the build tests', () => {
  assert.deepEqual(planChecks(['scripts/build.mts'], 'full', root), [
    [BIOME, 'check', 'scripts/build.mts'],
    BUILD_CHECK,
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

test('a skill file selects its content test', () => {
  assert.deepEqual(planChecks(['skills/demo/references/x.md'], 'full', root), [
    VALIDATE,
    UNIT(['scripts/skill-tests/demo.test.mts']),
  ]);
});

test('a skill asset or a skill without a content test selects none', () => {
  const asset = planChecks(['skills/demo/assets/t/a.mjs'], 'full', root);
  assert.ok(asset !== null, 'an asset path selects a plan, not every check');
  assert.ok(!asset.some((argv) => argv.some((arg) => arg.includes('scripts/skill-tests/'))));
  assert.deepEqual(planChecks(['skills/s/SKILL.md'], 'full', root), [VALIDATE]);
});

test('a .py path runs the full checks', () => {
  assert.equal(planChecks(['scripts/x.py'], 'full', root), null);
});

const hasCheck = (plan: string[][] | null, argv: string[]): boolean =>
  (plan ?? []).some((check) => check.join(' ') === argv.join(' '));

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
  assert.ok(!hasCheck(planChecks(['tests/integrations/verify-gate/contract.test.mts'], 'edit', root), CONTRACT_CHECK));
  const unit = planChecks(['src/shared/lib/harness-contract.test.mts'], 'edit', root);
  assert.ok(!hasCheck(unit, CONTRACT_CHECK));
  assert.ok(hasCheck(unit, UNIT(['src/shared/lib/harness-contract.test.mts'])));
});

test('a full run for the guard or a contract test runs the contract check', () => {
  assert.ok(hasCheck(planChecks(['scripts/harness-contract.mts'], 'full', root), CONTRACT_CHECK));
  assert.ok(hasCheck(planChecks(['tests/integrations/verify-gate/contract.test.mts'], 'full', root), CONTRACT_CHECK));
  assert.ok(hasCheck(planChecks(['src/shared/lib/harness-contract.test.mts'], 'full', root), CONTRACT_CHECK));
});

test('an edit under contracts/harness-events runs the contract unit test but not the guard', () => {
  for (const file of ['contracts/harness-events/contract.json', 'contracts/harness-events/README.md']) {
    const plan = planChecks([file], 'edit', root);
    assert.ok(!hasCheck(plan, CONTRACT_CHECK), file);
    assert.ok(hasCheck(plan, UNIT(['src/shared/lib/harness-contract.test.mts'])), file);
    assert.equal(planChecks([file], 'full', root), null, file);
  }
});

test('a README edit does not run the contract check', () => {
  assert.ok(!hasCheck(planChecks(['README.md'], 'edit', root), CONTRACT_CHECK));
});
