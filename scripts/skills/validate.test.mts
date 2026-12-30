// Unit tests for validate, ported from the Python messages one report at a time. Every temp repo
// lives under one mkdtemp directory; nothing here starts another program.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { after } from 'node:test';

import { readFrontmatter } from '../../modules/skill-authoring/api/lib/frontmatter.mts';
import { makeRepo, writeGroups } from '../../tests/support/skills-repo.mts';
import { skillDirs, validate } from './validate.mts';

const root = await mkdtemp(join(tmpdir(), 'validate-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A SKILL.md whose frontmatter is the given lines. */
function skill(fields: string[], body = '# Demo\n'): string {
  const licensed = fields.some((field) => field.startsWith('license')) ? fields : [...fields, 'license: MIT'];
  return `---\n${licensed.join('\n')}\n---\n\n${body}`;
}

/** Writes a test repo under the shared temp root. */
async function make(skills: Record<string, Record<string, string>>): Promise<string> {
  return makeRepo(await mkdtemp(join(root, 'repo-')), skills);
}

/** Runs validate over repo, collecting every printed line. */
async function run(repo: string): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const code = await validate(repo, (line) => lines.push(line));
  return { code, lines };
}

/** Replaces the repo's marketplace with the given plugin entries. */
async function writeMarketplace(repo: string, plugins: unknown[]): Promise<void> {
  const market = { name: 'test-marketplace', owner: { name: 'Test' }, plugins };
  await writeFile(join(repo, '.claude-plugin', 'marketplace.json'), `${JSON.stringify(market, null, 2)}\n`);
}

const UNREADABLE = 'frontmatter uses YAML this check does not read';

/** What validate prints for a repo whose one skill has frontmatter the shared reader does not read. */
const refused = (name: string, message: string): { code: number; lines: string[] } => ({
  code: 1,
  lines: [
    `error: modules/demo/skills/${name}/SKILL.md: ${message}`,
    `error: .claude-plugin/marketplace.json plugins[0]: no skill directory modules/*/skills/${name}/`,
    '0 skill(s), 2 error(s), 0 warning(s)',
  ],
});

const validSkill = (name: string): Record<string, string> => ({
  'SKILL.md': skill([`name: ${name}`, 'description: Use when testing.']),
});

test('missing SKILL.md is reported and the skill is not counted', async () => {
  const repo = await make({ a: { 'README.md': 'x\n' } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: modules/demo/skills/a: missing SKILL.md',
      'error: .claude-plugin/marketplace.json plugins[0]: no skill directory modules/*/skills/a/',
      '0 skill(s), 2 error(s), 0 warning(s)',
    ],
  });
});

for (const [label, text] of [
  ['no opening line', 'name: a\n'],
  ['no closing line', '---\nname: a\n'],
]) {
  test(`frontmatter with ${label} is reported and the skill is not counted`, async () => {
    const repo = await make({ a: { 'SKILL.md': text } });
    assert.deepEqual(await run(repo), refused('a', "frontmatter is missing or not delimited by '---'"));
  });
}

for (const [label, fields] of [
  ['a block scalar', ['name: a', 'description: |', '  Use when testing.']],
  ['an unknown tag', ['name: a', 'description: !foo x']],
  ['a sequence as a key', ['name: a', 'description: Use when testing.', '? [a, b]', ': x']],
  ['an unquoted yes', ['name: yes', 'description: Use when testing.']],
  ['an unquoted 1e3', ['name: 1e3', 'description: Use when testing.']],
  ['a metadata number', ['name: a', 'description: Use when testing.', 'metadata:', '  version: 1']],
  ['scalar metadata', ['name: a', 'description: Use when testing.', 'metadata: 2024-01-01']],
] as const) {
  test(`frontmatter with ${label} is unreadable, its only finding`, async () => {
    const repo = await make({ a: { 'SKILL.md': skill([...fields]) } });
    assert.deepEqual(await run(repo), refused('a', UNREADABLE));
  });
}

test('CRLF line endings are read, and counted as an LF file', async () => {
  const text = `---\nname: a\ndescription: Use when testing.\nlicense: MIT\n---\n${'x\n'.repeat(494)}`;
  const repo = await make({ a: { 'SKILL.md': text.replaceAll('\n', '\r\n') } });
  assert.deepEqual(await run(repo), { code: 0, lines: ['1 skill(s), 0 error(s), 0 warning(s)'] });
});

test('every skill of this repository is read, with its name equal to its folder', async () => {
  const skills = skillDirs(resolve(import.meta.dirname, '..', '..'));
  assert.ok(skills.length > 0);
  for (const { name, dir } of skills) {
    const frontmatter = readFrontmatter(await readFile(join(dir, 'SKILL.md'), 'utf8'));
    assert.ok(frontmatter.ok, name);
    assert.equal(frontmatter.data.name, name);
  }
});

for (const [label, line] of [
  ['no', []],
  ['a blank', ['license: ""']],
] as const) {
  test(`a skill with ${label} licence is an error`, async () => {
    const lines = ['name: a', 'description: Use when testing.', ...line];
    const repo = await make({ a: { 'SKILL.md': `---\n${lines.join('\n')}\n---\n` } });
    assert.deepEqual(await run(repo), {
      code: 1,
      lines: [
        'error: modules/demo/skills/a/SKILL.md: no license; name one, for example license: MIT',
        '1 skill(s), 1 error(s), 0 warning(s)',
      ],
    });
  });
}

test('this repository and every skill of it are under MIT', async () => {
  const repo = resolve(import.meta.dirname, '..', '..');
  const text = await readFile(join(repo, 'LICENSE'), 'utf8');
  assert.ok(text.startsWith('MIT License\n'));
  assert.ok(text.includes('\nCopyright (c) 2026 Yuriy Nagaev\n'));
  assert.match(await readFile(join(repo, 'README.md'), 'utf8'), /^\[MIT\]\(LICENSE\)$/m);
  for (const { name, dir } of skillDirs(repo)) {
    const frontmatter = readFrontmatter(await readFile(join(dir, 'SKILL.md'), 'utf8'));
    assert.ok(frontmatter.ok && frontmatter.data.license === 'MIT', name);
  }
});

test('name missing prints None and must match its directory', async () => {
  const repo = await make({ a: { 'SKILL.md': skill(['description: Use when testing.']) } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: modules/demo/skills/a/SKILL.md: name is required',
      "error: modules/demo/skills/a/SKILL.md: name 'None' must match its directory 'a'",
      '1 skill(s), 2 error(s), 0 warning(s)',
    ],
  });
});

test('a name of 65 code points is too long', async () => {
  const name = 'a'.repeat(65);
  const repo = await make({ [name]: { 'SKILL.md': skill([`name: ${name}`, 'description: Use when testing.']) } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      `error: modules/demo/skills/${name}/SKILL.md: name '${name}' is longer than 64 characters`,
      `error: .claude-plugin/marketplace.json plugins[0]: name '${name}' is longer than 64 characters`,
      '1 skill(s), 2 error(s), 0 warning(s)',
    ],
  });
});

test('bad name characters are reported for the skill and the entry', async () => {
  const name = 'Bad_Name';
  const repo = await make({ [name]: { 'SKILL.md': skill([`name: ${name}`, 'description: Use when testing.']) } });
  const message = 'must be lowercase a-z, 0-9 and single hyphens, with no leading or trailing hyphen';
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      `error: modules/demo/skills/${name}/SKILL.md: name '${name}' ${message}`,
      `error: .claude-plugin/marketplace.json plugins[0]: name '${name}' ${message}`,
      '1 skill(s), 2 error(s), 0 warning(s)',
    ],
  });
});

test('a block scalar name, which ends with a line break, is unreadable', async () => {
  const repo = await make({
    abc: { 'SKILL.md': skill(['name: |', '  abc', 'description: Use when testing.']) },
  });
  assert.deepEqual(await run(repo), refused('abc', UNREADABLE));
});

test('a reserved prefix is reported for the skill and the entry', async () => {
  const name = 'claude-tool';
  const repo = await make({ [name]: { 'SKILL.md': skill([`name: ${name}`, 'description: Use when testing.']) } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      `error: modules/demo/skills/${name}/SKILL.md: name '${name}' is reserved by Claude Code for plugins`,
      `error: .claude-plugin/marketplace.json plugins[0]: name '${name}' is reserved by Claude Code for plugins`,
      '1 skill(s), 2 error(s), 0 warning(s)',
    ],
  });
});

test('description missing', async () => {
  const repo = await make({ a: { 'SKILL.md': skill(['name: a']) } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: ['error: modules/demo/skills/a/SKILL.md: description is required', '1 skill(s), 1 error(s), 0 warning(s)'],
  });
});

test('a 1025 code point description with an emoji is too long', async () => {
  const description = `Use when ${'a'.repeat(1015)}😀`;
  const repo = await make({ a: { 'SKILL.md': skill(['name: a', `description: ${description}`]) } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: modules/demo/skills/a/SKILL.md: description is 1025 characters (max 1024)',
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('a description that does not start with "Use when" is reported', async () => {
  const repo = await make({ a: { 'SKILL.md': skill(['name: a', 'description: Validates things.']) } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: modules/demo/skills/a/SKILL.md: description must start with "Use when"',
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('a description with < is reported', async () => {
  const repo = await make({ a: { 'SKILL.md': skill(['name: a', 'description: Use when <x> is set.']) } });
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      "error: modules/demo/skills/a/SKILL.md: description must not contain '<' or '>'",
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('non-spec keys are a sorted warning', async () => {
  const repo = await make({
    a: { 'SKILL.md': skill(['name: a', 'description: Use when testing.', 'foo: bar', 'x-y: z']) },
  });
  assert.deepEqual(await run(repo), {
    code: 0,
    lines: [
      "warning: modules/demo/skills/a/SKILL.md: non-spec keys ['foo', 'x-y'] work in Claude Code but are rejected by claude.ai and the Skills API",
      '1 skill(s), 0 error(s), 1 warning(s)',
    ],
  });
});

test('more than 500 lines is a warning', async () => {
  const text = `---\nname: a\ndescription: Use when testing.\nlicense: MIT\n---\n${'x\n'.repeat(495)}`;
  const repo = await make({ a: { 'SKILL.md': text } });
  assert.deepEqual(await run(repo), {
    code: 0,
    lines: [
      'warning: modules/demo/skills/a/SKILL.md: 501 lines; consider moving detail into references/ (guideline is under 500)',
      '1 skill(s), 0 error(s), 1 warning(s)',
    ],
  });
});

test('an unreadable marketplace reports the prefix and continues', async () => {
  const repo = await make({ a: validSkill('a') });
  await rm(join(repo, '.claude-plugin', 'marketplace.json'));
  const result = await run(repo);
  assert.equal(result.code, 1);
  assert.equal(result.lines.length, 3);
  assert.ok(result.lines[0].startsWith('error: .claude-plugin/marketplace.json: cannot read: '));
  assert.deepEqual(result.lines.slice(1), [
    'error: modules/demo/skills/a/: not listed in .claude-plugin/marketplace.json (add an entry, or create skills with: node scripts/skills.mts new)',
    '1 skill(s), 2 error(s), 0 warning(s)',
  ]);
});

test('a version in a marketplace entry is reported', async () => {
  const repo = await make({ a: validSkill('a') });
  await writeMarketplace(repo, [
    {
      name: 'a',
      source: './modules/demo/skills/a',
      description: 'a test skill.',
      category: 'development',
      version: '1.0.0',
    },
  ]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      "error: .claude-plugin/marketplace.json plugins[0]: remove 'version'; release versions exist only in the generated Pages marketplace",
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('a wrong source path is reported', async () => {
  const repo = await make({ a: validSkill('a') });
  await writeMarketplace(repo, [
    { name: 'a', source: './modules/demo/skills/wrong', description: 'a test skill.', category: 'development' },
  ]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      "error: .claude-plugin/marketplace.json plugins[0]: source must be './modules/demo/skills/a', found './modules/demo/skills/wrong'",
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('an object source prints as a Python dict', async () => {
  const repo = await make({ a: validSkill('a') });
  await writeMarketplace(repo, [
    { name: 'a', source: { source: 'github', repo: 'o/r' }, description: 'a test skill.', category: 'development' },
  ]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      "error: .claude-plugin/marketplace.json plugins[0]: source must be './modules/demo/skills/a', found '{'source': 'github', 'repo': 'o/r'}'",
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('an entry with no skill folder is reported', async () => {
  const repo = await make({});
  await writeMarketplace(repo, [
    { name: 'ghost', source: './modules/demo/skills/ghost', description: 'ghost test skill.', category: 'development' },
  ]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: .claude-plugin/marketplace.json plugins[0]: no skill directory modules/*/skills/ghost/',
      '0 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('a marketplace entry without a description is reported', async () => {
  const repo = await make({ a: validSkill('a') });
  await writeMarketplace(repo, [{ name: 'a', source: './modules/demo/skills/a', description: '' }]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: .claude-plugin/marketplace.json plugins[0]: description is required',
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('a duplicate entry is reported once', async () => {
  const repo = await make({ a: validSkill('a') });
  const entry = { name: 'a', source: './modules/demo/skills/a', description: 'a test skill.', category: 'development' };
  await writeMarketplace(repo, [entry, entry]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      "error: .claude-plugin/marketplace.json: plugin 'a' is listed 2 times",
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('a duplicate entry without a name prints None', async () => {
  const repo = await make({});
  const entry = { source: './modules/demo/skills/None', description: 'x' };
  await writeMarketplace(repo, [entry, entry]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: .claude-plugin/marketplace.json plugins[0]: name is required',
      'error: .claude-plugin/marketplace.json plugins[0]: no skill directory modules/*/skills/None/',
      'error: .claude-plugin/marketplace.json plugins[1]: name is required',
      'error: .claude-plugin/marketplace.json plugins[1]: no skill directory modules/*/skills/None/',
      "error: .claude-plugin/marketplace.json: plugin 'None' is listed 2 times",
      '0 skill(s), 5 error(s), 0 warning(s)',
    ],
  });
});

test('an unlisted skill names the Node scaffolding command', async () => {
  const repo = await make({ a: validSkill('a') });
  await writeMarketplace(repo, []);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      'error: modules/demo/skills/a/: not listed in .claude-plugin/marketplace.json (add an entry, or create skills with: node scripts/skills.mts new)',
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('a symlinked skill folder is validated like a real one', async () => {
  const repo = await make({ a: validSkill('a') });
  await mkdir(join(repo, 'real'));
  await rename(join(repo, 'modules', 'demo', 'skills', 'a'), join(repo, 'real', 'a'));
  await symlink(join(repo, 'real', 'a'), join(repo, 'modules', 'demo', 'skills', 'a'), 'dir');
  assert.deepEqual(await run(repo), { code: 0, lines: ['1 skill(s), 0 error(s), 0 warning(s)'] });
});

test('a marketplace source with the old path is reported', async () => {
  const repo = await make({ 'planning/feature-rfc': validSkill('feature-rfc') });
  await writeMarketplace(repo, [
    { name: 'feature-rfc', source: './skills/feature-rfc', description: 'x.', category: 'development' },
  ]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      "error: .claude-plugin/marketplace.json plugins[0]: source must be './modules/planning/skills/feature-rfc', found './skills/feature-rfc'",
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('one skill name in two modules names both paths', async () => {
  const repo = await make({ 'planning/x': validSkill('x'), 'execution/x': validSkill('x') });
  await writeMarketplace(repo, [
    { name: 'x', source: './modules/execution/skills/x', description: 'x.', category: 'development' },
  ]);
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [
      "error: skill 'x' is in two modules: modules/execution/skills/x and modules/planning/skills/x",
      '1 skill(s), 1 error(s), 0 warning(s)',
    ],
  });
});

test('skillDirs walks modules/*/skills/* sorted by module, then name', async () => {
  const repo = await make({
    'b/one': validSkill('one'),
    'a/two': validSkill('two'),
    'a/one-more': validSkill('one-more'),
  });
  await writeFile(join(repo, 'modules', 'repo.json'), '{}\n');
  await mkdir(join(repo, 'modules', 'no-skills'));
  assert.deepEqual(skillDirs(repo), [
    { module: 'a', name: 'one-more', dir: join(repo, 'modules', 'a', 'skills', 'one-more') },
    { module: 'a', name: 'two', dir: join(repo, 'modules', 'a', 'skills', 'two') },
    { module: 'b', name: 'one', dir: join(repo, 'modules', 'b', 'skills', 'one') },
  ]);
});

// -- skill groups -------------------------------------------------------------------------------

const MARKET = '.claude-plugin/marketplace.json';
const MANIFEST = 'groups/g/.claude-plugin/plugin.json';
const MEMBERS = `${MANIFEST}: dependencies must be the skills with the category 'g': a, b`;
const EXACT = `${MANIFEST}: must hold exactly 'name' and 'dependencies'`;

/** A repo with skills a and b in the group g. */
async function grouped(): Promise<string> {
  const repo = await make({ a: validSkill('a'), b: validSkill('b') });
  await writeGroups(repo, { g: ['a', 'b'] });
  return repo;
}

/** Changes the marketplace's entries in place. */
async function editEntries(repo: string, edit: (plugins: any[]) => void): Promise<void> {
  const market = JSON.parse(await readFile(join(repo, MARKET), 'utf8'));
  edit(market.plugins);
  await writeMarketplace(repo, market.plugins);
}

/** Runs validate and asserts that it fails with exactly these errors. */
async function assertErrors(repo: string, errors: string[], skills = 2): Promise<void> {
  assert.deepEqual(await run(repo), {
    code: 1,
    lines: [...errors.map((e) => `error: ${e}`), `${skills} skill(s), ${errors.length} error(s), 0 warning(s)`],
  });
}

const manifest = (repo: string, text: string): Promise<void> => writeFile(join(repo, MANIFEST), text);

test('a valid group passes and is not counted as a skill', async () => {
  assert.deepEqual(await run(await grouped()), { code: 0, lines: ['2 skill(s), 0 error(s), 0 warning(s)'] });
});

const entryCases: [string, (group: any) => void, string[]][] = [
  [
    'a wrong group source',
    (group) => {
      group.source = './groups/other';
    },
    [`${MARKET} plugins[2]: source must be './groups/g', found './groups/other'`],
  ],
  [
    'a wrong group category',
    (group) => {
      group.category = 'x';
    },
    [`${MARKET} plugins[2]: category must be 'g'`],
  ],
  [
    'a version in a group entry',
    (group) => {
      group.version = '1.0.0';
    },
    [`${MARKET} plugins[2]: remove 'version'; release versions exist only in the generated Pages marketplace`],
  ],
];

for (const [label, edit, errors] of entryCases) {
  test(`${label} is reported`, async () => {
    const repo = await grouped();
    await editEntries(repo, (plugins) => edit(plugins[2]));
    await assertErrors(repo, errors);
  });
}

test('a manifest that cannot be read is reported', async () => {
  const repo = await grouped();
  await rm(join(repo, MANIFEST));
  const result = await run(repo);
  assert.equal(result.code, 1);
  assert.ok(result.lines[0].startsWith(`error: ${MANIFEST}: cannot read: `), result.lines[0]);
});

const manifestCases: [string, string, string][] = [
  ['a list', '[]', EXACT],
  ['null', 'null', EXACT],
  ['a string', '"x"', EXACT],
  ['a version key', '{"name":"g","dependencies":["a","b"],"version":"1.0.0"}', EXACT],
  ['no dependencies', '{"name":"g"}', EXACT],
  ['a wrong name', '{"name":"h","dependencies":["a","b"]}', `${MANIFEST}: name must be 'g'`],
  ['a missing member', '{"name":"g","dependencies":["a"]}', MEMBERS],
  ['unsorted members', '{"name":"g","dependencies":["b","a"]}', MEMBERS],
  ['dependencies that are no list', '{"name":"g","dependencies":"a"}', MEMBERS],
];

for (const [label, text, error] of manifestCases) {
  test(`a manifest with ${label} is reported`, async () => {
    const repo = await grouped();
    await manifest(repo, text);
    await assertErrors(repo, [error]);
  });
}

test('a group without members is reported', async () => {
  const repo = await grouped();
  await editEntries(repo, (plugins) => {
    for (const entry of plugins.slice(0, 2)) entry.category = 'x';
  });
  await assertErrors(repo, [`${MARKET} plugins[2]: no skill has the category 'g'`]);
});

test('a group folder without an entry is reported', async () => {
  const repo = await grouped();
  await mkdir(join(repo, 'groups', 'extra'));
  await assertErrors(repo, [`groups/extra/: not listed in ${MARKET}`]);
});

test('a skill named groups is reserved', async () => {
  const repo = await make({ groups: validSkill('groups') });
  await assertErrors(repo, ["skill name 'groups' is reserved: the OpenCode group catalogs use opencode/groups/"], 1);
});

test('a group does not list the skill of its name', async () => {
  const repo = await grouped();
  await editEntries(repo, (plugins) => {
    plugins.splice(0, 1);
    plugins[1].source = './groups/a';
    plugins[1].name = 'a';
    plugins[1].category = 'a';
  });
  const result = await run(repo);
  assert.ok(
    result.lines.includes(
      `error: modules/demo/skills/a/: not listed in ${MARKET} (add an entry, or create skills with: node scripts/skills.mts new)`,
    ),
    result.lines.join('\n'),
  );
});

test('a group named like a skill is listed twice', async () => {
  const repo = await make({ a: validSkill('a'), b: validSkill('b') });
  await writeGroups(repo, { a: ['b'] });
  const result = await run(repo);
  assert.ok(result.lines.includes(`error: ${MARKET}: plugin 'a' is listed 2 times`), result.lines.join('\n'));
});
