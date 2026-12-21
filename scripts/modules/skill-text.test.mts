// Unit tests for the skill-text rules: skill names of unused modules, and links between skills.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import { loadModules } from './manifest.mts';
import { checkLinks, checkSkillNames, mentions, skillOwners } from './skill-text.mts';
import { type Json, manifest, tree } from './test-fixtures.mts';

const planning = manifest('planning', { layer: 'workflow' });
const execution = manifest('execution', { layer: 'workflow' });
const verifyGate = manifest('verify-gate');
const onboarding = manifest('onboarding', { layer: 'onboarding', uses: ['planning', 'execution', 'verify-gate'] });
const all: Json[] = [planning, execution, verifyGate, onboarding];

const skills: Record<string, string> = {
  'modules/planning/skills/rfc-breakdown/SKILL.md': '# rfc-breakdown\n',
  'modules/planning/skills/task-publishing/SKILL.md': '# task-publishing\n',
  'modules/verify-gate/skills/agent-harness-verify-gate/SKILL.md': '# gate\n',
  'modules/onboarding/skills/superspec-setup/SKILL.md': 'Install agent-harness-verify-gate, then rfc-breakdown.\n',
};

async function run<T>(extra: Record<string, string>, fn: (set: ReturnType<typeof loadModules>) => T): Promise<T> {
  const t = await tempDir({ files: { ...tree(all), ...skills, ...extra } });
  try {
    return fn(loadModules(t.dir));
  } finally {
    await t.cleanup();
  }
}

const TASK_RUN = 'modules/execution/skills/task-run/SKILL.md';

test('mentions matches whole words with hyphens as word characters', () => {
  assert.equal(mentions('see task-runner', 'task-run'), false);
  assert.equal(mentions('use task-run.', 'task-run'), true);
  assert.equal(mentions('agent-harness-verify-gate-x', 'agent-harness-verify-gate'), false);
  assert.equal(mentions('(rfc-breakdown)', 'rfc-breakdown'), true);
});

test('skillOwners maps each skill folder to its module', async () => {
  const owners = await run({ [TASK_RUN]: '# task-run\n' }, skillOwners);
  assert.equal(owners.get('rfc-breakdown'), 'planning');
  assert.equal(owners.get('task-run'), 'execution');
});

test('a named skill of an unused module', async () => {
  const found = await run({ [TASK_RUN]: 'Then run rfc-breakdown.\n' }, checkSkillNames);
  assert.deepEqual(found, [{ rule: 'skill-name', file: TASK_RUN, target: 'rfc-breakdown', module: 'planning' }]);
});

test('a longer word', async () => {
  const found = await run(
    {
      [TASK_RUN]: '# task-run\n',
      'modules/planning/skills/rfc-breakdown/references/x.md': 'Call the task-runner.\n',
    },
    checkSkillNames,
  );
  assert.deepEqual(found, []);
});

test('onboarding names every skill', async () => {
  assert.deepEqual(await run({}, checkSkillNames), []);
});

test('files under assets/ are skipped', async () => {
  const found = await run(
    { 'modules/execution/skills/task-run/assets/x/cli.mjs': '// rfc-breakdown\n' },
    checkSkillNames,
  );
  assert.deepEqual(found, []);
});

test('a link into another module skill', async () => {
  const found = await run({ [TASK_RUN]: 'See [it](../rfc-breakdown/SKILL.md).\n' }, checkLinks);
  assert.deepEqual(found, [{ rule: 'link', file: TASK_RUN, target: '../rfc-breakdown/SKILL.md', module: 'planning' }]);
});

test('a link with a fragment keeps the target as written', async () => {
  const found = await run({ [TASK_RUN]: 'See [it](../task-publishing/SKILL.md#publish).\n' }, checkLinks);
  assert.deepEqual(found, [
    { rule: 'link', file: TASK_RUN, target: '../task-publishing/SKILL.md#publish', module: 'planning' },
  ]);
});

test('a link from a nested file resolves from that file', async () => {
  const file = 'modules/execution/skills/task-run/references/a.md';
  const found = await run({ [TASK_RUN]: '# x\n', [file]: '[b](../../rfc-breakdown/SKILL.md)\n' }, checkLinks);
  assert.deepEqual(found, [{ rule: 'link', file, target: '../../rfc-breakdown/SKILL.md', module: 'planning' }]);
});

test('a link to another skill of the same module is a crossing', async () => {
  const file = 'modules/planning/skills/rfc-breakdown/SKILL.md';
  const found = await run({ [file]: '[p](../task-publishing/SKILL.md)\n' }, checkLinks);
  assert.equal(found[0]?.rule, 'link');
  assert.equal(found[0]?.module, 'planning');
});

test('a broken link', async () => {
  const found = await run({ [TASK_RUN]: '[m](../task-publishing/missing.md)\n' }, checkLinks);
  assert.deepEqual(found, [
    { rule: 'link-broken', file: TASK_RUN, target: '../task-publishing/missing.md', module: 'planning' },
  ]);
});

test('a link outside every skill folder is broken', async () => {
  const found = await run({ [TASK_RUN]: '[r](../../README.md)\n' }, checkLinks);
  assert.equal(found[0]?.rule, 'link-broken');
  assert.equal(found[0]?.target, '../../README.md');
});

test('a link to a skill no module holds is broken', async () => {
  const found = await run({ [TASK_RUN]: '[n](../nowhere/SKILL.md)\n' }, checkLinks);
  assert.equal(found[0]?.rule, 'link-broken');
});

test('a link inside the skill', async () => {
  const found = await run(
    {
      [TASK_RUN]: '[r](references/round.md) and [x](references/round.md#part) and [w](https://example.com/a)\n',
      'modules/execution/skills/task-run/references/round.md': '# round\n',
    },
    checkLinks,
  );
  assert.deepEqual(found, []);
});
