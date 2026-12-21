// The skill-authoring tool's frontmatter reader against this repository's yaml reader: where the
// tool reads a file it must give the data the yaml reader gives. Covers every SKILL.md of this
// repository, a table of the supported forms, and what renderTemplate writes. A byte order mark and
// an unquoted `1e3` are refused by the tool; its own unit tests cover those, so they are not here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { after } from 'node:test';

import { renderTemplate } from '../../modules/skill-authoring/api/lib/template.mts';
import { readFrontmatter as readTool } from '../../modules/skill-authoring/src/skill-authoring/lib/frontmatter.mts';
import { readFrontmatter as readRepo } from './frontmatter.mts';
import { skillDirs } from './validate.mts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const temp = await mkdtemp(join(tmpdir(), 'frontmatter-agreement-'));
let count = 0;

after(async () => {
  await rm(temp, { recursive: true, force: true });
});

/** Both readers' data for one SKILL.md text; the tool's must be ok. */
async function readBoth(text: string): Promise<{ tool: unknown; repo: unknown }> {
  const tool = readTool(text);
  assert.ok(tool.ok, `the tool reads ${JSON.stringify(text)}: ${tool.ok ? '' : tool.reason}`);
  const path = join(temp, `SKILL-${count++}.md`);
  await writeFile(path, text, 'utf8');
  const repo = await readRepo(path);
  assert.equal(repo.error, null);
  return { tool: tool.data, repo: repo.data };
}

/** Asserts both readers give the same data, and returns it. */
async function agree(text: string): Promise<Record<string, unknown>> {
  const { tool, repo } = await readBoth(text);
  assert.deepEqual(tool, repo);
  return tool as Record<string, unknown>;
}

test('every SKILL.md of this repository reads the same with both readers', async () => {
  const skills = skillDirs(ROOT);
  assert.ok(skills.length > 0);
  for (const skill of skills) await agree(readFileSync(join(skill.dir, 'SKILL.md'), 'utf8'));
});

const FORMS: [string, string, Record<string, unknown>][] = [
  ['plain', '---\nname: demo\ndescription: Use when testing it, plainly.\n---\n', {}],
  [
    'double-quoted with escapes',
    '---\nname: demo\ndescription: "Use when \\"quoted\\" \\u2014 a\\\\b\\tc"\n---\n',
    { description: 'Use when "quoted" \u2014 a\\b\tc' },
  ],
  [
    'single-quoted with doubled quotes',
    "---\nname: demo\ndescription: 'Use when it''s x'\n---\n",
    {
      description: "Use when it's x",
    },
  ],
  [
    'one level under metadata',
    '---\nname: demo\ndescription: Use when x\nmetadata:\n  author: someone\n  version: "1.0"\n---\n',
    { metadata: { author: 'someone', version: '1.0' } },
  ],
  ['CRLF line breaks', '---\r\nname: demo\r\ndescription: Use when x\r\n---\r\n# demo\r\n', { name: 'demo' }],
];

for (const [label, text, expected] of FORMS) {
  test(`the supported form reads the same: ${label}`, async () => {
    const data = await agree(text);
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(data[key], value);
  });
}

test('a name renderTemplate quotes reads back as that string', async () => {
  for (const name of ['3d-tools', '1e3', 'yes', 'on']) {
    const data = await agree(renderTemplate(name, 'Use when testing.'));
    assert.equal(data.name, name);
  }
});

test('a description with $ sequences reads back as it was passed', async () => {
  for (const description of ['Use when debugging $$ in shell', 'Use when $& x', "Use when $' x"]) {
    const data = await agree(renderTemplate('demo', description));
    assert.equal(data.description, description);
  }
});
