// The injectable git lookup in state.mts and the state/lock helpers it backs.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo, tempDir } from '../../../../tests/support/temp.mts';
import {
  acquireGateLock,
  gitCommonDir,
  gitDir,
  rootSessionStateDir,
  rootSessionStatePath,
  sessionStateDir,
  sessionStatePath,
  setGitLookup,
  staleGroups,
  toolStateDir,
  updateGateLock,
} from './state.mts';

test('a partial fake keeps the other lookups', async () => {
  const r = await tempDir({ git: true });
  const dir = join(r.dir, 'a', 'b');
  const restore = setGitLookup({ gitDir: () => '/a' });
  try {
    assert.equal(gitDir(dir), '/a');
    assert.equal(gitCommonDir(dir), realpathSync(join(r.dir, '.git')));
  } finally {
    restore();
    await r.cleanup();
  }
});

test('restore brings back the previous lookup', async () => {
  const r = await tempDir({ git: true });
  const dir = join(r.dir, 'a');
  const before = gitDir(dir);
  const restore = setGitLookup({ gitDir: () => '/a' });
  try {
    assert.equal(gitDir(dir), '/a');
    restore();
    assert.equal(gitDir(dir), before);
  } finally {
    restore();
    await r.cleanup();
  }
});

const locks = (d: any) =>
  readdirSync(d)
    .filter((f) => /^gate\.lock\.\d+$/.test(f))
    .sort((a, b) => Number(a.split('.')[2]) - Number(b.split('.')[2]));
const put = (d: any, n: any, v: any) => writeFileSync(join(d, `gate.lock.${n}`), JSON.stringify(v));
// A pid no process has: kill(pid, 0) reports ESRCH, as for a dead owner.
const deadPid = (): number => 4_194_304 + 12_345;
const dir = (): string => mkdtempSync(join(tmpdir(), 'gate-'));
// The lock helpers return null when contention loses; these tests expect to win, so keep their result.
const acquire = (...args: any[]): any => (acquireGateLock as any)(...args);

test('sessionStateDir differs per agent', async () => {
  const r = await fakeRepo();
  const a = sessionStateDir({
    repoRoot: r.dir,
    tool: 'verify-gate',
    host: 'claude',
    sessionId: 's/1',
    agentId: 'main',
  });
  const b = sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host: 'claude', sessionId: 's/1', agentId: 'a1' });
  assert.notEqual(a, b);
  assert.ok(existsSync(a) && existsSync(b));
  const base = join(gitDir(r.dir), 'agent-harness', 'verify-gate', 'sessions');
  assert.ok(a.startsWith(base) && b.startsWith(base));
  assert.ok(a.startsWith(toolStateDir(r.dir, 'verify-gate')));
  const root = rootSessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host: 'claude', sessionId: 's/1' });
  assert.equal(root, join(base, 'claude-s_1'));
  assert.equal(a, join(root, 'main'));
  assert.equal(b, join(root, 'a1'));
  assert.ok(!a.slice(base.length).includes('s/1'));
  await r.cleanup();
});

test('a session state path exists without creating it', async () => {
  const r = await fakeRepo();
  const key = { repoRoot: r.dir, tool: 'verify-gate', host: 'claude', sessionId: 's/1', agentId: 'a1' };
  const path = sessionStatePath(key);
  assert.equal(path, join(rootSessionStatePath(key), 'a1'));
  assert.equal(existsSync(path), false, 'the path helper creates nothing');
  assert.equal(existsSync(rootSessionStatePath(key)), false, 'nor its root');
  assert.equal(sessionStateDir(key), path, 'the directory helper returns the same path');
  assert.ok(existsSync(path), 'the directory helper creates it');
  await r.cleanup();
});

test('state lives outside the work tree', async () => {
  const r = await fakeRepo();
  sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host: 'h', sessionId: 's', agentId: 'main' });
  const state = sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host: 'h', sessionId: 's', agentId: 'main' });
  assert.ok(state.startsWith(join(r.dir, '.git')), 'state sits in the git dir, outside the hashed tree');
  await r.cleanup();
});

test('the lock is exclusive', () => {
  const d = dir();
  const a = acquire(d);
  assert.equal(a.path, join(d, 'gate.lock.1'));
  assert.equal(acquire(d), null);
  a.release();
  const b = acquire(d);
  assert.equal(b.path, join(d, 'gate.lock.2'));
  b.release();
});

test("a dead owner's lock is taken over", () => {
  const d = dir();
  put(d, 3, { pid: deadPid(), at: Date.now() });
  const h = acquire(d);
  assert.equal(h.path, join(d, 'gate.lock.4'));
  assert.ok(existsSync(join(d, 'gate.lock.3')));
  h.release();
});

test("a live owner's lock is never taken over", () => {
  const d = dir();
  put(d, 2, { pid: process.pid, at: 0 });
  assert.equal(acquire(d), null);
});

test('two contenders against a dead owner', () => {
  const d = dir();
  put(d, 3, { pid: deadPid(), at: 1 });
  let inner: any;
  const outer = acquire(d, {
    beforeLink() {
      inner = acquire(d);
    },
  });
  assert.equal(inner.path, join(d, 'gate.lock.4'));
  assert.equal(outer, null);
  assert.ok(!existsSync(join(d, 'gate.lock.5')));
});

test('a paused stale contender cannot displace a live owner', () => {
  const d = dir();
  put(d, 5, { pid: deadPid(), at: 1 });
  let c: any;
  const a = acquire(d, {
    beforeLink() {
      acquire(d).release(); // B: 6
      c = acquire(d); // C: 7
    },
  });
  assert.equal(a, null);
  assert.equal(c.path, join(d, 'gate.lock.7'));
  assert.equal(JSON.parse(readFileSync(c.path, 'utf8')).released, undefined);
  assert.equal(locks(d).at(-1), 'gate.lock.7');
  c.release();
});

test('variant: pruned low number is linked, then the contender backs off', () => {
  const d = dir();
  put(d, 5, { pid: deadPid(), at: 1 });
  let c: any;
  const a = acquire(d, {
    beforeLink() {
      acquire(d).release(); // 6
      c = acquire(d); // 7
      unlinkSync(join(d, 'gate.lock.6'));
    },
  });
  assert.equal(a, null);
  assert.equal(JSON.parse(readFileSync(join(d, 'gate.lock.6'), 'utf8')).released, true);
  assert.equal(JSON.parse(readFileSync(c.path, 'utf8')).released, undefined);
  c.release();
});

test('a new lock file has its full content and update rewrites it', () => {
  const d = dir();
  const h = acquire(d);
  const body = JSON.parse(readFileSync(h.path, 'utf8'));
  assert.equal(body.pid, process.pid);
  assert.deepEqual(body.pgids ?? [], []);
  updateGateLock(h, { pgids: [123] });
  assert.deepEqual(JSON.parse(readFileSync(h.path, 'utf8')).pgids, [123]);
  h.update({ pgids: [] });
  assert.equal(readdirSync(d).filter((f) => !f.startsWith('gate.lock.')).length, 0);
  h.release();
  assert.equal(JSON.parse(readFileSync(h.path, 'utf8')).released, true);
});

test('old lower files are pruned and the highest file is never deleted', () => {
  const d = dir();
  const old = new Date(Date.now() - 2 * 3600e3);
  for (const n of [1, 2]) {
    put(d, n, { pid: 1, released: true });
    utimesSync(join(d, `gate.lock.${n}`), old, old);
  }
  put(d, 3, { pid: 1, released: true });
  const h = acquire(d);
  assert.deepEqual(locks(d), ['gate.lock.3', 'gate.lock.4']);
  h.release();
  for (let i = 0; i < 4; i++) acquire(d).release();
  assert.equal(locks(d).at(-1), 'gate.lock.8');
  assert.ok(existsSync(join(d, 'gate.lock.8')));
});

const MAX_AGE = 86_400_000;

test('staleGroups is empty when the newest lock is released', () => {
  const d = dir();
  put(d, 1, { pid: deadPid(), at: Date.now(), pgids: [111], released: true });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
});

test("staleGroups is empty while the lock's holder is alive", () => {
  const d = dir();
  put(d, 1, { pid: process.pid, at: 0, pgids: [111] });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
});

test("staleGroups returns a dead holder's recorded groups", () => {
  const d = dir();
  put(d, 1, { pid: deadPid(), at: Date.now(), pgids: [111, 222] });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), [111, 222]);
});

test('staleGroups ignores a dead lock older than maxAgeMs', () => {
  const d = dir();
  put(d, 1, { pid: deadPid(), at: Date.now() - 25 * 3600e3, pgids: [111] });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
});

test('staleGroups is empty without a lock file or directory', () => {
  const d = dir();
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
  assert.deepEqual(staleGroups(join(d, 'missing'), { maxAgeMs: MAX_AGE }), []);
});

test('staleGroups is empty when pgids is missing or not an array', () => {
  const d = dir();
  put(d, 1, { pid: deadPid(), at: Date.now() });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
  put(d, 1, { pid: deadPid(), at: Date.now(), pgids: 'x' });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
});

test('staleGroups is empty for malformed JSON or a missing at', () => {
  const d = dir();
  writeFileSync(join(d, 'gate.lock.1'), '{not json');
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
  put(d, 1, { pid: deadPid(), pgids: [111] });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
});

test('staleGroups reads only the newest lock', () => {
  const d = dir();
  put(d, 1, { pid: deadPid(), at: Date.now(), pgids: [111] });
  put(d, 2, { pid: process.pid, at: Date.now(), pgids: [], released: true });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), []);
  put(d, 1, { pid: process.pid, at: Date.now(), pgids: [], released: true });
  put(d, 2, { pid: deadPid(), at: Date.now(), pgids: [222] });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), [222]);
});

test('staleGroups returns only positive integer groups', () => {
  const d = dir();
  put(d, 1, { pid: deadPid(), at: Date.now(), pgids: [0, -7, 1.5, '9', 111] });
  assert.deepEqual(staleGroups(d, { maxAgeMs: MAX_AGE }), [111]);
});
