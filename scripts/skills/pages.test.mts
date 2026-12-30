// Unit tests for build-pages, ported from Python's BuildPagesTests. Every temp repo lives under
// one mkdtemp directory; nothing here starts another program. build() collects stdout and stderr
// so validate's and build-pages' lines stay out of the test log.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import test, { after } from 'node:test';

import { opencodeSkillRelease } from '../../modules/hook-runtime/src/hook-runtime/lib/opencode-release.mts';
import { MAX_RELEASE_LENGTH } from '../../modules/hook-runtime/src/hook-runtime/lib/release.mts';
import { readFrontmatter } from '../../modules/skill-authoring/api/lib/frontmatter.mts';
import { makeRepo, skillRel, writeDist, writeGroups } from '../../tests/support/skills-repo.mts';
import {
  BuildError,
  buildPages,
  checkPublishPath,
  checkStamps,
  htmlEscape,
  MAX_VERSION_LENGTH,
  STAMP_KEY,
  stampSkill,
} from './pages.mts';
import { pyRepr } from './pyformat.mts';
import { loadYaml } from './yaml.mts';

const DEMO_SKILL_MD = '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\n---\n# Demo\n';
const yaml = await loadYaml();

const root = await mkdtemp(join(tmpdir(), 'pages-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

type Built = { code: number; stdout: string; stderr: string; output: string };

/**
 * Runs buildPages with console.log and console.error replaced, then restores them. It first writes the
 * fixture's dist/skills/ from its skill folders, as the build would; `dist: false` leaves dist/ as it is.
 */
async function build(
  version: string,
  out: string,
  slug: string,
  repo: string,
  { dist = true }: { dist?: boolean } = {},
): Promise<Built> {
  if (dist) writeDist(repo);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => stdout.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => stderr.push(args.map(String).join(' '));
  try {
    const code = await buildPages(version, out, slug, repo);
    const stdoutText = stdout.length > 0 ? `${stdout.join('\n')}\n` : '';
    const stderrText = stderr.length > 0 ? `${stderr.join('\n')}\n` : '';
    return { code, stdout: stdoutText, stderr: stderrText, output: stdoutText + stderrText };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

/** A valid one-skill repo, with extra files written under the skill folder. */
async function demoRepo(extra: Record<string, string> = {}): Promise<string> {
  const files = { 'SKILL.md': DEMO_SKILL_MD, 'references/a.md': 'reference\n', ...extra };
  return makeRepo(await mkdtemp(join(root, 'repo-')), { 'demo-skill': files });
}

/** An output path that does not exist yet, in a fresh parent folder. */
async function outDir(): Promise<string> {
  return join(await mkdtemp(join(root, 'out-')), 'site');
}

/** Replaces the repo's marketplace plugin list, keeping the rest of the manifest. */
function setPlugins(repo: string, plugins: unknown[]): void {
  const path = join(repo, '.claude-plugin', 'marketplace.json');
  const market = JSON.parse(readFileSync(path, 'utf8'));
  market.plugins = plugins;
  writeFileSync(path, `${JSON.stringify(market, null, 2)}\n`);
}

/** Every file under dir, as absolute paths. */
function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

/** Every file under dir as POSIX paths relative to dir. */
function relativeFiles(dir: string): string[] {
  return walk(dir).map((file) => relative(dir, file).split(sep).join('/'));
}

/** The .build-* leftovers next to out, as the Python case checked. */
function buildLeftovers(out: string): string[] {
  const parent = resolve(out, '..');
  return readdirSync(parent).filter((name) => name.startsWith('.build-'));
}

// -- the catalog -----------------------------------------------------------------------------

test('writes the opencode catalog with stable bytes', async () => {
  const repo = await demoRepo();
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const expected = {
    skills: [{ name: 'demo-skill', version: '0.2.0', files: ['SKILL.md', 'references/a.md'] }],
  };
  const text = readFileSync(join(out, 'opencode', 'index.json'), 'utf8');
  assert.deepEqual(JSON.parse(text), expected);
  assert.equal(text, `${JSON.stringify(expected, null, 2)}\n`);
});

test('copies skill files byte for byte', async () => {
  const repo = await demoRepo();
  const out = await outDir();
  assert.equal((await build('0.2.0', out, 'o/r', repo)).code, 0);
  // SKILL.md is the stamped exception; 'stamps a skill without metadata' pins its exact bytes.
  for (const rel of ['references/a.md']) {
    const source = readFileSync(join(repo, skillRel('demo-skill'), rel));
    const copy = readFileSync(join(out, 'opencode', 'demo-skill', rel));
    assert.deepEqual(copy, source, rel);
  }
});

test('skips hidden files and __pycache__', async () => {
  const repo = await demoRepo({ '.hidden': 'x\n', '__pycache__/x.pyc': 'x\n' });
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const index = JSON.parse(readFileSync(join(out, 'opencode', 'index.json'), 'utf8'));
  assert.deepEqual(index.skills[0].files, ['SKILL.md', 'references/a.md']);
  assert.equal(readdirSync(join(out, 'opencode', 'demo-skill')).includes('.hidden'), false);
  assert.equal(readdirSync(join(out, 'opencode', 'demo-skill')).includes('__pycache__'), false);
});

test('publishes the built tool files the fixture dist/ holds', async () => {
  const repo = await demoRepo();
  writeDist(repo);
  const cli = join(repo, 'dist', 'skills', 'demo-skill', 'assets', 'tool', 'cli.mjs');
  mkdirSync(join(cli, '..'), { recursive: true });
  writeFileSync(cli, 'export {};\n');
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo, { dist: false });
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(readFileSync(join(out, 'opencode', 'demo-skill', 'assets', 'tool', 'cli.mjs')), readFileSync(cli));
  const index = JSON.parse(readFileSync(join(out, 'opencode', 'index.json'), 'utf8'));
  assert.ok(index.skills[0].files.includes('assets/tool/cli.mjs'), JSON.stringify(index));
});

test('fails naming pnpm run build when the fixture has no dist/', async () => {
  const repo = await demoRepo();
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo, { dist: false });
  assert.equal(result.code, 1, result.output);
  assert.ok(result.stderr.includes('pnpm run build'), result.output);
  assert.equal(statSync(out, { throwIfNoEntry: false }), undefined);
});

test('the stamped SKILL.md differs from the built one only by the stamp', async () => {
  const repo = await demoRepo();
  const out = await outDir();
  assert.equal((await build('0.9.0', out, 'o/r', repo)).code, 0);
  const built = readFileSync(join(repo, 'dist', 'skills', 'demo-skill', 'SKILL.md'), 'utf8');
  const stamped = readFileSync(join(out, 'opencode', 'demo-skill', 'SKILL.md'), 'utf8');
  assert.equal(stamped.replace(`metadata:\n  ${STAMP_KEY}: "0.9.0"\n`, ''), built);
});

// -- the release stamp -----------------------------------------------------------------------

/** Builds a one-skill repo whose SKILL.md is source at 0.9.0, returning the catalog SKILL.md. */
async function builtSkillMd(source: string): Promise<string> {
  const repo = await demoRepo({ 'SKILL.md': source });
  const out = await outDir();
  const result = await build('0.9.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  return readFileSync(join(out, 'opencode', 'demo-skill', 'SKILL.md'), 'utf8');
}

/**
 * Asserts that a build of a one-skill repo whose SKILL.md is source stops in validate with the finding
 * that names the skill, and leaves neither an output directory nor a temporary one.
 */
async function assertBuildRefused(label: string, source: string): Promise<void> {
  const out = await outDir();
  const result = await build('0.9.0', out, 'o/r', await demoRepo({ 'SKILL.md': source }));
  assert.equal(result.code, 1, `${label}: ${result.output}`);
  const finding = 'error: modules/demo/skills/demo-skill/SKILL.md: frontmatter uses YAML this check does not read\n';
  assert.ok(result.stdout.startsWith(finding), `${label}: ${result.output}`);
  assert.equal(result.stderr, '', label);
  assertNothingLeft(out, label);
}

/** Asserts that a failed build left neither the output directory nor a temporary one. */
function assertNothingLeft(out: string, label: string): void {
  assert.equal(statSync(out, { throwIfNoEntry: false }), undefined, `${label}: left an output directory`);
  assert.deepEqual(buildLeftovers(out), [], `${label}: left a temporary directory`);
}

/** Asserts that stampSkill rejects text with a BuildError whose message names where. */
function assertStampFails(text: string, where: string): void {
  assert.throws(
    () => stampSkill(Buffer.from(text), '0.9.0', where, yaml),
    (error: unknown): boolean => error instanceof BuildError && error.message.includes(where),
  );
}

/** Asserts stampSkill refuses a metadata key spelling the runtime reader could not find. */
function assertKeyRefused(text: string, where = 'demo-skill'): void {
  assert.throws(
    () => stampSkill(Buffer.from(text), '0.9.0', where, yaml),
    (error: unknown): boolean =>
      error instanceof BuildError && error.message === `${where}: the metadata key must be written as 'metadata'`,
  );
}

/** stampSkill's bytes as UTF-8 text, for the ASCII fixtures below. */
function stampText(text: string, where = 'demo-skill'): string {
  return stampSkill(Buffer.from(text), '0.9.0', where, yaml).toString('utf8');
}

/** Parses the frontmatter of a stamped output, asserting that it is valid YAML. */
function stampedFrontmatter(output: string): unknown {
  const start = output.indexOf('\n') + 1;
  const end = output.indexOf('\n---', start);
  const doc = yaml.parseDocument(output.slice(start, end), { uniqueKeys: false });
  assert.deepEqual(doc.errors, []);
  return doc.toJS();
}

/** The metadata keys of a stamped output, in the order they are parsed. */
function metadataKeys(output: string): string[] {
  const { metadata } = stampedFrontmatter(output) as { metadata: Record<string, string> };
  return Object.keys(metadata);
}

test('stamps a skill without metadata', async () => {
  const repo = await demoRepo();
  const out = await outDir();
  const result = await build('0.9.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const stamped = join(out, 'opencode', 'demo-skill', 'SKILL.md');
  assert.equal(
    readFileSync(stamped, 'utf8'),
    '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nmetadata:\n' +
      '  agentic-development-skills-release: "0.9.0"\n---\n# Demo\n',
  );
  const frontmatter = readFrontmatter(readFileSync(stamped, 'utf8'));
  assert.ok(frontmatter.ok);
  assert.deepEqual(frontmatter.data.metadata, { 'agentic-development-skills-release': '0.9.0' });
  assert.equal(readFileSync(join(repo, skillRel('demo-skill'), 'SKILL.md'), 'utf8'), DEMO_SKILL_MD);
});

test('stamps block metadata as its first entry', async () => {
  const source =
    '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nmetadata:\n    owner: team\n---\n# Demo\n';
  const output = await builtSkillMd(source);
  assert.ok(output.includes('metadata:\n    agentic-development-skills-release: "0.9.0"\n    owner: team\n'), output);
  assert.equal(
    output,
    source.replace(
      'metadata:\n    owner: team\n',
      'metadata:\n    agentic-development-skills-release: "0.9.0"\n    owner: team\n',
    ),
  );
});

test('keeps CRLF line endings', async () => {
  const source =
    '---\r\nname: demo-skill\r\ndescription: Use when testing build-pages.\r\nlicense: MIT\r\n---\r\n# Demo\r\n';
  const output = await builtSkillMd(source);
  const stampLines = 'metadata:\r\n  agentic-development-skills-release: "0.9.0"\r\n';
  assert.ok(output.includes(stampLines), output);
  assert.equal(output.replace(stampLines, ''), source);
});

test('ignores metadata in the body', async () => {
  const source =
    '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\n---\n# Demo\n\nmetadata:\n  owner: docs\n';
  const output = await builtSkillMd(source);
  assert.equal(
    output,
    '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nmetadata:\n' +
      '  agentic-development-skills-release: "0.9.0"\n---\n# Demo\n\nmetadata:\n  owner: docs\n',
  );
});

test('stamps a mixed-line-ending skill', async () => {
  const source =
    '---\nname: demo-skill\ndescription: Use when testing build-pages.\r\nlicense: MIT\r\n---\r\n# Demo\r\n';
  const output = await builtSkillMd(source);
  assert.equal(
    output,
    '---\nname: demo-skill\ndescription: Use when testing build-pages.\r\nlicense: MIT\r\nmetadata:\n' +
      '  agentic-development-skills-release: "0.9.0"\n---\r\n# Demo\r\n',
  );
});

test('keeps body bytes that are not UTF-8', async () => {
  const repo = await demoRepo();
  const source = Buffer.concat([
    Buffer.from(
      '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\n---\n# Demo\n',
      'latin1',
    ),
    Buffer.from([0x80, 0x0a]),
  ]);
  writeFileSync(join(repo, skillRel('demo-skill'), 'SKILL.md'), source);
  const out = await outDir();
  const result = await build('0.9.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const close = source.indexOf('\n---') + 1;
  const stamp = Buffer.from('metadata:\n  agentic-development-skills-release: "0.9.0"\n');
  assert.deepEqual(
    readFileSync(join(out, 'opencode', 'demo-skill', 'SKILL.md')),
    Buffer.concat([source.subarray(0, close), stamp, source.subarray(close)]),
  );
});

test('copies other files byte for byte', async () => {
  // assets/tool.mjs carries non-ASCII bytes; the copy must keep them.
  const repo = await demoRepo({ 'assets/tool.mjs': 'export const dash = "—";\n' });
  const out = await outDir();
  const result = await build('0.9.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  for (const rel of ['references/a.md', 'assets/tool.mjs']) {
    const source = readFileSync(join(repo, skillRel('demo-skill'), rel));
    assert.deepEqual(readFileSync(join(out, 'opencode', 'demo-skill', rel)), source, rel);
  }
});

test('stampSkill stamps a metadata block behind a byte order mark without a duplicate key', async () => {
  const source =
    '---\n\uFEFFmetadata:\n  owner: team\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\n---\n# Demo\n';
  await assertBuildRefused('byte order mark', source);
  const output = stampText(source);
  assert.equal(output, source.replace('metadata:\n', 'metadata:\n  agentic-development-skills-release: "0.9.0"\n'));
  // One metadata key: a duplicate would let the later block hide the original owner.
  assert.deepEqual(output.match(/metadata:/g), ['metadata:']);
  assert.deepEqual(stampedFrontmatter(output), {
    metadata: { 'agentic-development-skills-release': '0.9.0', owner: 'team' },
    name: 'demo-skill',
    description: 'Use when testing build-pages.',
    license: 'MIT',
  });
});

test('stampSkill places the stamp after multi-byte frontmatter text', () => {
  const text = '---\nname: demo-skill\ndescription: Use when testing — with an em dash.\nlicense: MIT\n---\n# Demo\n';
  const output = stampText(text);
  assert.equal(output, text.replace('\n---\n', '\nmetadata:\n  agentic-development-skills-release: "0.9.0"\n---\n'));
  assert.deepEqual(stampedFrontmatter(output), {
    name: 'demo-skill',
    description: 'Use when testing — with an em dash.',
    license: 'MIT',
    metadata: { 'agentic-development-skills-release': '0.9.0' },
  });
});

test('stampSkill rejects a stamp brought in by a merge', () => {
  assertStampFails(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nbase: &base\n' +
      '  agentic-development-skills-release: "0.1.0"\nmetadata:\n  <<: *base\n  owner: team\n---\n# Demo\n',
    'demo-skill',
  );
});

test('stampSkill rejects flow-style metadata', () => {
  for (const value of ['{owner: team}', '{}']) {
    assertStampFails(
      `---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata: ${value}\n---\n# Demo\n`,
      'demo-skill',
    );
  }
});

test('stampSkill rejects an already stamped skill', () => {
  assertStampFails(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n' +
      '  agentic-development-skills-release: "0.1.0"\n---\n# Demo\n',
    'demo-skill',
  );
});

test('stampSkill rejects text without frontmatter', () => {
  assertStampFails('# Demo\n', 'demo-skill');
});

test('stampSkill treats a commented metadata line as block style', () => {
  const text = '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata: # note\n---\n# Demo\n';
  assert.equal(
    stampText(text),
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata: # note\n' +
      '  agentic-development-skills-release: "0.9.0"\n---\n# Demo\n',
  );
});

test('stampSkill places the stamp after the header, before comments', () => {
  const text =
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  # note\n\n    owner: team\n---\n';
  assert.equal(
    stampText(text),
    text.replace('metadata:\n', 'metadata:\n    agentic-development-skills-release: "0.9.0"\n'),
  );
});

test('stampSkill ignores the stamp key in a block scalar', () => {
  const text = '---\nname: demo-skill\ndescription: |\n  agentic-development-skills-release: "1.0.0"\n---\n# Demo\n';
  assert.equal(
    stampText(text),
    text.replace('\n---\n', '\nmetadata:\n  agentic-development-skills-release: "0.9.0"\n---\n'),
  );
});

test('stampSkill ignores an indented stamp key outside metadata', () => {
  const text =
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  owner: team\nnotes: |\n' +
    '  agentic-development-skills-release: "1.0.0"\n---\n';
  assert.equal(
    stampText(text),
    text.replace('metadata:\n', 'metadata:\n  agentic-development-skills-release: "0.9.0"\n'),
  );
});

test('stampSkill recognizes a quoted metadata key', () => {
  for (const key of ['"metadata"', "'metadata'"]) {
    const text = `---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n${key}:\n  owner: team\n---\n# Demo\n`;
    assert.equal(
      stampText(text),
      `---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n${key}:\n` +
        '  agentic-development-skills-release: "0.9.0"\n  owner: team\n---\n# Demo\n',
      key,
    );
  }
});

test('stampSkill rejects a quoted existing stamp', () => {
  for (const key of ['"agentic-development-skills-release"', "'agentic-development-skills-release'"]) {
    assertStampFails(
      `---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  ${key}: "0.1.0"\n---\n# Demo\n`,
      'demo-skill',
    );
  }
});

test('stampSkill rejects an escaped metadata key', () => {
  assertKeyRefused(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n"metadat\\x61":\n  owner: team\n---\n# Demo\n',
  );
});

test('stampSkill rejects a two-line explicit metadata key', () => {
  assertKeyRefused(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n?\n  metadata\n:\n  owner: team\n---\n# Demo\n',
  );
});

test('stampSkill rejects an escaped existing stamp', () => {
  assertStampFails(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n' +
      '  "agentic-development-skills-releas\\x65": "0.1.0"\n---\n# Demo\n',
    'demo-skill',
  );
});

test('stampSkill keeps a standalone anchor property line', () => {
  const text =
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  &details\n  owner: team\n---\n# Demo\n';
  const output = stampText(text);
  assert.equal(output, text.replace('  &details\n', '  &details\n  agentic-development-skills-release: "0.9.0"\n'));
  assert.deepEqual(metadataKeys(output), ['agentic-development-skills-release', 'owner']);
});

test('stampSkill keeps a standalone tag property line', () => {
  const text =
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  !!map\n  owner: team\n---\n# Demo\n';
  const output = stampText(text);
  assert.equal(output, text.replace('  !!map\n', '  !!map\n  agentic-development-skills-release: "0.9.0"\n'));
  assert.deepEqual(metadataKeys(output), ['agentic-development-skills-release', 'owner']);
});

test('stampSkill rejects a populated explicit metadata key', () => {
  assertKeyRefused(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n? metadata\n:\n  owner: team\n---\n# Demo\n',
  );
});

test('stampSkill rejects an empty explicit metadata key', () => {
  assertKeyRefused('---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n? metadata\n:\n---\n# Demo\n');
});

test('stampSkill rejects a compact explicit metadata value', () => {
  assertKeyRefused(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n? metadata\n: owner: team\n---\n# Demo\n',
  );
  assertKeyRefused(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n? metadata\n: owner: team\n  size: 3\n---\n# Demo\n',
  );
});

test('stampSkill rejects a CRLF compact explicit metadata value', () => {
  assertKeyRefused(
    '---\r\nname: demo-skill\r\ndescription: Use when testing.\r\nlicense: MIT\r\n? metadata\r\n: owner: team\r\n---\r\n# Demo\r\n',
  );
});

test('stampSkill keeps an anchor or tag on the metadata header', () => {
  for (const header of ['metadata: &details', 'metadata: !!map', 'metadata: &a !!map']) {
    const text = `---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n${header}\n  owner: team\n---\n# Demo\n`;
    const output = stampText(text);
    assert.equal(
      output,
      text.replace(`${header}\n`, `${header}\n  agentic-development-skills-release: "0.9.0"\n`),
      header,
    );
    assert.deepEqual(metadataKeys(output), ['agentic-development-skills-release', 'owner']);
  }
});

test('stampSkill rejects a property on a compact metadata key', () => {
  for (const entry of ['&own owner: team', '!!str owner: team']) {
    assertStampFails(
      `---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n? metadata\n: ${entry}\n  size: "3"\n---\n# Demo\n`,
      'demo-skill',
    );
  }
});

test('stampSkill rejects an explicit existing stamp', () => {
  assertStampFails(
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n' +
      '  ? agentic-development-skills-release\n  : "0.1.0"\n---\n# Demo\n',
    'demo-skill',
  );
});

test('stampSkill keeps a single-line explicit child key valid', () => {
  const text =
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  ? owner\n  : team\n---\n# Demo\n';
  const output = stampText(text);
  assert.equal(output, text.replace('metadata:\n', 'metadata:\n  agentic-development-skills-release: "0.9.0"\n'));
  assert.deepEqual(stampedFrontmatter(output), {
    name: 'demo-skill',
    description: 'Use when testing.',
    license: 'MIT',
    metadata: { 'agentic-development-skills-release': '0.9.0', owner: 'team' },
  });
});

test('stampSkill keeps a multiline explicit child key valid', () => {
  const text =
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  ?\n    owner\n  : team\n---\n# Demo\n';
  const output = stampText(text);
  assert.equal(output, text.replace('metadata:\n', 'metadata:\n  agentic-development-skills-release: "0.9.0"\n'));
  assert.deepEqual(stampedFrontmatter(output), {
    name: 'demo-skill',
    description: 'Use when testing.',
    license: 'MIT',
    metadata: { 'agentic-development-skills-release': '0.9.0', owner: 'team' },
  });
});

test('stampSkill rejects a non-mapping metadata value', () => {
  for (const value of ['null', '~', 'foo', '[a, b]']) {
    assertStampFails(
      `---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata: ${value}\n---\n# Demo\n`,
      'demo-skill',
    );
  }
});

test('stampSkill rejects a delimiter prefix as the closing line', () => {
  assertStampFails('---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n---junk\n', 'demo-skill');
});

test('stampSkill accepts whitespace after the closing delimiter', () => {
  const text = '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n---  \n# Demo\n';
  assert.equal(
    stampText(text),
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n' +
      '  agentic-development-skills-release: "0.9.0"\n---  \n# Demo\n',
  );
});

test('stampSkill ignores the stamp key in a metadata block scalar', () => {
  const text =
    '---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\nmetadata:\n  note: |\n' +
    '    agentic-development-skills-release: "1.0.0"\n---\n# Demo\n';
  assert.equal(
    stampText(text),
    text.replace('metadata:\n', 'metadata:\n  agentic-development-skills-release: "0.9.0"\n'),
  );
});

test('stampSkill preserves mixed line endings', () => {
  const text = '---\nname: demo-skill\ndescription: Use when testing.\r\nlicense: MIT\r\n---\r\n# Demo\r\n';
  assert.equal(
    stampText(text),
    '---\nname: demo-skill\ndescription: Use when testing.\r\nlicense: MIT\r\nmetadata:\n' +
      '  agentic-development-skills-release: "0.9.0"\n---\r\n# Demo\r\n',
  );
});

test('stampSkill keeps every source byte', () => {
  const source = Buffer.concat([
    Buffer.from('---\nname: demo-skill\ndescription: Use when testing.\nlicense: MIT\n---\n# Demo\n', 'latin1'),
    Buffer.from([0x80, 0x0a]),
  ]);
  const close = source.indexOf('\n---') + 1;
  const stamp = Buffer.from('metadata:\n  agentic-development-skills-release: "0.9.0"\n');
  const output = stampSkill(source, '0.9.0', 'demo-skill', yaml);
  assert.deepEqual(output, Buffer.concat([source.subarray(0, close), stamp, source.subarray(close)]));
  assert.ok(output.includes(0x80), 'the raw 0x80 byte was replaced');
});

test('checkStamps rejects a stamp that does not read back', async () => {
  const opencode = await mkdtemp(join(root, 'stamps-'));
  const path = join(opencode, 'demo-skill', 'SKILL.md');
  mkdirSync(join(opencode, 'demo-skill'), { recursive: true });
  const expected = { name: 'BuildError', message: 'demo-skill: the release stamp does not read back' };
  // A read that fails outright is a failed stamp check too.
  assert.throws(() => checkStamps(opencode, ['demo-skill'], '0.9.0'), expected);
  writeFileSync(path, DEMO_SKILL_MD);
  assert.throws(() => checkStamps(opencode, ['demo-skill'], '0.9.0'), expected);
  writeFileSync(path, stampSkill(Buffer.from(DEMO_SKILL_MD), '0.9.0', 'demo-skill', yaml));
  assert.throws(() => checkStamps(opencode, ['demo-skill'], '1.0.0'), expected);
  checkStamps(opencode, ['demo-skill'], '0.9.0');
});

test('a stamp failure leaves no catalog', async () => {
  const source =
    '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nmetadata:\n' +
    '  agentic-development-skills-release: "0.1.0"\n---\n# Demo\n';
  const out = await outDir();
  const result = await build('0.9.0', out, 'o/r', await demoRepo({ 'SKILL.md': source }));
  assert.equal(result.code, 1, result.output);
  assert.ok(result.stderr.includes('demo-skill'), result.output);
  assertNothingLeft(out, 'stamp');
});

test('metadata that validate does not read never reaches the stamp, which refuses it too', async () => {
  const cases: [string, string][] = [
    [
      'flow',
      '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nmetadata: {owner: team}\n---\n# Demo\n',
    ],
    ['prefix', '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\n---junk\n'],
    [
      'null',
      '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nmetadata: null\n---\n# Demo\n',
    ],
    [
      'merge',
      '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nbase: &base\n' +
        '  agentic-development-skills-release: "0.1.0"\nmetadata:\n  <<: *base\n  owner: team\n---\n# Demo\n',
    ],
    [
      'compact-anchor',
      '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\n? metadata\n' +
        ': &own owner: team\n  size: "3"\n---\n# Demo\n',
    ],
  ];
  for (const [label, source] of cases) {
    await assertBuildRefused(label, source);
    assertStampFails(source, 'demo-skill');
  }
});

test('rejects frontmatter layouts the stamp cannot place', async () => {
  const cases: [string, string, string][] = [
    [
      'indented',
      '---\n  name: demo-skill\n  description: Use when testing build-pages.\n  license: MIT\n---\n# Demo\n',
      'unsupported frontmatter layout: the mapping must start at column 0 and must not use a document end marker',
    ],
    [
      'end-marker',
      '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\n...\n---\n# Demo\n',
      'unsupported frontmatter layout: the mapping must start at column 0 and must not use a document end marker',
    ],
    [
      'flow',
      '---\n{name: demo-skill, description: Use when testing build-pages., license: MIT}\n---\n# Demo\n',
      'unsupported frontmatter layout: the mapping must be written in block style',
    ],
    [
      'duplicate',
      '---\nname: demo-skill\ndescription: Use when testing build-pages.\nlicense: MIT\nmetadata:\n  owner: team\n' +
        'metadata:\n  other: y\n---\n# Demo\n',
      "frontmatter has more than one 'metadata' key",
    ],
  ];
  for (const [label, source, message] of cases) {
    await assertBuildRefused(label, source);
    assert.throws(
      () => stampSkill(Buffer.from(source), '0.9.0', 'demo-skill', yaml),
      { name: 'BuildError', message: `demo-skill: ${message}` },
      label,
    );
  }
});

test('the runtime reads the stamp the build writes', async () => {
  const out = await outDir();
  const result = await build('0.9.0', out, 'o/r', await demoRepo());
  assert.equal(result.code, 0, result.output);
  // OpenCode keeps each catalog in a folder named with the sha1 of its URL, the one index.html lists.
  const catalog = createHash('sha1').update('https://o.github.io/r/opencode/').digest('hex');
  const cache = join(root, 'cache');
  cpSync(join(out, 'opencode', 'demo-skill'), join(cache, 'opencode', 'skills', catalog, 'demo-skill'), {
    recursive: true,
  });
  assert.equal(opencodeSkillRelease({ XDG_CACHE_HOME: cache }), '0.9.0');
});

test('finds skills in every module and publishes them flat, sorted by name', async () => {
  const skillMd = (name: string): string => `---\nname: ${name}\ndescription: Use when testing.\nlicense: MIT\n---\n`;
  const repo = await makeRepo(await mkdtemp(join(root, 'repo-')), {
    'planning/alpha': { 'SKILL.md': skillMd('alpha') },
    'onboarding/beta': { 'SKILL.md': skillMd('beta'), 'references/b.md': 'b\n' },
  });
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const index = JSON.parse(readFileSync(join(out, 'opencode', 'index.json'), 'utf8'));
  assert.deepEqual(index.skills, [
    { name: 'alpha', version: '0.2.0', files: ['SKILL.md'] },
    { name: 'beta', version: '0.2.0', files: ['SKILL.md', 'references/b.md'] },
  ]);
  assert.deepEqual(relativeFiles(join(out, 'opencode')).sort(), [
    'alpha/SKILL.md',
    'beta/SKILL.md',
    'beta/references/b.md',
    'index.json',
  ]);
  const generated = JSON.parse(readFileSync(join(out, 'claude', 'marketplace.json'), 'utf8'));
  const paths = generated.plugins.map((entry: any) => [entry.name, entry.source.path]);
  assert.deepEqual(paths, [
    ['alpha', 'skills/alpha'],
    ['beta', 'skills/beta'],
  ]);
});

// -- Claude marketplace and index ------------------------------------------------------------

test('writes the Claude marketplace with every field', async () => {
  const repo = await demoRepo();
  const path = join(repo, '.claude-plugin', 'marketplace.json');
  const market = JSON.parse(readFileSync(path, 'utf8'));
  market.description = 'Test marketplace.';
  market.plugins[0].tags = ['demo', 'test'];
  writeFileSync(path, `${JSON.stringify(market, null, 2)}\n`);

  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const generated = JSON.parse(readFileSync(join(out, 'claude', 'marketplace.json'), 'utf8'));
  assert.deepEqual(Object.keys(generated), ['name', 'owner', 'description', 'plugins']);
  assert.equal(generated.name, market.name);
  assert.deepEqual(generated.owner, market.owner);
  assert.equal(generated.description, market.description);
  const source = market.plugins[0];
  const entry = generated.plugins[0];
  assert.deepEqual(Object.keys(entry), ['name', 'description', 'category', 'tags', 'version', 'source']);
  assert.equal(entry.description, source.description);
  assert.equal(entry.category, source.category);
  assert.deepEqual(entry.tags, source.tags);
  assert.equal(entry.version, '0.2.0');
  assert.deepEqual(entry.source, {
    source: 'git-subdir',
    url: 'https://github.com/o/r.git',
    path: 'skills/demo-skill',
    ref: 'dist-v0.2.0',
  });
});

test('index lists the skills and the install snippets', async () => {
  const repo = await demoRepo();
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const page = readFileSync(join(out, 'index.html'), 'utf8');
  for (const text of [
    'demo-skill',
    '0.2.0',
    'https://o.github.io/r/opencode/',
    'https://o.github.io/r/claude/marketplace.json',
  ]) {
    assert.ok(page.includes(text), text);
  }
  assert.ok(page.includes('<h1>test-marketplace</h1>'));
});

test('lowercases only the owner in the index base url', async () => {
  const cases = [
    ['o/r', 'https://o.github.io/r/'],
    ['Raidenyn/agentic-development-skills', 'https://raidenyn.github.io/agentic-development-skills/'],
    ['Raidenyn/Agentic-Skills', 'https://raidenyn.github.io/Agentic-Skills/'],
  ];
  for (const [slug, base] of cases) {
    const out = await outDir();
    const result = await build('0.2.0', out, slug, await demoRepo());
    assert.equal(result.code, 0, result.output);
    assert.ok(readFileSync(join(out, 'index.html'), 'utf8').includes(base), slug);
  }
});

test('writes no hidden files into the output', async () => {
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', await demoRepo());
  assert.equal(result.code, 0, result.output);
  for (const rel of ['index.html', 'claude/marketplace.json', 'opencode/index.json']) {
    assert.ok(statSync(join(out, rel)).isFile(), rel);
  }
  const hidden = relativeFiles(out).filter((rel) => rel.split('/').some((part) => part.startsWith('.')));
  assert.deepEqual(hidden, []);
});

// -- publish path and skill files ------------------------------------------------------------

test('fails on a symlinked skill file', async () => {
  const repo = await demoRepo();
  symlinkSync('SKILL.md', join(repo, skillRel('demo-skill'), 'link.md'));
  const result = await build('0.2.0', await outDir(), 'o/r', repo);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('symlink'), result.output);
});

test('fails naming a file with a #', async () => {
  const repo = await demoRepo({ 'a#b.md': 'x\n' });
  const result = await build('0.2.0', await outDir(), 'o/r', repo);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('a#b.md'), result.output);
});

test('fails naming a hidden symlink', async () => {
  const repo = await demoRepo();
  symlinkSync('../x', join(repo, skillRel('demo-skill'), '.env'));
  const result = await build('0.2.0', await outDir(), 'o/r', repo);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('.env'), result.output);
  assert.ok(result.stderr.includes('symlink'), result.output);
});

test('checkPublishPath messages use Python repr', () => {
  assert.throws(() => checkPublishPath('..'), {
    name: 'BuildError',
    message: "..: path segment '..' is not allowed",
  });
  assert.throws(() => checkPublishPath('a/\\'), {
    name: 'BuildError',
    message: `a/\\: ${pyRepr('\\')} is not allowed in a published path`,
  });
  assert.ok(pyRepr('\\') === "'\\\\'");
});

test('htmlEscape escapes quotes and ampersands', () => {
  assert.equal(htmlEscape(`<a href='x'>&"`), '&lt;a href=&#x27;x&#x27;&gt;&amp;&quot;');
});

// -- consistency checks ----------------------------------------------------------------------

test('fails when there are no skills', async () => {
  const repo = await makeRepo(await mkdtemp(join(root, 'repo-')), {});
  const result = await build('0.2.0', await outDir(), 'o/r', repo);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, 'error: no skills found\n');
  assert.ok(result.stdout.includes('0 skill(s), 0 error(s), 0 warning(s)'), result.output);
});

test('fails naming an unlisted skill in validate output', async () => {
  const repo = await demoRepo();
  setPlugins(repo, []);
  const result = await build('0.2.0', await outDir(), 'o/r', repo);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, '');
  assert.ok(result.stdout.includes('demo-skill'), result.output);
});

test('fails naming an entry without a skill folder', async () => {
  const repo = await makeRepo(await mkdtemp(join(root, 'repo-')), {});
  setPlugins(repo, [{ name: 'ghost-skill', source: './modules/demo/skills/ghost-skill', description: 'Ghost.' }]);
  const result = await build('0.2.0', await outDir(), 'o/r', repo);
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes('ghost-skill'), result.output);
});

test('fails naming a skill without SKILL.md', async () => {
  const repo = await makeRepo(await mkdtemp(join(root, 'repo-')), {
    'demo-skill': { 'references/a.md': 'reference\n' },
  });
  const result = await build('0.2.0', await outDir(), 'o/r', repo);
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes('demo-skill'), result.output);
});

// -- output directory ------------------------------------------------------------------------

test('uses an existing empty output directory', async () => {
  const out = await outDir();
  mkdirSync(out);
  const result = await build('0.2.0', out, 'o/r', await demoRepo());
  assert.equal(result.code, 0, result.output);
  assert.ok(statSync(join(out, 'opencode', 'index.json')).isFile());
});

test('output directory is world readable', async () => {
  for (const precreate of [false, true]) {
    const out = await outDir();
    if (precreate) mkdirSync(out);
    const result = await build('0.2.0', out, 'o/r', await demoRepo());
    assert.equal(result.code, 0, result.output);
    assert.equal(statSync(out).mode & 0o005, 0o005);
  }
});

test('output directory mode is 0755', async () => {
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', await demoRepo());
  assert.equal(result.code, 0, result.output);
  assert.equal(statSync(out).mode & 0o777, 0o755);
});

test('copied files do not keep the executable bit', async () => {
  const repo = await demoRepo({ 'references/run.sh': '#!/bin/sh\necho hi\n' });
  chmodSync(join(repo, skillRel('demo-skill'), 'references', 'run.sh'), 0o755);
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const copied = join(out, 'opencode', 'demo-skill', 'references', 'run.sh');
  assert.equal(statSync(copied).mode & 0o111, 0);
  assert.deepEqual(readFileSync(copied), readFileSync(join(repo, skillRel('demo-skill'), 'references', 'run.sh')));
});

test('fails on a non-empty output directory and keeps it', async () => {
  const out = await outDir();
  mkdirSync(out);
  writeFileSync(join(out, 'keep.txt'), 'keep\n');
  const result = await build('0.2.0', out, 'o/r', await demoRepo());
  assert.equal(result.code, 1);
  assert.equal(result.stderr, `error: output directory not empty: ${out}\n`);
  assert.equal(readFileSync(join(out, 'keep.txt'), 'utf8'), 'keep\n');
});

test('fails on a non-directory output path and keeps the file', async () => {
  const out = await outDir();
  writeFileSync(out, 'a file\n');
  const result = await build('0.2.0', out, 'o/r', await demoRepo());
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('not empty'), result.output);
  assert.equal(readFileSync(out, 'utf8'), 'a file\n');
});

test('fails on an invalid version', async () => {
  const out = await outDir();
  const result = await build('1.2', out, 'o/r', await demoRepo());
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('invalid version'), result.output);
  assert.equal(result.stdout, '');
  assert.equal(statSync(out, { throwIfNoEntry: false }), undefined);
});

test('the build version limit is the runtime release limit', () => {
  assert.equal(MAX_VERSION_LENGTH, MAX_RELEASE_LENGTH);
});

test('rejects a version longer than the shared 64-character limit', async () => {
  const version = `1.2.3-${'a'.repeat(59)}`;
  assert.equal(version.length, 65);
  const out = await outDir();
  const result = await build(version, out, 'o/r', await demoRepo());
  assert.equal(result.code, 1, result.output);
  assert.ok(result.stderr.includes('invalid version'), result.output);
  assert.ok(result.stderr.includes('64'), result.output);
  assert.equal(statSync(out, { throwIfNoEntry: false }), undefined);
});

test('prints the invalid version message exactly', async () => {
  const result = await build('1.0', await outDir(), 'o/r', await demoRepo());
  assert.equal(result.code, 1);
  assert.equal(result.stderr, "error: invalid version '1.0' (expected X.Y.Z)\n");
  assert.equal(result.stdout, '');
});

test('leaves no catalog after a symlink or hash failure', async () => {
  const cases: [string, (skill: string) => void][] = [
    ['symlink', (skill) => symlinkSync('SKILL.md', join(skill, 'link.md'))],
    ['hash', (skill) => writeFileSync(join(skill, 'a#b.md'), 'x\n')],
  ];
  for (const [label, makeBad] of cases) {
    const repo = await demoRepo();
    makeBad(join(repo, skillRel('demo-skill')));
    const out = await outDir();
    const result = await build('0.2.0', out, 'o/r', repo);
    assert.equal(result.code, 1, `${label}: ${result.output}`);
    assert.equal(statSync(out, { throwIfNoEntry: false }), undefined, `${label}: left an output directory`);
    assert.deepEqual(buildLeftovers(out), [], `${label}: left a temporary directory`);
  }
});

test('leaves no build directory after a chmod 0 failure', { skip: process.getuid?.() === 0 }, async () => {
  const repo = await demoRepo();
  writeDist(repo);
  chmodSync(join(repo, 'dist', 'skills', 'demo-skill', 'references', 'a.md'), 0o000);
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo, { dist: false });
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith('error: '), result.output);
  assert.equal(statSync(out, { throwIfNoEntry: false }), undefined);
  assert.deepEqual(buildLeftovers(out), []);
});

// -- escaping --------------------------------------------------------------------------------

test('escapes non-ASCII like Python', async () => {
  const repo = await demoRepo({ 'references/—.md': 'x\n' });
  const path = join(repo, '.claude-plugin', 'marketplace.json');
  const market = JSON.parse(readFileSync(path, 'utf8'));
  market.name = 'test—market';
  market.description = 'Use when testing — dashes.';
  writeFileSync(path, `${JSON.stringify(market, null, 2)}\n`);

  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const files = [join(out, 'opencode', 'index.json'), join(out, 'claude', 'marketplace.json'), join(out, 'index.html')];
  for (const file of files) {
    assert.ok(readFileSync(file, 'utf8').includes('\\u2014'), `${file} does not escape the em dash`);
  }
});

test('BuildError is an Error subclass', () => {
  assert.ok(new BuildError('x') instanceof Error);
  assert.equal(new BuildError('x').message, 'x');
});

// -- skill groups ----------------------------------------------------------------------------

/** A repo with skills a, b and c, where a and b are in the group g. */
async function groupedRepo(): Promise<string> {
  const skillMd = (name: string): string => `---\nname: ${name}\ndescription: Use when testing.\nlicense: MIT\n---\n`;
  const repo = await makeRepo(await mkdtemp(join(root, 'repo-')), {
    a: { 'SKILL.md': skillMd('a'), 'references/r.md': 'r\n' },
    b: { 'SKILL.md': skillMd('b') },
    c: { 'SKILL.md': skillMd('c') },
  });
  await writeGroups(repo, { g: ['a', 'b'] });
  return repo;
}

/** Builds the grouped repo, or another one, and returns the output folder. */
async function builtGroups(repo?: string): Promise<string> {
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo ?? (await groupedRepo()));
  assert.equal(result.code, 0, result.output);
  return out;
}

const json = (path: string): any => JSON.parse(readFileSync(path, 'utf8'));

test('publishes a group from groups/<name>', async () => {
  const out = await builtGroups();
  const entry = json(join(out, 'claude', 'marketplace.json')).plugins.find((plugin: any) => plugin.name === 'g');
  assert.deepEqual(entry, {
    name: 'g',
    description: 'g test group.',
    category: 'g',
    version: '0.2.0',
    source: { source: 'git-subdir', url: 'https://github.com/o/r.git', path: 'groups/g', ref: 'dist-v0.2.0' },
  });
});

test('writes one OpenCode catalog per group', async () => {
  const out = await builtGroups();
  const catalog = join(out, 'opencode', 'groups', 'g');
  const listed = json(join(catalog, 'index.json')).skills;
  assert.deepEqual(listed, [
    { name: 'a', version: '0.2.0', files: ['SKILL.md', 'references/r.md'] },
    { name: 'b', version: '0.2.0', files: ['SKILL.md'] },
  ]);
  for (const { name, files } of listed) {
    for (const rel of files) {
      assert.deepEqual(readFileSync(join(catalog, name, rel)), readFileSync(join(out, 'opencode', name, rel)), rel);
    }
  }
  const full = json(join(out, 'opencode', 'index.json')).skills.map((skill: any) => skill.name);
  assert.deepEqual(full, ['a', 'b', 'c']);
});

test('the index shows the skills by group', async () => {
  const page = readFileSync(join(await builtGroups(), 'index.html'), 'utf8');
  for (const text of [
    '<h2>g</h2>',
    'claude plugin install g@test-marketplace',
    'https://o.github.io/r/opencode/groups/g/',
  ]) {
    assert.ok(page.includes(text), text);
  }
  const other = page.indexOf('<h2>Other skills</h2>');
  assert.ok(other > 0 && page.indexOf('<td>c</td>') > other, page);
  assert.ok(page.indexOf('<td>a</td>') < other, page);
  assert.ok(page.includes('a@test-marketplace'), 'the settings snippet lists the skills');
  assert.ok(!page.includes('&quot;g@test-marketplace'), 'the settings snippet lists no group');
});

test('the index escapes a group description', async () => {
  const repo = await groupedRepo();
  const path = join(repo, '.claude-plugin', 'marketplace.json');
  const market = json(path);
  market.plugins.at(-1).description = 'R&D "set"';
  writeFileSync(path, `${JSON.stringify(market, null, 2)}\n`);
  const page = readFileSync(join(await builtGroups(repo), 'index.html'), 'utf8');
  assert.ok(page.includes('R&amp;D &quot;set&quot;'), page);
});

test('a repository without groups keeps its single table', async () => {
  const out = await builtGroups(await demoRepo());
  const page = readFileSync(join(out, 'index.html'), 'utf8');
  assert.ok(!page.includes('Other skills'), page);
  assert.equal(page.split('<table>').length, 2);
  assert.ok(!relativeFiles(join(out, 'opencode')).some((rel) => rel.startsWith('groups/')));
});

test('a catalog SKILL.md keeps its license line beside the release stamp', async () => {
  const output = await builtSkillMd(DEMO_SKILL_MD);
  assert.ok(output.includes('license: MIT\nmetadata:\n  agentic-development-skills-release: "0.9.0"\n---\n'), output);
});
