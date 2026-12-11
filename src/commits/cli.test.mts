// The commits CLI: the argument grammar and its usage exits, then install, update and check on a
// temp repo. A fake runner stands in for git, and a temp folder with an empty `.git` is a work tree
// to the file-system lookup the unit preload installs, so no git runs here.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { fakeRepo, tempDir } from '../../tests/support/temp.mts';
import type { Runner } from './cli.types.mts';
import { main, parseArgs } from './cli.mts';

const USAGE = 'usage: node cli.mjs install|update|check|lint [--repo DIR]';
const LINT_USAGE = 'usage: node cli.mjs lint (--file PATH | --title TEXT | --range A..B) [--repo DIR]';
const TOOL = 'commits';

/** A runner that runs nothing: neither the argument grammar nor install reaches git. */
const noRun: Runner = () => ({ status: 0, stdout: '' });

type Captured = { code: number; stdout: string; stderr: string };

/** Runs main with captured streams; each line is written on its own, so a line match is exact. */
async function run(argv: string[]): Promise<Captured> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), run: noRun });
  return { code, stdout: out.join(''), stderr: err.join('') };
}

const hasLine = (text: string, line: string): boolean => text.split('\n').includes(line);

test('parseArgs checks a title that starts with a dash as data', () => {
  assert.deepEqual(parseArgs(['lint', '--title', '--help']), {
    command: 'lint',
    input: { kind: 'title', value: '--help' },
  });
});

test('parseArgs takes a repo before the range', () => {
  assert.deepEqual(parseArgs(['lint', '--repo', '/r', '--range', 'a..b']), {
    command: 'lint',
    input: { kind: 'range', value: 'a..b' },
    repo: '/r',
  });
});

test('parseArgs refuses two lint inputs', () => {
  assert.deepEqual(parseArgs(['lint', '--file', 'a', '--title', 'b']), {
    usage: LINT_USAGE,
    error: 'at most one of --file, --title and --range',
  });
});

test('parseArgs refuses lint without an input', () => {
  assert.deepEqual(parseArgs(['lint']), {
    usage: LINT_USAGE,
    error: 'one of --file, --title or --range is required',
  });
});

test('parseArgs names a value-less lint flag', () => {
  assert.deepEqual(parseArgs(['lint', '--title']), { usage: LINT_USAGE, error: 'unknown argument --title' });
});

test('parseArgs names an unknown lint argument', () => {
  assert.deepEqual(parseArgs(['lint', '--bogus', 'x']), { usage: LINT_USAGE, error: 'unknown argument --bogus' });
});

test('parseArgs names a bad install argument and a value-less repo', () => {
  assert.deepEqual(parseArgs(['check', '--bogus']), { usage: USAGE, error: 'unknown argument --bogus' });
  assert.deepEqual(parseArgs(['check', '--repo']), { usage: USAGE, error: 'unknown argument --repo' });
});

test('main names the bad argument before the usage line and exits 2', async () => {
  const result = await run(['check', '--bogus']);
  assert.equal(result.code, 2);
  assert.deepEqual(result.stderr, `unknown argument --bogus\n${USAGE}\n`);
});

test('an unknown command exits 2 with the usage line', async () => {
  const result = await run(['frob']);
  assert.equal(result.code, 2);
  assert.ok(hasLine(result.stderr, USAGE));
});

test('lint names its inputs and exits 2 until it checks messages', async () => {
  const result = await run(['lint', '--title', 'feat: x']);
  assert.equal(result.code, 2);
  assert.ok(hasLine(result.stderr, LINT_USAGE));
});

test('check on a repo without the section names the install command', async () => {
  const repo = await fakeRepo();
  const result = await run(['check', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(hasLine(result.stderr, `${TOOL}: no "commits" section; run install`));
  await repo.cleanup();
});

test('check reports an unknown section key by its exact message', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [] } }) } });
  const result = await run(['check', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(hasLine(result.stderr, `${TOOL}: .agents/harness.json: commits.typs: unknown key "typs"`));
  await repo.cleanup();
});

test('install copies the tool, adds the section and makes check pass', async () => {
  const repo = await fakeRepo();
  const installed = await run(['install', '--repo', repo.dir]);
  assert.equal(installed.code, 0);
  assert.ok(hasLine(installed.stdout, `${TOOL} 0.1.0 installed.`));
  assert.ok(hasLine(installed.stdout, `added "${TOOL}": {} to .agents/harness.json`));
  // Installing from src/ copies the .mts sources themselves; the built assets ship the .mjs files.
  assert.ok(existsSync(join(repo.dir, '.agents', 'harness', TOOL, 'tool.json')));
  const lock = JSON.parse(readFileSync(join(repo.dir, '.agents', 'harness', 'lock.json'), 'utf8'));
  assert.equal(lock.tools[TOOL].version, '0.1.0');
  const section: unknown = JSON.parse(readFileSync(join(repo.dir, '.agents', 'harness.json'), 'utf8'));
  assert.deepEqual(section, { [TOOL]: {} });
  const checked = await run(['check', '--repo', repo.dir]);
  assert.equal(checked.code, 0);
  assert.equal(checked.stderr, '');
  assert.ok(hasLine(checked.stdout, `${TOOL}: ok`));
  await repo.cleanup();
});

test('update on a fresh install reports the copy up to date', async () => {
  const repo = await fakeRepo();
  assert.equal((await run(['install', '--repo', repo.dir])).code, 0);
  const updated = await run(['update', '--repo', repo.dir]);
  assert.equal(updated.code, 0);
  assert.ok(hasLine(updated.stdout, `${TOOL} 0.1.0 is up to date.`));
  await repo.cleanup();
});

test('install refuses an invalid section before writing anything', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [] } }) } });
  const result = await run(['install', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith('.agents/harness.json: commits.typs: '));
  assert.equal(existsSync(join(repo.dir, '.agents', 'harness', TOOL)), false);
  await repo.cleanup();
});

test('install refuses a folder that is not a git work tree and writes nothing', async () => {
  const dir = await tempDir();
  const result = await run(['install', '--repo', dir.dir]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.stderr, `${dir.dir} is not a git work tree\n`);
  assert.equal(existsSync(join(dir.dir, '.agents')), false);
  await dir.cleanup();
});
