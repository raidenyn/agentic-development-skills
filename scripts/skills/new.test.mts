// Unit tests for new, ported from Python's skills.new behaviour: the asciiJson template
// description, the sorted marketplace entry and the stdout errors. Every temp repo lives under
// one mkdtemp directory; nothing here starts another program.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { renderTemplate } from '../../modules/skill-authoring/api/lib/template.mts';
import { DEFAULT_MODULE, makeRepo, skillRel, writeGroups } from '../../tests/support/skills-repo.mts';
import { newSkill } from './new.mts';
import { validate } from './validate.mts';

const root = await mkdtemp(join(tmpdir(), 'new-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Writes a test repo under the shared temp root. */
async function make(skills: Record<string, Record<string, string>>): Promise<string> {
  return makeRepo(await mkdtemp(join(root, 'repo-')), skills);
}

/** Runs newSkill over repo, collecting every printed line. */
async function run(
  repo: string,
  name: string,
  description: string,
  category?: string,
  module = DEFAULT_MODULE,
): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const code = await newSkill(name, description, category, repo, module, (line) => lines.push(line));
  return { code, lines };
}

const marketplacePath = (repo: string): string => join(repo, '.claude-plugin', 'marketplace.json');
const skillPath = (repo: string, name: string, module = DEFAULT_MODULE): string =>
  join(repo, skillRel(name, module), 'SKILL.md');

const skill = (name: string): Record<string, string> => ({
  'SKILL.md': `---\nname: ${name}\ndescription: ${name} test skill.\n---\n`,
});

test('scaffolds and lists', async () => {
  const repo = await make({ beta: skill('beta') });
  const description = 'Use when testing — it lists.';
  assert.deepEqual(await run(repo, 'alpha', description), {
    code: 0,
    lines: ['Created modules/demo/skills/alpha/SKILL.md and added it to .claude-plugin/marketplace.json'],
  });
  const body = await readFile(skillPath(repo, 'alpha'), 'utf8');
  assert.ok(!body.includes('{{name}}'), 'every {{name}} is replaced');
  assert.ok(!body.includes('{{description}}'), 'every {{description}} is replaced');
  assert.match(body, /^---\nname: alpha\ndescription: "Use when testing \\u2014 it lists\."\nlicense: MIT\n---\n/);
  assert.equal(body, renderTemplate('alpha', description, 'MIT'));
  const raw = await readFile(marketplacePath(repo), 'utf8');
  assert.ok(raw.endsWith('\n'), 'the marketplace ends with a newline');
  assert.ok(raw.includes('—'), 'the marketplace keeps raw non-ASCII');
  assert.deepEqual(JSON.parse(raw).plugins, [
    { name: 'alpha', source: './modules/demo/skills/alpha', description, category: 'development' },
    { name: 'beta', source: './modules/demo/skills/beta', description: 'beta test skill.', category: 'development' },
  ]);
});

test('existing folder', async () => {
  const repo = await make({ existing: skill('existing') });
  const before = await readFile(marketplacePath(repo), 'utf8');
  assert.deepEqual(await run(repo, 'existing', 'Use when testing.'), {
    code: 1,
    lines: ['error: modules/demo/skills/existing already exists'],
  });
  assert.equal(await readFile(marketplacePath(repo), 'utf8'), before);
});

test('bad name and a description with < print both errors and write nothing', async () => {
  const repo = await make({ beta: skill('beta') });
  const before = await readFile(marketplacePath(repo), 'utf8');
  assert.deepEqual(await run(repo, 'Bad_Name', 'Use when <x>'), {
    code: 1,
    lines: [
      "error: name: name 'Bad_Name' must be lowercase a-z, 0-9 and single hyphens, with no leading or trailing hyphen",
      "error: description must be at most 1024 characters with no '<' or '>'",
    ],
  });
  assert.ok(!existsSync(join(repo, skillRel('Bad_Name'))), 'no skill folder is created');
  assert.equal(await readFile(marketplacePath(repo), 'utf8'), before);
});

test('a 1025 code point description is rejected', async () => {
  const repo = await make({ beta: skill('beta') });
  assert.deepEqual(await run(repo, 'alpha', `${'a'.repeat(1024)}😀`), {
    code: 1,
    lines: ["error: description must be at most 1024 characters with no '<' or '>'"],
  });
});

test('a name taken in another module is an existing skill', async () => {
  const repo = await make({ 'other/taken': skill('taken') });
  const before = await readFile(marketplacePath(repo), 'utf8');
  assert.deepEqual(await run(repo, 'taken', 'Use when testing.'), {
    code: 1,
    lines: ['error: modules/other/skills/taken already exists'],
  });
  assert.ok(!existsSync(join(repo, skillRel('taken'))), 'no skill folder is created');
  assert.equal(await readFile(marketplacePath(repo), 'utf8'), before);
});

test('an unknown module lists the modules and writes nothing', async () => {
  const repo = await make({ 'other/beta': skill('beta') });
  await writeFile(join(repo, 'modules', 'repo.json'), '{}\n', 'utf8');
  const before = await readFile(marketplacePath(repo), 'utf8');
  assert.deepEqual(await run(repo, 'alpha', 'Use when testing.', 'development', 'nope'), {
    code: 1,
    lines: ['error: --module must name one of: demo, other'],
  });
  assert.ok(!existsSync(join(repo, 'modules', 'nope')), 'no module folder is created');
  assert.equal(await readFile(marketplacePath(repo), 'utf8'), before);
});

test('an empty module is reported with the other errors', async () => {
  const repo = await make({});
  assert.deepEqual(await run(repo, 'Bad_Name', 'Use when testing.', 'development', ''), {
    code: 1,
    lines: [
      "error: name: name 'Bad_Name' must be lowercase a-z, 0-9 and single hyphens, with no leading or trailing hyphen",
      'error: --module must name one of: demo',
    ],
  });
});

test('the generated SKILL.md is the template filled in', async () => {
  const repo = await make({});
  assert.equal((await run(repo, 'alpha', 'Use when testing.')).code, 0);
  assert.equal(
    await readFile(skillPath(repo, 'alpha'), 'utf8'),
    `---
name: alpha
description: "Use when testing."
license: MIT
---

# alpha

<!--
Write the instructions an agent follows when this skill is triggered.
- The description above decides when the skill is used. Start it with
  "Use when ..." and name the concrete situations and keywords.
- Keep this file under ~500 lines. Put long reference material in
  references/<topic>.md and scripts in scripts/, and link them from here
  so they load only when needed.
- Keep frontmatter to spec keys (name, description, license, compatibility,
  metadata, allowed-tools) so the skill also works on claude.ai and other agents.
-->

## When to use

## Procedure

1.

## Output
`,
  );
});

test('a name YAML would not read as a string is written in double quotes', async () => {
  const repo = await make({});
  for (const name of ['3d-tools', '1e3', 'yes', 'on']) {
    assert.equal((await run(repo, name, 'Use when testing.')).code, 0);
    const body = await readFile(skillPath(repo, name), 'utf8');
    assert.ok(
      body.startsWith(`---\nname: "${name}"\ndescription: "Use when testing."\nlicense: MIT\n---\n\n# ${name}\n`),
      body,
    );
  }
});

test('a description with $ sequences is written as given', async () => {
  const repo = await make({});
  const cases: [string, string][] = [
    ['dollar-a', 'Use when debugging $$ in shell'],
    ['dollar-b', 'Use when $& x'],
    ['dollar-c', "Use when $' x"],
  ];
  for (const [name, description] of cases) {
    assert.equal((await run(repo, name, description)).code, 0);
    const body = await readFile(skillPath(repo, name), 'utf8');
    assert.ok(body.startsWith(`---\nname: ${name}\ndescription: "${description}"\nlicense: MIT\n---\n`), body);
  }
});

// -- the module's group -------------------------------------------------------------------------

const dependenciesOf = async (repo: string, group: string): Promise<string[]> =>
  JSON.parse(await readFile(join(repo, 'groups', group, '.claude-plugin', 'plugin.json'), 'utf8')).dependencies;

const categoryOf = async (repo: string, name: string): Promise<string> =>
  JSON.parse(await readFile(marketplacePath(repo), 'utf8')).plugins.find((entry: any) => entry.name === name).category;

test("a new skill joins the group its module's skills share", async () => {
  // validate() is run below, so beta's description follows the convention.
  const repo = await make({
    beta: { 'SKILL.md': '---\nname: beta\ndescription: Use when testing.\nlicense: MIT\n---\n' },
  });
  await writeGroups(repo, { g: ['beta'] });
  assert.equal((await run(repo, 'alpha', 'Use when testing.')).code, 0);
  assert.equal(await categoryOf(repo, 'alpha'), 'g');
  assert.deepEqual(await dependenciesOf(repo, 'g'), ['alpha', 'beta']);
  const lines: string[] = [];
  assert.equal(await validate(repo, (line) => lines.push(line)), 0, lines.join('\n'));
});

test('a module without skills gives its own name', async () => {
  const repo = await make({});
  assert.equal((await run(repo, 'alpha', 'Use when testing.')).code, 0);
  assert.equal(await categoryOf(repo, 'alpha'), 'demo');
});

test('a module whose skills differ gives its own name', async () => {
  const repo = await make({ beta: skill('beta'), gamma: skill('gamma') });
  await writeGroups(repo, { x: ['beta'], y: ['gamma'] });
  assert.equal((await run(repo, 'alpha', 'Use when testing.')).code, 0);
  assert.equal(await categoryOf(repo, 'alpha'), 'demo');
});

test('an explicit category wins and joins its group', async () => {
  const repo = await make({ 'other/beta': skill('beta') });
  await writeGroups(repo, { g: ['beta'] });
  assert.equal((await run(repo, 'alpha', 'Use when testing.', 'g')).code, 0);
  assert.deepEqual(await dependenciesOf(repo, 'g'), ['alpha', 'beta']);
});

test('a refused skill changes no manifest', async () => {
  const repo = await make({ beta: skill('beta') });
  await writeGroups(repo, { g: ['beta'] });
  const market = await readFile(marketplacePath(repo), 'utf8');
  const manifest = await readFile(join(repo, 'groups', 'g', '.claude-plugin', 'plugin.json'), 'utf8');
  assert.equal((await run(repo, 'Bad_Name', 'Use when testing.', 'g')).code, 1);
  assert.equal(await readFile(marketplacePath(repo), 'utf8'), market);
  assert.equal(await readFile(join(repo, 'groups', 'g', '.claude-plugin', 'plugin.json'), 'utf8'), manifest);
});

test('a name that is reserved or taken by a plugin is refused', async () => {
  const repo = await make({ beta: skill('beta') });
  await writeGroups(repo, { g: ['beta'] });
  const before = await readFile(marketplacePath(repo), 'utf8');
  assert.deepEqual(await run(repo, 'groups', 'Use when testing.'), {
    code: 1,
    lines: ["error: skill name 'groups' is reserved: the OpenCode group catalogs use opencode/groups/"],
  });
  assert.deepEqual(await run(repo, 'g', 'Use when testing.'), {
    code: 1,
    lines: ["error: a plugin named 'g' is already in .claude-plugin/marketplace.json"],
  });
  assert.equal(await readFile(marketplacePath(repo), 'utf8'), before);
  assert.ok(!existsSync(join(repo, skillRel('groups'))));
});
