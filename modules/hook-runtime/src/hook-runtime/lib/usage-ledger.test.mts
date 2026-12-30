import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo, tempDir } from '../../../../../tests/support/temp.mts';
import { setGitLookup } from '../../../api/lib/state.mts';
import { parseLedger } from '../../../api/lib/usage.mts';
import type { UsageEntry } from '../../../api/lib/usage.types.mts';
import { agentLedger, claimSession, pruneUsage, recordUsage, USAGE_MAX_AGE_MS, usageRoot } from './usage-ledger.mts';

const OWNER = { host: 'claude-code', session: 'S', agent: 'main' };
const DAY = 24 * 3600 * 1000;
const NOW = Date.UTC(2026, 11, 30);

const entry = (id: string): UsageEntry => ({
  v: 1,
  id,
  at: NOW,
  host: 'claude-code',
  session: 'S',
  agent: 'main',
  model: 'm',
  input: 1,
  cacheRead: 2,
  cacheWrite: 3,
  output: 4,
});

const ids = (file: string): string[] => parseLedger(readFileSync(file, 'utf8')).map((e) => e.id);

// Writes a session folder whose files are `daysOld` days old.
function session(repo: string, name: string, ...daysOld: number[]): string {
  const dir = join(usageRoot(repo), name);
  mkdirSync(dir, { recursive: true });
  daysOld.forEach((days, i) => {
    const file = join(dir, i === 0 ? 'session.json' : `a${i}.jsonl`);
    writeFileSync(file, '{}');
    const at = new Date(NOW - days * DAY);
    utimesSync(file, at, at);
  });
  return dir;
}

test('a second recording appends nothing', async () => {
  const r = await fakeRepo();
  try {
    assert.deepEqual(recordUsage(r.dir, OWNER, [entry('m1'), entry('m2')]), [entry('m1'), entry('m2')]);
    assert.deepEqual(recordUsage(r.dir, OWNER, [entry('m1'), entry('m2')]), []);
    assert.deepEqual(ids(agentLedger(r.dir, OWNER)), ['m1', 'm2']);
    assert.equal(
      agentLedger(r.dir, OWNER),
      join(realpathSync(r.dir), '.git/agent-harness/usage/claude-code-S/main.jsonl'),
    );
  } finally {
    await r.cleanup();
  }
});

test('ids repeated inside one call are appended once', async () => {
  const r = await fakeRepo();
  try {
    assert.equal(recordUsage(r.dir, OWNER, [entry('m1'), entry('m1')]).length, 1);
  } finally {
    await r.cleanup();
  }
});

test('a partial last line does not swallow the next entry', async () => {
  const r = await fakeRepo();
  try {
    const file = agentLedger(r.dir, OWNER);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '{"v":1,"id":"x');
    recordUsage(r.dir, OWNER, [entry('m1')]);
    assert.deepEqual(ids(file), ['m1']);
  } finally {
    await r.cleanup();
  }
});

test('an unwritable ledger returns nothing', async () => {
  const r = await fakeRepo();
  try {
    mkdirSync(dirname(usageRoot(r.dir)), { recursive: true });
    writeFileSync(usageRoot(r.dir), 'a file');
    assert.deepEqual(recordUsage(r.dir, OWNER, [entry('m1')]), []);
    claimSession(r.dir, OWNER);
  } finally {
    await r.cleanup();
  }
});

test('names stay below the ledger', async () => {
  const r = await fakeRepo();
  try {
    const file = agentLedger(r.dir, { host: 'claude-code', session: '../../x', agent: 'a/b' });
    assert.equal(dirname(dirname(file)), usageRoot(r.dir));
  } finally {
    await r.cleanup();
  }
});

test('session.json is written once, with the real path of the checkout', async () => {
  const r = await fakeRepo();
  const link = await tempDir();
  try {
    const linked = join(link.dir, 'repo');
    symlinkSync(r.dir, linked);
    claimSession(linked, OWNER, '/t.jsonl');
    const file = join(usageRoot(r.dir), 'claude-code-S', 'session.json');
    const first = readFileSync(file, 'utf8');
    assert.deepEqual(JSON.parse(first), {
      v: 1,
      host: 'claude-code',
      session: 'S',
      worktree: realpathSync(r.dir),
      transcript: '/t.jsonl',
    });
    claimSession(r.dir, OWNER, '/other.jsonl');
    assert.equal(readFileSync(file, 'utf8'), first);
  } finally {
    await r.cleanup();
    await link.cleanup();
  }
});

test('the worktree is the top level, also from a subfolder', async () => {
  const r = await fakeRepo();
  const restore = setGitLookup({ showToplevel: () => realpathSync(r.dir) });
  try {
    mkdirSync(join(r.dir, 'sub'));
    claimSession(join(r.dir, 'sub'), OWNER);
    const file = join(usageRoot(r.dir), 'claude-code-S', 'session.json');
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).worktree, realpathSync(r.dir));
  } finally {
    restore();
    await r.cleanup();
  }
});

test('prune deletes only folders with no file of the last 90 days', async () => {
  assert.equal(USAGE_MAX_AGE_MS, 90 * DAY);
  const r = await fakeRepo();
  const outside = await tempDir();
  try {
    const old = session(r.dir, 'claude-code-old', 91, 91);
    const mixed = session(r.dir, 'claude-code-mixed', 91, 89);
    const own = session(r.dir, 'claude-code-own', 91);
    const target = join(outside.dir, 'keep');
    mkdirSync(target);
    writeFileSync(join(target, 'f'), 'x');
    const at = new Date(NOW - 200 * DAY);
    utimesSync(join(target, 'f'), at, at);
    symlinkSync(target, join(usageRoot(r.dir), 'claude-code-link'));
    const sessionFile = join(own, 'session.json');
    const bytes = readFileSync(sessionFile, 'utf8');

    pruneUsage(r.dir, { host: 'claude-code', session: 'own' }, NOW);

    assert.equal(existsSync(old), false);
    assert.equal(existsSync(mixed), true);
    assert.equal(existsSync(own), true);
    assert.equal(statSync(sessionFile).mtimeMs, NOW);
    assert.equal(readFileSync(sessionFile, 'utf8'), bytes);
    assert.equal(existsSync(join(usageRoot(r.dir), 'claude-code-link')), true);
    assert.equal(existsSync(join(target, 'f')), true);

    pruneUsage(r.dir, { host: 'claude-code', session: 'other' }, NOW);
    assert.equal(existsSync(own), true);
  } finally {
    await r.cleanup();
    await outside.cleanup();
  }
});

test('prune without a ledger does nothing', async () => {
  const r = await fakeRepo();
  try {
    pruneUsage(r.dir, OWNER, NOW);
    assert.equal(existsSync(usageRoot(r.dir)), false);
  } finally {
    await r.cleanup();
  }
});
