// The CLI's commands, output lines and exit codes, run in-process over temp folders.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test, { after } from 'node:test';

import { main } from './cli.mts';

const root = await mkdtemp(join(tmpdir(), 'skill-cli-'));

after(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Runs main, collecting stdout and stderr. */
function run(argv: string[]): { code: number; out: string; err: string } {
  let out = '';
  let err = '';
  const code = main(argv, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

/** A path for a skills folder that does not exist yet, and how check shows it. */
async function fresh(): Promise<{ dir: string; shown: string }> {
  const dir = join(await mkdtemp(join(root, 'repo-')), 'skills');
  return { dir, shown: relative(process.cwd(), dir) };
}

test('new then check: the file is created and checks clean', async () => {
  const { dir } = await fresh();
  assert.deepEqual(run(['new', dir, 'demo', 'Use when testing the generator']), {
    code: 0,
    out: `Created ${join(dir, 'demo', 'SKILL.md')}\n`,
    err: '',
  });
  assert.match(readFileSync(join(dir, 'demo', 'SKILL.md'), 'utf8'), /^---\nname: demo\n/);
  assert.deepEqual(run(['check', dir]), { code: 0, out: '1 skill(s), 0 error(s), 0 warning(s)\n', err: '' });
});

test('new prints every failure and exits 1', async () => {
  const { dir } = await fresh();
  assert.deepEqual(run(['new', dir, 'claude-helper', 'Use when <x>']), {
    code: 1,
    out: '',
    err: [
      "error: name: name 'claude-helper' is reserved by Claude Code for plugins",
      "error: description must be at most 1024 characters with no '<' or '>'",
      '',
    ].join('\n'),
  });
  assert.equal(existsSync(dir), false);
});

async function badFolder(): Promise<{ dir: string; shown: string }> {
  const folder = await fresh();
  await mkdir(join(folder.dir, 'demo'), { recursive: true });
  const long = 'x\n'.repeat(500);
  await writeFile(join(folder.dir, 'demo', 'SKILL.md'), `---\nname: other\ndescription: Use when x\n---\n${long}`);
  return folder;
}

test('check prints warnings, then errors, then the summary, with paths relative to the working directory', async () => {
  const { dir, shown } = await badFolder();
  assert.deepEqual(run(['check', dir]), {
    code: 1,
    out: [
      `warning: ${shown}/demo/SKILL.md: 505 lines; consider moving detail into references/ (guideline is under 500)`,
      `error: ${shown}/demo/SKILL.md: name 'other' must match its directory 'demo'`,
      '1 skill(s), 1 error(s), 1 warning(s)',
      '',
    ].join('\n'),
    err: '',
  });
});

test('check --json prints the findings as a JSON array', async () => {
  const { dir, shown } = await badFolder();
  const result = run(['check', dir, '--json']);
  assert.equal(result.code, 1);
  assert.deepEqual(JSON.parse(result.out), [
    {
      level: 'warning',
      path: `${shown}/demo/SKILL.md`,
      message: '505 lines; consider moving detail into references/ (guideline is under 500)',
    },
    { level: 'error', path: `${shown}/demo/SKILL.md`, message: "name 'other' must match its directory 'demo'" },
  ]);
});

test('a warning alone exits 0', async () => {
  const { dir } = await fresh();
  await mkdir(join(dir, 'demo'), { recursive: true });
  await writeFile(join(dir, 'demo', 'SKILL.md'), '---\nname: demo\ndescription: Use when x\nzeta: z\n---\n');
  assert.equal(run(['check', dir]).code, 0);
});

test('a bad command line prints the usage and exits 2', () => {
  for (const argv of [[], ['nope'], ['new', 'skills', 'demo'], ['check'], ['check', 'skills', '--yaml']]) {
    const result = run(argv);
    assert.equal(result.code, 2, JSON.stringify(argv));
    assert.equal(result.out, '');
    assert.match(result.err, /^usage: node cli\.mjs new <skills-dir> <name> <description>\n/);
  }
});
