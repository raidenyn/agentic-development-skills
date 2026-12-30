// Unit tests for the skills.mts CLI. The argparse golden files under
// tests/support/fixtures/skills-cli/ are the authority for help, usage and error text; every other
// case calls main() in process with console captured and never starts another program.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { makeRepo } from '../tests/support/skills-repo.mts';
import { MissingYamlError } from './skills/yaml.mts';
import { commands, DEFAULT_SLUG, main } from './skills.mts';

const ROOT = resolve(import.meta.dirname, '..');
const FIXTURES = join(ROOT, 'tests', 'support', 'fixtures', 'skills-cli');

type Captured = { code: number; stdout: string; stderr: string };
type JsonBlock = Record<string, any>;

/** Runs main() with console.log and console.error replaced, then restores them in a finally. */
async function capture(argv: string[], env: NodeJS.ProcessEnv = process.env, root?: string): Promise<Captured> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => {
    stdout.push(`${args.map(String).join(' ')}\n`);
  };
  console.error = (...args: unknown[]) => {
    stderr.push(`${args.map(String).join(' ')}\n`);
  };
  try {
    const code = await main(argv, env, root);
    return { code, stdout: stdout.join(''), stderr: stderr.join('') };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

/** Reads a fixture file as UTF-8, byte for byte. */
function fixture(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8');
}

/** The two-line top-level usage at the start of the help fixture. */
function topUsage(): string {
  return fixture('help.out').split('\n').slice(0, 2).join('\n');
}

const goldenCases = readdirSync(FIXTURES)
  .filter((name) => name.endsWith('.args'))
  .map((name) => name.slice(0, -'.args'.length))
  .sort();

for (const name of goldenCases) {
  test(`argparse golden file: ${name}`, async () => {
    const argv = JSON.parse(fixture(`${name}.args`)) as string[];
    const result = await capture(argv);
    assert.equal(result.code, Number(fixture(`${name}.code`).trim()), 'exit code');
    assert.equal(result.stdout, fixture(`${name}.out`), 'stdout');
    assert.equal(result.stderr, fixture(`${name}.err`), 'stderr');
  });
}

test('the repo root comes from the script, not the cwd', async () => {
  const original = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'skills-cwd-'));
  try {
    process.chdir(temp);
    const result = await capture(['validate']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /0 error\(s\)/);
  } finally {
    process.chdir(original);
    await rm(temp, { recursive: true, force: true });
  }
});

test('--text=--help reaches the checker and exits 1', async () => {
  const result = await capture(['check-commit-msg', '--text=--help']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /invalid commit header: '--help'/);
});

test('--text -x is an option error, not a value', async () => {
  const result = await capture(['check-commit-msg', '--text', '-x']);
  assert.equal(result.code, 2);
  assert.equal(result.stdout, '');
  assert.equal(
    result.stderr,
    'usage: skills.mts check-commit-msg [-h] [--text TITLE] [path]\n' +
      'skills.mts check-commit-msg: error: argument --text: expected one argument\n',
  );
});

test('an unknown short cluster is one unrecognized argument', async () => {
  const result = await capture(['validate', '-xy']);
  assert.equal(result.code, 2);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, `${topUsage()}\nskills.mts: error: unrecognized arguments: -xy\n`);
});

test('a negative-number-like short argument is the PATH positional', async () => {
  const original = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'skills-negative-'));
  try {
    process.chdir(temp);
    const result = await capture(['check-commit-msg', '-1abc']);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^error: cannot read -1abc: /);
  } finally {
    process.chdir(original);
    await rm(temp, { recursive: true, force: true });
  }
});

test('a leading -h in a short cluster prints help', async () => {
  const top = await capture(['-hx']);
  assert.equal(top.code, 0);
  assert.equal(top.stdout, fixture('help.out'));
  assert.equal(top.stderr, '');
  const subcommand = await capture(['validate', '-hx']);
  assert.equal(subcommand.code, 0);
  assert.equal(subcommand.stdout, fixture('validate-help.out'));
  assert.equal(subcommand.stderr, '');
});

test('-h not leading leaves the whole cluster unrecognized', async () => {
  const result = await capture(['validate', '-xh']);
  assert.equal(result.code, 2);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, `${topUsage()}\nskills.mts: error: unrecognized arguments: -xh\n`);
});

test('help with an explicit value is an error', async () => {
  const expected = `${topUsage()}\nskills.mts: error: argument -h/--help: ignored explicit argument '1'\n`;
  for (const argv of [['--help=1'], ['-h=1']]) {
    const result = await capture(argv);
    assert.equal(result.code, 2, argv.join(' '));
    assert.equal(result.stdout, '', argv.join(' '));
    assert.equal(result.stderr, expected, argv.join(' '));
  }
});

test('exactly one of PATH or --text is required', async () => {
  const both = await capture(['check-commit-msg', 'message.txt', '--text', 'feat: add x']);
  assert.equal(both.code, 1);
  assert.equal(both.stderr, 'error: pass exactly one of PATH or --text\n');
  const neither = await capture(['check-commit-msg']);
  assert.equal(neither.code, 1);
  assert.equal(neither.stderr, 'error: pass exactly one of PATH or --text\n');
});

test('build-pages takes the slug from GITHUB_REPOSITORY', async () => {
  const original = commands.buildPages;
  const slugs: string[] = [];
  commands.buildPages = async (_version, _out, slug) => {
    slugs.push(slug);
    return 0;
  };
  try {
    const repository = await capture(['build-pages', '--version', '1.0.0', '--out', 'dist'], {
      GITHUB_REPOSITORY: 'o/r',
    });
    assert.equal(repository.code, 0);
    const missing = await capture(['build-pages', '--version', '1.0.0', '--out', 'dist'], {});
    assert.equal(missing.code, 0);
  } finally {
    commands.buildPages = original;
  }
  assert.deepEqual(slugs, ['o/r', DEFAULT_SLUG]);
});

test('scan passes the SARIF file to its handler', async () => {
  const original = commands.scan;
  const files: (string | undefined)[] = [];
  commands.scan = async (sarif) => {
    files.push(sarif);
    return 0;
  };
  try {
    assert.equal((await capture(['scan', '--sarif', 'x'])).code, 0);
    assert.equal((await capture(['scan'])).code, 0);
  } finally {
    commands.scan = original;
  }
  assert.deepEqual(files, ['x', undefined]);
});

test('a missing yaml package prints the hint and exits 1', async () => {
  const original = commands.buildPages;
  commands.buildPages = async () => {
    throw new MissingYamlError();
  };
  try {
    const result = await capture(['build-pages', '--version', '1.0.0', '--out', 'dist']);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'yaml is required: pnpm install --frozen-lockfile\n');
  } finally {
    commands.buildPages = original;
  }
});

// -- new: scaffold into a module ----------------------------------------------------------------

/** A temp repo with modules demo and planning and one skill. */
async function scaffoldRepo(): Promise<{ repo: string; temp: string }> {
  const temp = await mkdtemp(join(tmpdir(), 'skills-new-'));
  const repo = await makeRepo(temp, {
    'planning/beta': { 'SKILL.md': '---\nname: beta\ndescription: Use when testing.\n---\n' },
  });
  return { repo, temp };
}

const marketplaceOf = (repo: string): string => join(repo, '.claude-plugin', 'marketplace.json');

/** The scaffolded entry for my-skill in repo's marketplace, or undefined. */
async function scaffolded(repo: string): Promise<unknown> {
  const market = JSON.parse(await readFile(marketplaceOf(repo), 'utf8'));
  return market.plugins.find((entry: { name: string }) => entry.name === 'my-skill');
}

for (const [label, extra, category] of [
  ['an explicit --category', ['--category', 'planning'], 'planning'],
  ["the default category of its module's skills", [], 'development'],
] as const) {
  test(`new scaffolds into a module with ${label}`, async () => {
    const { repo, temp } = await scaffoldRepo();
    try {
      const argv = ['new', 'my-skill', 'Use when testing.', '--module', 'planning', ...extra];
      const result = await capture(argv, process.env, repo);
      assert.equal(result.code, 0, result.stdout + result.stderr);
      assert.equal(
        result.stdout,
        'Created modules/planning/skills/my-skill/SKILL.md and added it to .claude-plugin/marketplace.json\n',
      );
      assert.ok(existsSync(join(repo, 'modules', 'planning', 'skills', 'my-skill', 'SKILL.md')));
      assert.deepEqual(await scaffolded(repo), {
        name: 'my-skill',
        source: './modules/planning/skills/my-skill',
        description: 'Use when testing.',
        category,
      });
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
}

for (const [label, extra] of [
  ['without a module', []],
  ['into an unknown module', ['--module', 'nope']],
] as const) {
  test(`new ${label} lists the modules and writes nothing`, async () => {
    const { repo, temp } = await scaffoldRepo();
    try {
      const before = await readFile(marketplaceOf(repo), 'utf8');
      const result = await capture(['new', 'my-skill', 'Use when testing.', ...extra], process.env, repo);
      assert.equal(result.code, 1);
      assert.equal(result.stdout, 'error: --module must name one of: demo, planning\n');
      assert.equal(result.stderr, '');
      assert.equal(await readFile(marketplaceOf(repo), 'utf8'), before);
      for (const module of ['demo', 'planning', 'nope']) {
        assert.ok(!existsSync(join(repo, 'modules', module, 'skills', 'my-skill')), module);
      }
      assert.ok(!existsSync(join(repo, 'modules', 'nope')), 'no module folder is created');
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
}

/** Parses the ```json blocks under the README's `## Install` heading. */
function installJsonBlocks(): JsonBlock[] {
  const lines = readFileSync(join(ROOT, 'README.md'), 'utf8').split('\n');
  const start = lines.indexOf('## Install');
  assert.notEqual(start, -1, "README.md has no '## Install' heading");
  const after = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const end = after === -1 ? lines.length : after;
  const blocks: JsonBlock[] = [];
  let fence: string[] | null = null;
  for (const line of lines.slice(start, end)) {
    if (fence === null) {
      if (line.trim() === '```json') fence = [];
      continue;
    }
    if (line.trim() === '```') {
      blocks.push(JSON.parse(fence.join('\n')));
      fence = null;
      continue;
    }
    fence.push(line);
  }
  return blocks;
}

test('the README install snippets are valid JSON', () => {
  const blocks = installJsonBlocks();
  const claude = blocks.filter((block) => 'extraKnownMarketplaces' in block);
  const opencode = blocks.filter((block) => 'skills' in block);
  assert.equal(claude.length, 1, 'expected one Claude settings.json snippet');
  assert.equal(opencode.length, 1, 'expected one OpenCode config snippet');

  const marketplace = claude[0].extraKnownMarketplaces['agentic-development-skills'];
  assert.equal(marketplace.autoUpdate, true);
  assert.equal(marketplace.source.source, 'url');
  assert.ok(String(marketplace.source.url).endsWith('/claude/marketplace.json'));
  assert.equal(claude[0].enabledPlugins['harness-audit@agentic-development-skills'], true);
  assert.deepEqual(opencode[0].skills, ['https://raidenyn.github.io/agentic-development-skills/opencode/']);
});
