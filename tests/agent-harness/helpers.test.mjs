import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { ASSETS, fakeOpencodeCtx, fakeOpencodeServer, linkedWorktree, runNode, tempRepo } from './helpers.mjs';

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

test('fakeOpencodeCtx buffers emits until its first subscriber, while the shared server never replays', async () => {
  const nextWithin = (iterator, what) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), 200);
      iterator.next().then(
        (r) => {
          clearTimeout(timer);
          resolve(r);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });

  const f = fakeOpencodeCtx('/repo', { sessions: { s1: { id: 's1' } } });
  f.emit('session.created', 's1');
  f.emit('session.execution.started', 's1');
  const controller = new AbortController();
  const stream = f.ctx.event.subscribe({ signal: controller.signal });
  f.emit('session.execution.succeeded', 's1'); // after the first subscribe, it flows through
  const seen = [];
  const iterator = stream[Symbol.asyncIterator]();
  for (let i = 0; i < 3; i++) {
    const r = await nextWithin(iterator, `buffered event ${i + 1}`);
    if (r.done) break;
    seen.push(r.value.type);
  }
  controller.abort();
  assert.deepEqual(seen, ['session.created', 'session.execution.started', 'session.execution.succeeded']);

  const server = fakeOpencodeServer({ sessions: { s1: { id: 's1' } } });
  const c = server.ctx('/repo');
  server.emit('session.created', 's1');
  const lateController = new AbortController();
  const late = c.ctx.event.subscribe({ signal: lateController.signal });
  const first = await Promise.race([
    late.next().then((r) => (r.done ? 'none' : r.value.type)),
    new Promise((r) => setTimeout(() => r('none'), 20)),
  ]);
  lateController.abort();
  assert.equal(first, 'none', 'the shared server does not replay');
});

test('linkedWorktree creates a worktree that shares the common dir', async () => {
  const repo = await tempRepo();
  const wt = await linkedWorktree(repo);
  try {
    const common = (dir) =>
      realpathSync(
        resolve(dir, execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: dir, encoding: 'utf8' }).trim()),
      );
    const gitDir = (dir) =>
      execFileSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: dir, encoding: 'utf8' }).trim();
    assert.equal(common(wt.dir), common(repo.dir));
    assert.notEqual(gitDir(wt.dir), gitDir(repo.dir));
    assert.equal(wt.dir, realpathSync(wt.dir));
  } finally {
    await repo.cleanup();
    await wt.cleanup();
  }
});
