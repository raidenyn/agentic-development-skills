// newSkill over temp folders: every failure before any write, and files the check and reader accept.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { readFrontmatter } from '../../../api/lib/frontmatter.mts';
import { renderTemplate } from '../../../api/lib/template.mts';
import { checkSkills } from './check.mts';
import { newSkill } from './new.mts';

const root = await mkdtemp(join(tmpdir(), 'skill-new-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A path for a skills folder that does not exist yet. */
async function fresh(): Promise<string> {
  return join(await mkdtemp(join(root, 'repo-')), 'skills');
}

const read = (dir: string, name: string): string => readFileSync(join(dir, name, 'SKILL.md'), 'utf8');

test('a new skill passes checkSkills, and a missing skills folder is created', async () => {
  const dir = await fresh();
  const path = join(dir, 'demo', 'SKILL.md');
  assert.deepEqual(newSkill(dir, 'demo', 'Use when testing the generator', 'MIT'), {
    code: 0,
    messages: [`Created ${path}`],
    path,
  });
  assert.match(
    read(dir, 'demo'),
    /^---\nname: demo\ndescription: "Use when testing the generator"\nlicense: MIT\n---\n/,
  );
  assert.deepEqual(checkSkills(dir, 'skills'), { findings: [], skills: 1 });
});

test('a reserved name and a description with < give two messages and write nothing', async () => {
  const dir = await fresh();
  assert.deepEqual(newSkill(dir, 'claude-helper', 'Use when <x>'), {
    code: 1,
    messages: [
      "name: name 'claude-helper' is reserved by Claude Code for plugins",
      "description must be at most 1024 characters with no '<' or '>'",
    ],
  });
  assert.equal(existsSync(dir), false);
});

test('a blank licence is refused and nothing is written', async () => {
  const dir = await fresh();
  assert.deepEqual(newSkill(dir, 'demo', 'Use when x', ' '), { code: 1, messages: ['license must not be blank'] });
  assert.equal(existsSync(dir), false);
});

test('a name ending with a line break is refused', async () => {
  const dir = await fresh();
  assert.deepEqual(newSkill(dir, 'demo\n', 'Use when x'), {
    code: 1,
    messages: ['name must not end with a line break'],
  });
  assert.equal(existsSync(dir), false);
});

test('an existing skill folder is refused and left as it was', async () => {
  const dir = await fresh();
  await mkdir(join(dir, 'demo'), { recursive: true });
  assert.deepEqual(newSkill(dir, 'demo', 'Use when x'), {
    code: 1,
    messages: [`${join(dir, 'demo')} already exists`],
  });
  assert.deepEqual(readdirSync(join(dir, 'demo')), []);
});

test('a description with a non-ASCII character is written as renderTemplate writes it', async () => {
  const dir = await fresh();
  newSkill(dir, 'demo', 'Use when — x');
  assert.equal(read(dir, 'demo'), renderTemplate('demo', 'Use when — x'));
});

for (const name of ['3d-tools', '1e3', 'yes', 'on']) {
  test(`the name ${name} is written in double quotes and checks clean`, async () => {
    const dir = await fresh();
    assert.equal(newSkill(dir, name, 'Use when x', 'MIT').code, 0);
    assert.ok(read(dir, name).startsWith(`---\nname: "${name}"\n`));
    assert.deepEqual(checkSkills(dir, 'skills'), { findings: [], skills: 1 });
  });
}

for (const description of ['Use when debugging $$ in shell', 'Use when $& x', "Use when $' x"]) {
  test(`the description ${JSON.stringify(description)} reads back unchanged`, async () => {
    const dir = await fresh();
    newSkill(dir, 'demo', description);
    assert.deepEqual(readFrontmatter(read(dir, 'demo')), { ok: true, data: { name: 'demo', description } });
  });
}
