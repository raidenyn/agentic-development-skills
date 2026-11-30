// Unit tests for build-pages, ported from Python's BuildPagesTests. Every temp repo lives under
// one mkdtemp directory; nothing here starts another program. build() collects stdout and stderr
// so validate's and build-pages' lines stay out of the test log.
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import test, { after } from 'node:test';

import { makeRepo } from '../../tests/support/skills-repo.mts';
import { BuildError, buildPages, checkPublishPath, htmlEscape } from './pages.mts';
import { pyRepr } from './pyformat.mts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const DEMO_SKILL_MD = '---\nname: demo-skill\ndescription: Use when testing build-pages.\n---\n# Demo\n';

const root = await mkdtemp(join(tmpdir(), 'pages-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

type Built = { code: number; stdout: string; stderr: string; output: string };

/** Runs buildPages with console.log and console.error replaced, then restores them. */
async function build(version: string, out: string, slug: string, repo: string): Promise<Built> {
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
  for (const rel of ['SKILL.md', 'references/a.md']) {
    const source = readFileSync(join(repo, 'skills', 'demo-skill', rel));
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
    ref: 'v0.2.0',
  });
});

test('leaves the committed marketplace unchanged', async () => {
  const path = join(ROOT, '.claude-plugin', 'marketplace.json');
  const before = readFileSync(path);
  const result = await build('0.2.0', await outDir(), 'o/r', ROOT);
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(readFileSync(path), before);
});

test('publishes the harness assets from the real repo', async () => {
  const out = await outDir();
  const result = await build('0.0.1', out, 'raidenyn/agentic-development-skills', ROOT);
  assert.equal(result.code, 0, result.output);
  const index = JSON.parse(readFileSync(join(out, 'opencode', 'index.json'), 'utf8'));
  const files = new Map<string, string[]>(
    index.skills.map((entry: any): [string, string[]] => [entry.name, entry.files]),
  );
  for (const skill of ['agent-harness-hook-runtime', 'agent-harness-hooked-rules', 'agent-harness-verify-gate']) {
    const skillDir = join(ROOT, 'skills', skill);
    const assets = relativeFiles(join(skillDir, 'assets')).map((rel) => `assets/${rel}`);
    assert.ok(assets.length > 0, skill);
    for (const rel of assets) {
      assert.ok(files.get(skill)?.includes(rel), `${skill}: ${rel} is missing from the catalog`);
      assert.ok(statSync(join(out, 'opencode', skill, rel)).isFile(), `${skill}: ${rel} was not copied`);
    }
  }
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
  symlinkSync('SKILL.md', join(repo, 'skills', 'demo-skill', 'link.md'));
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
  symlinkSync('../x', join(repo, 'skills', 'demo-skill', '.env'));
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
  setPlugins(repo, [{ name: 'ghost-skill', source: './skills/ghost-skill', description: 'Ghost.' }]);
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
  chmodSync(join(repo, 'skills', 'demo-skill', 'references', 'run.sh'), 0o755);
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
  assert.equal(result.code, 0, result.output);
  const copied = join(out, 'opencode', 'demo-skill', 'references', 'run.sh');
  assert.equal(statSync(copied).mode & 0o111, 0);
  assert.deepEqual(readFileSync(copied), readFileSync(join(repo, 'skills', 'demo-skill', 'references', 'run.sh')));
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
    makeBad(join(repo, 'skills', 'demo-skill'));
    const out = await outDir();
    const result = await build('0.2.0', out, 'o/r', repo);
    assert.equal(result.code, 1, `${label}: ${result.output}`);
    assert.equal(statSync(out, { throwIfNoEntry: false }), undefined, `${label}: left an output directory`);
    assert.deepEqual(buildLeftovers(out), [], `${label}: left a temporary directory`);
  }
});

test('leaves no build directory after a chmod 0 failure', { skip: process.getuid?.() === 0 }, async () => {
  const repo = await demoRepo();
  chmodSync(join(repo, 'skills', 'demo-skill', 'references', 'a.md'), 0o000);
  const out = await outDir();
  const result = await build('0.2.0', out, 'o/r', repo);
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
