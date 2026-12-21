// Edit tracking: per-agent `edited` markers, the session-wide check, and the worktree fingerprint
// that tells whether a call changed any file.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { SpawnOptions, SpawnResult } from '../../../../hook-runtime/api/lib/handler.types.mts';
import {
  fingerprintFile,
  isEdited,
  markEdited,
  pendingFingerprints,
  sessionEdited,
  worktreeFingerprint,
} from './edits.mts';

const tmp = (): string => mkdtempSync(join(tmpdir(), 'edits-test-'));
const result = (code: number, stdout = ''): SpawnResult => ({
  code,
  signal: null,
  timedOut: false,
  truncated: false,
  stdout,
  stderr: '',
});

interface Call {
  argv: readonly unknown[];
  opts?: SpawnOptions;
}
// Answers rev-parse from `heads` (one per call) and status from `statuses`; the last entry repeats.
function fakeSpawn(heads: SpawnResult[], statuses: SpawnResult[]) {
  const calls: Call[] = [];
  let h = 0;
  let s = 0;
  const spawn = async (argv: readonly unknown[], opts?: SpawnOptions): Promise<SpawnResult> => {
    calls.push({ argv, opts });
    if (argv[1] === 'rev-parse') return heads[Math.min(h++, heads.length - 1)]!;
    return statuses[Math.min(s++, statuses.length - 1)]!;
  };
  return { spawn: spawn as any, calls };
}

test('markEdited then isEdited is true; a fresh folder is false', () => {
  const dir = join(tmp(), 's', 'main');
  assert.equal(isEdited(dir), false);
  markEdited(dir);
  markEdited(dir);
  assert.equal(isEdited(dir), true);
});

test("sessionEdited sees a sibling agent's marker", () => {
  const root = join(tmp(), 's');
  markEdited(join(root, 'agent-1'));
  mkdirSync(join(root, 'main'), { recursive: true });
  assert.equal(sessionEdited(join(root, 'main')), true);
  assert.equal(isEdited(join(root, 'main')), false);
});

test('sessionEdited is false when no agent edited', () => {
  const root = join(tmp(), 's');
  mkdirSync(join(root, 'main'), { recursive: true });
  mkdirSync(join(root, 'agent-1'), { recursive: true });
  assert.equal(sessionEdited(join(root, 'main')), false);
});

test('fingerprint runs rev-parse and git status with the exact argv and GIT_OPTIONAL_LOCKS=0', async () => {
  const repo = tmp();
  const { spawn, calls } = fakeSpawn([result(0, 'abc\n')], [result(0, '')]);
  await worktreeFingerprint({ repoRoot: repo, spawn });
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      ['git', 'rev-parse', '-q', '--verify', 'HEAD'],
      ['git', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'],
    ],
  );
  for (const c of calls) {
    assert.equal(c.opts?.cwd, repo);
    assert.equal(c.opts?.env?.GIT_OPTIONAL_LOCKS, '0');
  }
});

test('a moved HEAD on a clean tree changes the fingerprint', async () => {
  const repo = tmp();
  const a = await worktreeFingerprint({
    repoRoot: repo,
    spawn: fakeSpawn([result(0, 'aaa\n')], [result(0, '')]).spawn,
  });
  const b = await worktreeFingerprint({
    repoRoot: repo,
    spawn: fakeSpawn([result(0, 'bbb\n')], [result(0, '')]).spawn,
  });
  assert.ok(a && b);
  assert.notEqual(a, b);
});

test('an unborn HEAD is not an error', async () => {
  const fp = await worktreeFingerprint({
    repoRoot: tmp(),
    spawn: fakeSpawn([result(1, '')], [result(0, '')]).spawn,
  });
  assert.equal(typeof fp, 'string');
});

test('second write to a dirty file changes the fingerprint', async () => {
  const repo = tmp();
  const { spawn } = fakeSpawn([result(0, 'abc\n')], [result(0, ' M a.txt\0')]);
  writeFileSync(join(repo, 'a.txt'), 'one');
  const first = await worktreeFingerprint({ repoRoot: repo, spawn });
  writeFileSync(join(repo, 'a.txt'), 'one more');
  const second = await worktreeFingerprint({ repoRoot: repo, spawn });
  assert.ok(first && second);
  assert.notEqual(first, second);
});

test('same status and unchanged files give the same fingerprint', async () => {
  const repo = tmp();
  writeFileSync(join(repo, 'a.txt'), 'one');
  const run = () =>
    worktreeFingerprint({ repoRoot: repo, spawn: fakeSpawn([result(0, 'abc\n')], [result(0, ' M a.txt\0')]).spawn });
  assert.equal(await run(), await run());
});

test('a listed path that is gone is hashed as missing, without throwing', async () => {
  const fp = await worktreeFingerprint({
    repoRoot: tmp(),
    spawn: fakeSpawn([result(0, 'abc\n')], [result(0, ' D gone.txt\0?? new.txt\0')]).spawn,
  });
  assert.equal(typeof fp, 'string');
});

test('non-zero exit, a throwing spawn and an aborted signal each return null', async () => {
  const repo = tmp();
  assert.equal(
    await worktreeFingerprint({ repoRoot: repo, spawn: fakeSpawn([result(0, 'a')], [result(128)]).spawn }),
    null,
  );
  const throwing: any = async () => {
    throw new Error('boom');
  };
  assert.equal(await worktreeFingerprint({ repoRoot: repo, spawn: throwing }), null);
  const ctl = new AbortController();
  ctl.abort();
  const { spawn } = fakeSpawn([result(0, 'a')], [result(0, '')]);
  assert.equal(await worktreeFingerprint({ repoRoot: repo, spawn, signal: ctl.signal }), null);
});

test('fingerprintFile sanitizes the call id', () => {
  assert.ok(fingerprintFile('/x/state', 'a/b:c').endsWith('calls/a_b_c.fp'));
});

test('pendingFingerprints lists leftover .fp files and ignores other call files', () => {
  const dir = tmp();
  mkdirSync(join(dir, 'calls'));
  writeFileSync(join(dir, 'calls', 'b.fp'), '');
  writeFileSync(join(dir, 'calls', 'a.fp'), '');
  writeFileSync(join(dir, 'calls', 'c.json'), '');
  assert.deepEqual(pendingFingerprints(dir), [join(dir, 'calls', 'a.fp'), join(dir, 'calls', 'b.fp')]);
  assert.deepEqual(pendingFingerprints(join(dir, 'nowhere')), []);
});

test('a rev-parse failure other than an unborn HEAD returns null', async () => {
  const spawn = fakeSpawn([result(128)], [result(0, '')]).spawn;
  assert.equal(await worktreeFingerprint({ repoRoot: tmp(), spawn }), null);
});
