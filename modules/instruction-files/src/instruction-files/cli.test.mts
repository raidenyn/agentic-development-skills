// The CLI: install and update write the copies and the section only after every refusal, and check
// names each issue with the tool's prefix. A temp folder with an empty `.git` is a work tree to the
// file-system lookup the unit preload installs, so no git runs here.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { fakeRepo, tempDir } from '../../../../tests/support/temp.mts';
import { main } from './cli.mts';

const USAGE = 'usage: node cli.mjs install|update|check|lint [--repo DIR]';
const TOOL = 'instruction-files';

type Captured = { code: number; stdout: string; stderr: string };

/** Runs main with captured streams; each line is written on its own, so a line match is exact. */
async function run(argv: string[]): Promise<Captured> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, stdout: out.join(''), stderr: err.join('') };
}

const hasLine = (text: string, line: string): boolean => text.split('\n').includes(line);

test('check on a repo without the section names the install command', async () => {
  const repo = await fakeRepo();
  const result = await run(['check', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(hasLine(result.stderr, `${TOOL}: .agents/harness.json: no "${TOOL}" section; run install`));
  await repo.cleanup();
});

test('check reports an unknown section key by its exact message', async () => {
  const repo = await fakeRepo({
    files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { root: { colour: 1 } } }) },
  });
  const result = await run(['check', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(hasLine(result.stderr, `${TOOL}: .agents/harness.json: unknown key "colour" in "${TOOL}.root"`));
  await repo.cleanup();
});

test('an unknown command exits 2 with the usage line', async () => {
  const result = await run(['frobnicate']);
  assert.equal(result.code, 2);
  assert.ok(hasLine(result.stderr, USAGE));
});

test('an unknown argument exits 1 with the usage line', async () => {
  const result = await run(['check', '--bogus']);
  assert.equal(result.code, 1);
  assert.ok(hasLine(result.stderr, 'unknown argument --bogus'));
  assert.ok(hasLine(result.stderr, USAGE));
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

test('install refuses a folder that is not a git work tree and writes nothing', async () => {
  const dir = await tempDir();
  const result = await run(['install', '--repo', dir.dir]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.stderr, `${dir.dir} is not a git work tree\n`);
  assert.equal(existsSync(join(dir.dir, '.agents')), false);
  await dir.cleanup();
});

test('install refuses an unparsable section before writing anything', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': '{not json' } });
  const result = await run(['install', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(
    result.stderr.startsWith(`.agents/harness.json: ${join(repo.dir, '.agents', 'harness.json')} is not valid JSON: `),
  );
  assert.equal(existsSync(join(repo.dir, '.agents', 'harness', TOOL)), false);
  await repo.cleanup();
});
