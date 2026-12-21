// Unit tests for new, ported from Python's skills.new behaviour: the asciiJson template
// description, the sorted marketplace entry and the stdout errors. Every temp repo lives under
// one mkdtemp directory; nothing here starts another program.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { DEFAULT_MODULE, makeRepo, skillRel } from '../../tests/support/skills-repo.mts';
import { newSkill } from './new.mts';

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
  category = 'development',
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
  assert.match(body, /^---\nname: alpha\ndescription: "Use when testing \\u2014 it lists\."\n---\n/);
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
    assert.ok(body.startsWith(`---\nname: "${name}"\ndescription: "Use when testing."\n---\n\n# ${name}\n`), body);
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
    assert.ok(body.startsWith(`---\nname: ${name}\ndescription: "${description}"\n---\n`), body);
  }
});
