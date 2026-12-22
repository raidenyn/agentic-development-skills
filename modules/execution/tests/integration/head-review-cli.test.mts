// The `head-review` command of the built conductor-guards tool, and its process runner.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { ASSETS, importAsset } from '../../../../tests/support/assets.mts';
import { HANG_GUARD_MS, runNode } from '../../../../tests/support/process.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const CLI = join(ASSETS.conductorGuards, 'cli.mjs');
const cleanups: (() => void)[] = [];
after(() => {
  for (const cleanup of cleanups.reverse()) cleanup();
});

// head-review: a bare origin at <tmp>/a/b.git, a clone with a feature commit, and a fake `gh` on PATH.
const USAGE = 'usage: node cli.mjs head-review [--pr X] [--ci] [--repo DIR]';
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};
const grun = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...IDENTITY },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

function reviewFixture(file: string, isDraft: boolean) {
  const root = mkdtempSync(join(tmpdir(), 'cli-head-review-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, 'a', 'b.git');
  const clone = join(root, 'clone');
  const bin = join(root, 'bin');
  for (const d of [origin, clone, bin]) mkdirSync(d, { recursive: true });
  grun(origin, 'init', '-q', '--bare', '-b', 'main');
  grun(clone, 'init', '-q', '-b', 'main');
  grun(clone, 'remote', 'add', 'origin', origin);
  writeFileSync(join(clone, 'README.md'), '# t\n');
  grun(clone, 'add', '.');
  grun(clone, 'commit', '-q', '-m', 'base');
  grun(clone, 'push', '-q', 'origin', 'main');
  grun(clone, 'checkout', '-q', '-b', 'feature');
  mkdirSync(dirname(join(clone, file)), { recursive: true });
  writeFileSync(join(clone, file), 'x\n');
  grun(clone, 'add', '.');
  grun(clone, 'commit', '-q', '-m', 'feature');
  const head = grun(clone, 'rev-parse', 'HEAD');
  grun(clone, 'push', '-q', 'origin', 'HEAD:refs/pull/5/head');
  const bodyText = `<!-- superspec:orientation -->\nHead review: 1 rounds, reviewer x, clean, head ${head}\n<!-- superspec:orientation -->\n`;
  const pr = {
    number: 5,
    url: 'https://github.com/a/b/pull/5',
    body: bodyText,
    headRefOid: head,
    baseRefName: 'main',
    isDraft,
  };
  writeFileSync(join(bin, 'pr-5.json'), JSON.stringify(pr));
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\ncat "$(dirname "$0")/pr-$3.json"\n');
  chmodSync(join(bin, 'gh'), 0o755);
  return {
    clone,
    bin,
    run: (...args: string[]) =>
      runNode(CLI, [...args, '--repo', clone], {
        cwd: clone,
        // The slow clock: a loaded machine must not reach the command's 500 ms ref cleanup.
        env: { PATH: `${bin}:${process.env.PATH}`, ...IDENTITY, ...slowClockEnv() },
      }),
  };
}

test('head-review passes a covered head', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', false);
  const out = await f.run('head-review', '--pr', '5');
  assert.equal(out.code, 0, out.stderr);
  assert.equal(out.stdout, '');
});

test('head-review prints the notice of a PR that is not a Superspec PR', async () => {
  const f = reviewFixture('other.txt', false);
  const out = await f.run('head-review', '--pr', '5');
  assert.equal(out.code, 0, out.stderr);
  assert.ok(out.stdout.includes('not a Superspec PR'), out.stdout);
});

test('head-review --ci lets a draft PR pass with a notice', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', true);
  const out = await f.run('head-review', '--pr', '5', '--ci');
  assert.equal(out.code, 0, out.stderr);
  assert.ok(out.stdout.includes('draft PR; checked again when marked ready'), out.stdout);
});

test('head-review failure goes to stderr with exit 1', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', false);
  const out = await f.run('head-review', '--pr', '6');
  assert.equal(out.code, 1);
  assert.ok(out.stderr.startsWith('head-review: '), out.stderr);
  assert.equal(out.stdout, '');
});

test('arguments that do not fit the command exit 1 with the usage text', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', false);
  for (const args of [
    ['head-review', '--pr'],
    ['head-review', '--pr', '--ci'],
    ['head-review', '--check'],
  ]) {
    const out = await f.run(...args);
    assert.equal(out.code, 1, args.join(' '));
    assert.ok(out.stderr.includes(USAGE), out.stderr);
  }
});

// execRunner: the CLI's process runner, loaded from the built copy.
const { execRunner } = await importAsset<typeof import('../../src/conductor-guards/lib/exec-runner.mts')>(
  join(ASSETS.conductorGuards, 'lib', 'exec-runner.mjs'),
);

test('execRunner reports a missing program, a timeout and truncated output', async () => {
  const run = execRunner(tmpdir());
  const missing = await run(['no-such-program-xyz'], HANG_GUARD_MS);
  assert.equal(missing.error, 'spawn no-such-program-xyz ENOENT');
  const slow = await run([process.execPath, '-e', 'setTimeout(()=>{},5000)'], 200);
  assert.equal(slow.timedOut, true);
  const big = await run([process.execPath, '-e', 'process.stdout.write("x".repeat(2097152))'], HANG_GUARD_MS);
  assert.equal(big.truncated, true);
  const ok = await run(
    [process.execPath, '-e', 'process.stdout.write(process.env.GIT_TERMINAL_PROMPT + process.env.GH_PROMPT_DISABLED)'],
    HANG_GUARD_MS,
  );
  assert.deepEqual([ok.code, ok.stdout, ok.truncated], [0, '01', false]);
});
