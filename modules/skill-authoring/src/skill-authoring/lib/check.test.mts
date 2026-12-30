// checkSkills over temp skills folders: one finding per problem, paths under the shown folder.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { checkSkills } from './check.mts';

const root = await mkdtemp(join(tmpdir(), 'skill-check-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A skills folder holding each skill's files. */
async function skills(files: Record<string, Record<string, string>>): Promise<string> {
  const dir = await mkdtemp(join(root, 'skills-'));
  for (const [name, entries] of Object.entries(files)) {
    await mkdir(join(dir, name), { recursive: true });
    for (const [file, text] of Object.entries(entries)) await writeFile(join(dir, name, file), text);
  }
  return dir;
}

const skillMd = (lines: string[], body = '# Demo\n'): string => `---\n${lines.join('\n')}\n---\n\n${body}`;
const clean = (name: string): string => skillMd([`name: ${name}`, 'description: Use when testing.', 'license: MIT']);

test('a clean skill gives no finding', async () => {
  const dir = await skills({ demo: { 'SKILL.md': clean('demo') } });
  assert.deepEqual(checkSkills(dir, 'skills'), { findings: [], skills: 1 });
});

test('a missing SKILL.md', async () => {
  const dir = await skills({ demo: { 'README.md': 'x\n' } });
  assert.deepEqual(checkSkills(dir, 'skills'), {
    findings: [{ level: 'error', path: 'skills/demo', message: 'missing SKILL.md' }],
    skills: 0,
  });
});

test('missing frontmatter', async () => {
  const dir = await skills({ demo: { 'SKILL.md': '# Demo\n' } });
  assert.deepEqual(checkSkills(dir, 'skills'), {
    findings: [
      { level: 'error', path: 'skills/demo/SKILL.md', message: "frontmatter is missing or not delimited by '---'" },
    ],
    skills: 0,
  });
});

test('an unreadable frontmatter gives exactly one finding', async () => {
  const dir = await skills({ Bad_Name: { 'SKILL.md': skillMd(['name: &a yes', 'x: 1e3']) } });
  assert.deepEqual(checkSkills(dir, 'skills'), {
    findings: [
      { level: 'error', path: 'skills/Bad_Name/SKILL.md', message: 'frontmatter uses YAML this check does not read' },
    ],
    skills: 0,
  });
});

test('a name that differs from its folder', async () => {
  const dir = await skills({ demo: { 'SKILL.md': clean('other') } });
  assert.deepEqual(checkSkills(dir, 'skills').findings, [
    { level: 'error', path: 'skills/demo/SKILL.md', message: "name 'other' must match its directory 'demo'" },
  ]);
});

test('a missing name is shown as None', async () => {
  const dir = await skills({ demo: { 'SKILL.md': skillMd(['description: Use when testing.', 'license: MIT']) } });
  assert.deepEqual(
    checkSkills(dir, 'skills').findings.map((finding) => finding.message),
    ['name is required', "name 'None' must match its directory 'demo'"],
  );
});

test('non-spec keys are shown as a Python list, and a long file warns', async () => {
  const text = skillMd(
    ['name: demo', 'description: Use when testing.', 'zeta: z', 'alpha: a', 'license: MIT'],
    'x\n'.repeat(499),
  );
  const dir = await skills({ demo: { 'SKILL.md': text } });
  assert.deepEqual(checkSkills(dir, 'skills'), {
    findings: [
      {
        level: 'warning',
        path: 'skills/demo/SKILL.md',
        message: "non-spec keys ['alpha', 'zeta'] work in Claude Code but are rejected by claude.ai and the Skills API",
      },
      {
        level: 'warning',
        path: 'skills/demo/SKILL.md',
        message: '508 lines; consider moving detail into references/ (guideline is under 500)',
      },
    ],
    skills: 1,
  });
});

test('CRLF line ends count lines as LF does', async () => {
  const text = `---\r\nname: demo\r\ndescription: Use when testing.\r\nlicense: MIT\r\n---\r\n${'x\r\n'.repeat(496)}`;
  const dir = await skills({ demo: { 'SKILL.md': text } });
  assert.deepEqual(checkSkills(dir, 'skills').findings, [
    {
      level: 'warning',
      path: 'skills/demo/SKILL.md',
      message: '502 lines; consider moving detail into references/ (guideline is under 500)',
    },
  ]);
});

test('skills are read in name order and files directly under the folder are ignored', async () => {
  const dir = await skills({ beta: { 'SKILL.md': clean('beta') }, alpha: { 'SKILL.md': clean('wrong') } });
  await writeFile(join(dir, 'notes.md'), 'x\n');
  assert.deepEqual(checkSkills(dir, 'skills'), {
    findings: [
      { level: 'error', path: 'skills/alpha/SKILL.md', message: "name 'wrong' must match its directory 'alpha'" },
    ],
    skills: 2,
  });
});

test('a skills folder that does not exist', () => {
  assert.deepEqual(checkSkills(join(root, 'none'), 'none'), {
    findings: [{ level: 'error', path: 'none', message: 'not a directory' }],
    skills: 0,
  });
});

test('a skill without a licence is a warning', async () => {
  const dir = await skills({ demo: { 'SKILL.md': skillMd(['name: demo', 'description: Use when testing.']) } });
  assert.deepEqual(checkSkills(dir, 'skills').findings, [
    { level: 'warning', path: 'skills/demo/SKILL.md', message: 'no license; name one, for example license: MIT' },
  ]);
});
