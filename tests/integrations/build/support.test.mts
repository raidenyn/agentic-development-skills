// Test-support helpers that need real git or a spawned node: tempRepo, the built ASSETS and
// linkedWorktree. Integration only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { ASSETS } from '../../support/assets.mts';
import { HANG_GUARD_MS, guardDeadlines, runNode, until } from '../../support/process.mts';
import { linkedWorktree, tempDir, tempRepo } from '../../support/temp.mts';

test('tempRepo creates a committed repo', async () => {
  const repo = await tempRepo();
  try {
    assert.match(repo.git('rev-parse', 'HEAD').trim(), /^[0-9a-f]{40}$/);
  } finally {
    await repo.cleanup();
  }
});

test('ASSETS point at the tool folders and runNode runs a script', async () => {
  assert.ok(existsSync(`${ASSETS.hookRuntime}/tool.json`));
  assert.ok(existsSync(`${ASSETS.verifyGate}/tool.json`));
  const r = await runNode('-e', ['console.log(1)'], { input: '' });
  assert.equal(r.code, 0);
});

test('linkedWorktree creates a worktree that shares the common dir', async () => {
  const repo = await tempRepo();
  const wt = await linkedWorktree(repo);
  try {
    const common = (dir: any) =>
      realpathSync(
        resolve(dir, execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: dir, encoding: 'utf8' }).trim()),
      );
    const gitDir = (dir: any) =>
      execFileSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: dir, encoding: 'utf8' }).trim();
    assert.equal(common(wt.dir), common(repo.dir));
    assert.notEqual(gitDir(wt.dir), gitDir(repo.dir));
    assert.equal(wt.dir, realpathSync(wt.dir));
  } finally {
    await repo.cleanup();
    await wt.cleanup();
  }
});

// `until`'s limit is a hang guard: a short one is raised, so a wait that turns true after a few
// polls resolves instead of failing at the short number.
test('until raises a short limit to the hang guard', async () => {
  assert.equal(HANG_GUARD_MS, 30_000);
  let polls = 0;
  const fn = () => ++polls >= 3;
  await until(fn, 1, 'x');
  assert.equal(polls, 3);
});

test('guardDeadlines keeps the rest of the hook-runtime section', async () => {
  const dir = await tempDir();
  try {
    const file = join(dir.dir, '.agents', 'harness.json');
    mkdirSync(join(dir.dir, '.agents'));
    const section = { own: 1, deadlines: { custom: 7, prompt: 9 } };
    writeFileSync(file, JSON.stringify({ 'hook-runtime': section }));
    guardDeadlines(dir.dir);
    const written = JSON.parse(readFileSync(file, 'utf8'))['hook-runtime'];
    assert.equal(written.own, 1);
    assert.equal(written.deadlines.custom, 7);
    assert.equal(written.deadlines.prompt, HANG_GUARD_MS);
  } finally {
    await dir.cleanup();
  }
});
