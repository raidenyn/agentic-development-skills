// The tiered gate's input capture against real git worktrees: which paths differ from the merge
// base, which are pending after a pass, and when a run cannot say.
import assert from 'node:assert/strict';
import { chmodSync, renameSync, rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { directSpawn } from '../../../../tests/support/process.mts';
import { linkedWorktree, tempRepo } from '../../../../tests/support/temp.mts';
import type { TempRepo } from '../../../../tests/support/temp.mts';

const lib = (name: string) => import(pathToFileURL(join(ASSETS.verifyGate, 'lib', name)).href);
const { capture, isClean } = await lib('snapshots.mjs');
const { begin, finish } = await lib('baselines.mjs');
const { parseLevels, select } = await lib('levels.mjs');

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

const POLICY = parseLevels({
  base: 'main',
  gates: {
    'turn-end': { commands: [{ id: 'lint', command: ['x'] }] },
    'task-end': { commands: [{ id: 'unit', command: ['x'] }] },
  },
});
const ALL = select(POLICY, 'task-end');
const clock = { now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout };

// A repo on branch `work`, one commit ahead of nothing: main is the base.
async function repo(files: Record<string, string> = {}): Promise<TempRepo> {
  const r = await tempRepo({ files: { 'a.txt': 'a\n', 'b.txt': 'b\n', ...files } });
  cleanups.push(r.cleanup);
  r.git('checkout', '-q', '-b', 'work');
  return r;
}
const dirOf = (r: TempRepo) => join(r.git('rev-parse', '--absolute-git-dir').trim(), 'agent-harness', 'verify-gate');
const take = (r: TempRepo, policy = POLICY, signal = new AbortController().signal, deadline = Infinity) =>
  capture(r.dir, dirOf(r), policy, directSpawn, signal, clock, deadline);
async function pass(r: TempRepo) {
  const a = begin(dirOf(r), await take(r), ALL, ALL);
  finish(a, ['lint', 'unit'], 'task-end', false);
  return a;
}
const pending = async (r: TempRepo) => begin(dirOf(r), await take(r), ALL, ALL).pending.get('unit');

test('the branch list has committed, staged, unstaged and untracked paths, whitespace kept', async () => {
  const r = await repo({ '.gitignore': '*.log\n', 'src/c.txt': 'c\n' });
  await r.write('committed.txt', '1\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'one');
  await r.write('staged.txt', '1\n');
  r.git('add', 'staged.txt');
  await r.write('a.txt', 'changed\n');
  await r.write(' un tracked\t.txt', '1\n');
  await r.write('ignored.log', '1\n');
  const input = await take(r);
  assert.deepEqual(input.branchPaths, [' un tracked\t.txt', 'a.txt', 'committed.txt', 'staged.txt']);
  assert.equal(input.branch, 'refs/heads/work');
  assert.equal(input.base, r.git('rev-parse', 'main').trim());
  assert.equal(input.head, r.git('rev-parse', 'HEAD').trim());
});

test('a rename is both sides and a deletion is a path', async () => {
  const r = await repo();
  renameSync(join(r.dir, 'a.txt'), join(r.dir, 'moved.txt'));
  rmSync(join(r.dir, 'b.txt'));
  assert.deepEqual((await take(r)).branchPaths, ['a.txt', 'b.txt', 'moved.txt']);
});

test('after a pass only later changes are pending, a reversion included', async () => {
  const r = await repo();
  await r.write('a.txt', 'changed\n');
  assert.deepEqual((await pass(r)).pending.get('unit'), ['a.txt']);
  assert.equal(await pending(r), undefined);
  await r.write('new.txt', '1\n');
  assert.deepEqual(await pending(r), ['new.txt']);
  await pass(r);
  await r.write('a.txt', 'a\n');
  const input = await take(r);
  assert.deepEqual(input.branchPaths, ['new.txt']);
  assert.deepEqual(begin(dirOf(r), input, ALL, ALL).pending.get('unit'), ['a.txt']);
});

test('a stat-only or mode-only change is pending', async () => {
  const r = await repo();
  await pass(r);
  utimesSync(join(r.dir, 'a.txt'), new Date(1000), new Date(1000));
  assert.deepEqual(await pending(r), ['a.txt']);
  await pass(r);
  chmodSync(join(r.dir, 'b.txt'), 0o755);
  assert.deepEqual(await pending(r), ['b.txt']);
});

test('committing verified content on a branch keeps the passes, an empty commit too', async () => {
  const r = await repo();
  await r.write('a.txt', 'changed\n');
  await pass(r);
  r.git('commit', '-q', '-am', 'work');
  assert.equal(await pending(r), undefined);
  r.git('commit', '-q', '--allow-empty', '-m', 'empty');
  assert.equal(await pending(r), undefined);
});

test('a commit on a detached HEAD is another checkout', async () => {
  const r = await repo();
  r.git('checkout', '-q', '--detach');
  await pass(r);
  assert.equal(await pending(r), undefined);
  r.git('commit', '-q', '--allow-empty', '-m', 'empty');
  assert.equal(await pending(r), null);
});

test('a branch switch and a moved merge base need broad checks', async () => {
  const r = await repo();
  await r.write('a.txt', 'changed\n');
  r.git('commit', '-q', '-am', 'work');
  await pass(r);
  r.git('checkout', '-q', '-b', 'other');
  assert.equal(await pending(r), null);
  await pass(r);
  r.git('branch', '-f', 'main', 'HEAD');
  assert.equal(await pending(r), null);
});

test('linked worktrees keep separate records', async () => {
  const r = await repo();
  await pass(r);
  const wt = await linkedWorktree(r);
  cleanups.push(wt.cleanup);
  await wt.write('a.txt', 'changed\n');
  assert.deepEqual(await pending(wt), ['a.txt']);
  assert.equal(await pending(r), undefined);
});

test('a missing merge base and a newline path are explicit errors', async () => {
  const r = await repo();
  await assert.rejects(take(r, { ...POLICY, base: 'origin/nowhere' }), (err: any) => {
    assert.equal(err.input, 'base');
    assert.match(err.message, /origin\/nowhere/);
    return true;
  });
  await r.write('new\nline.txt', '1\n');
  await assert.rejects(take(r), (err: any) => {
    assert.equal(err.input, 'path');
    // A name the base has stays in the branch diff after a rename here, so that alone is no remedy.
    assert.match(err.message, /rename it, and if the base branch has it, rename it there first and update this branch/);
    return true;
  });
});

test('an aborted or expired capture starts no git command', async () => {
  const r = await repo();
  let started = 0;
  const spawn = (...args: Parameters<typeof directSpawn>) => {
    started += 1;
    return directSpawn(...args);
  };
  const live = new AbortController().signal;
  await assert.rejects(capture(r.dir, dirOf(r), POLICY, spawn, AbortSignal.abort(), clock, Infinity));
  await assert.rejects(capture(r.dir, dirOf(r), POLICY, spawn, live, clock, Date.now() - 1));
  assert.equal(started, 0);
});

test('a clean checkout has no staged, unstaged or untracked change', async () => {
  const r = await repo({ '.gitignore': '*.log\n' });
  const clean = async () => isClean(r.dir, dirOf(r), await take(r), directSpawn);
  assert.equal(await clean(), true);
  await r.write('ignored.log', '1\n');
  assert.equal(await clean(), true, 'ignored files do not count');
  await r.write('a.txt', 'staged\n');
  r.git('add', 'a.txt');
  await r.write('a.txt', 'a\n');
  assert.equal(await clean(), false, 'a staged change the working tree masks');
  r.git('reset', '-q');
  assert.equal(await clean(), true);
  await r.write('new.txt', '1\n');
  r.git('config', 'status.showUntrackedFiles', 'no');
  assert.equal(await clean(), false, 'an untracked file the repo config hides');
  rmSync(join(r.dir, 'new.txt'));
  r.git('update-index', '--assume-unchanged', 'b.txt');
  await r.write('b.txt', 'hidden\n');
  assert.equal(await clean(), false, 'an edit that assume-unchanged hides');
});
