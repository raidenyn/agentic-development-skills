// The conductor run mark (spec "Conductor phase stop", design D1, D2): `<git dir>/agent-harness/
// conductor-run.json` of the event's own checkout, read from the filesystem alone. Unit tests start
// no git process, so every layout is written by hand.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { fakeRepo, tempDir } from '../../../../../tests/support/temp.mts';
import type { TempDir } from '../../../../../tests/support/temp.mts';
import {
  checkoutGitDir,
  ownerMatches,
  readRunMark,
  readRunMarkWithId,
  readRunOwner,
  RUN_OWNER,
  writeRunOwner,
} from './run-mark.mts';
import { StopError } from '../../../../rule-engine/api/lib/git-layout.mts';
import type { MarkRead, RunMark, RunOwner } from './run-mark.types.mts';

const VALID = { launchKey: 'o/r#38 attempt 1', phase: 'plan', handoff: null } as const;
const MARK = ['agent-harness', 'conductor-run.json'];
const MARK_PATH = (gitDir: string) => join(gitDir, ...MARK);
const OWNER_PATH = (gitDir: string) => join(gitDir, ...RUN_OWNER);

/** Registers a fixture's removal, so a failed assertion leaves no temporary folder behind. */
function track<T extends TempDir>(t: TestContext, dir: T): T {
  t.after(() => dir.cleanup());
  return dir;
}

const writeMark = (gitDir: string, value: unknown): void => {
  const path = MARK_PATH(gitDir);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
};

const writeOwnerFile = (gitDir: string, text: string): void => {
  const path = OWNER_PATH(gitDir);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

/** The owner record a claim by `sessionId` would write for a mark read from disk. */
const ownerOf = (read: MarkRead, overrides: Partial<RunOwner> = {}): RunOwner => ({
  launchKey: read.mark.launchKey,
  phase: read.mark.phase,
  mark: read.id,
  host: 'claude-code',
  sessionId: 's1',
  ...overrides,
});

test('a main checkout mark keeps only the predicate fields', async (t) => {
  const repo = track(t, await fakeRepo());
  writeMark(join(repo.dir, '.git'), { ...VALID, reviewRounds: 5 });
  assert.deepEqual(readRunMark(repo.dir), VALID);
});

test('a linked checkout reads its gitdir, absolute or relative to the checkout', async (t) => {
  const home = track(t, await tempDir());
  const root = await realpath(home.dir);
  const checkout = join(root, 'wt');
  const gitdir = join(root, 'store', 'worktrees', 't1');
  mkdirSync(checkout, { recursive: true });
  writeMark(gitdir, VALID);

  writeFileSync(join(checkout, '.git'), `gitdir: ${gitdir}\n`);
  assert.equal(checkoutGitDir(checkout), gitdir, 'an absolute gitdir');
  assert.deepEqual(readRunMark(checkout), VALID);

  writeFileSync(join(checkout, '.git'), 'gitdir: ../store/worktrees/t1\n');
  assert.equal(checkoutGitDir(checkout), gitdir, 'a gitdir relative to the checkout');
  assert.deepEqual(readRunMark(checkout), VALID);
});

test('a submodule reads its own gitdir', async (t) => {
  const home = track(t, await tempDir());
  const root = await realpath(home.dir);
  const checkout = join(root, 'super', 'sm');
  const gitdir = join(root, 'super', '.git', 'modules', 'sm');
  mkdirSync(checkout, { recursive: true });
  writeMark(gitdir, VALID);
  writeFileSync(join(checkout, '.git'), 'gitdir: ../.git/modules/sm\n');
  assert.equal(checkoutGitDir(checkout), gitdir);
  assert.deepEqual(readRunMark(checkout), VALID);
});

test('a linked worktree ignores its commondir', async (t) => {
  const home = track(t, await tempDir());
  const root = await realpath(home.dir);
  const checkout = join(root, 'wt');
  const common = join(root, '.git');
  const gitdir = join(common, 'worktrees', 't1');
  mkdirSync(checkout, { recursive: true });
  mkdirSync(gitdir, { recursive: true });
  writeFileSync(join(gitdir, 'commondir'), '../..\n');
  writeFileSync(join(checkout, '.git'), `gitdir: ${gitdir}\n`);
  writeMark(common, { ...VALID, launchKey: 'common' });
  writeMark(gitdir, { ...VALID, launchKey: 'worktree' });
  assert.deepEqual(readRunMark(checkout), { ...VALID, launchKey: 'worktree' }, 'the worktree gitdir wins');
});

test('a nested project root reads the checkout mark', async (t) => {
  const repo = track(t, await fakeRepo());
  mkdirSync(join(repo.dir, 'a', 'b'), { recursive: true });
  writeMark(join(repo.dir, '.git'), VALID);
  assert.deepEqual(readRunMark(join(repo.dir, 'a', 'b')), VALID);
});

test('an absent mark and no checkout are no mark', async (t) => {
  const repo = track(t, await fakeRepo());
  assert.equal(readRunMark(repo.dir), null, 'an absent mark');
  const plain = track(t, await tempDir());
  const root = await realpath(plain.dir);
  assert.equal(checkoutGitDir(root), null, 'no checkout');
  assert.equal(readRunMark(root), null);
});

test('each handoff value parses', async (t) => {
  const repo = track(t, await fakeRepo());
  const gitDir = join(repo.dir, '.git');
  const handoffs: RunMark['handoff'][] = [null, 'plan-reported', 'waiting', 'pr-armed', 'item-closed'];
  for (const handoff of handoffs) {
    writeMark(gitDir, { ...VALID, handoff });
    assert.deepEqual(readRunMark(repo.dir), { ...VALID, handoff });
  }
});

test('each step- handoff parses', async (t) => {
  const repo = track(t, await fakeRepo());
  const gitDir = join(repo.dir, '.git');
  const handoffs: RunMark['handoff'][] = ['step-done', 'step-question', 'step-waiting', 'step-stopped'];
  for (const handoff of handoffs) {
    writeMark(gitDir, { ...VALID, run: '8a0d', handoff });
    assert.deepEqual(readRunMark(repo.dir), { ...VALID, handoff });
  }
});

test('an invalid mark is a StopError', async (t) => {
  const repo = track(t, await fakeRepo());
  const path = MARK_PATH(join(repo.dir, '.git'));
  mkdirSync(dirname(path), { recursive: true });
  const cases: [string, string][] = [
    ['a handoff that is not a handoff', JSON.stringify({ ...VALID, handoff: 'done' })],
    ['an unknown phase', JSON.stringify({ ...VALID, phase: 'review' })],
    ['an empty launch key', JSON.stringify({ ...VALID, launchKey: '' })],
    ['a missing handoff', JSON.stringify({ launchKey: VALID.launchKey, phase: VALID.phase })],
    ['an array', JSON.stringify([VALID])],
    ['not JSON', 'not json'],
  ];
  for (const [name, text] of cases) {
    writeFileSync(path, text);
    assert.throws(() => readRunMark(repo.dir), StopError, name);
  }
});

test('a damaged mark file is a StopError', async (t) => {
  const repo = track(t, await fakeRepo());
  const path = MARK_PATH(join(repo.dir, '.git'));
  mkdirSync(dirname(path), { recursive: true });

  writeFileSync(path, Buffer.from([0x7b, 0xff, 0x7d]));
  assert.throws(() => readRunMark(repo.dir), StopError, 'invalid UTF-8');

  writeFileSync(path, 'x'.repeat(65537));
  assert.throws(() => readRunMark(repo.dir), StopError, 'a mark over the read limit');

  rmSync(path);
  mkdirSync(path, { recursive: true });
  assert.throws(() => readRunMark(repo.dir), StopError, 'a directory at the mark path');
});

test('the identity changes on rename rewrite', async (t) => {
  const repo = track(t, await fakeRepo());
  const gitDir = join(repo.dir, '.git');
  const path = MARK_PATH(gitDir);
  writeMark(gitDir, VALID);
  const first = readRunMarkWithId(repo.dir);
  assert.ok(first !== null);

  writeFileSync(`${path}.tmp`, JSON.stringify(VALID));
  renameSync(`${path}.tmp`, path);

  const second = readRunMarkWithId(repo.dir);
  assert.ok(second !== null);
  assert.notDeepEqual(second.id, first.id, 'a rewrite through rename gives a new identity');
  assert.deepEqual(second.mark, VALID);
  assert.equal(second.gitDir, join(await realpath(repo.dir), '.git'));
});

test('a valid owner record is read', async (t) => {
  const repo = track(t, await fakeRepo());
  const gitDir = join(repo.dir, '.git');
  writeMark(gitDir, VALID);
  const read = readRunMarkWithId(repo.dir);
  assert.ok(read !== null);
  const owner = ownerOf(read);
  writeOwnerFile(gitDir, JSON.stringify(owner));
  assert.deepEqual(readRunOwner(gitDir), owner);
});

test('an invalid owner record is null', async (t) => {
  const repo = track(t, await fakeRepo());
  const gitDir = join(repo.dir, '.git');
  writeMark(gitDir, VALID);
  const read = readRunMarkWithId(repo.dir);
  assert.ok(read !== null);
  const owner = ownerOf(read);

  assert.equal(readRunOwner(gitDir), null, 'a missing owner record');

  const cases: [string, string][] = [
    ['not JSON', 'not json'],
    ['an oversized record', 'x'.repeat(65537)],
    ['a missing session id', JSON.stringify({ ...owner, sessionId: undefined })],
    ['an empty session id', JSON.stringify({ ...owner, sessionId: '' })],
    ['an unknown phase', JSON.stringify({ ...owner, phase: 'done' })],
    ['a mark that is not an object', JSON.stringify({ ...owner, mark: 5 })],
    ['a mark that is not three finite numbers', JSON.stringify({ ...owner, mark: { ino: 1, mtimeMs: null, size: 3 } })],
  ];
  for (const [name, text] of cases) {
    writeOwnerFile(gitDir, text);
    assert.equal(readRunOwner(gitDir), null, name);
  }

  const path = OWNER_PATH(gitDir);
  rmSync(path);
  mkdirSync(path, { recursive: true });
  assert.equal(readRunOwner(gitDir), null, 'a directory at the owner path');
});

test('ownerMatches compares key and identity', async (t) => {
  const repo = track(t, await fakeRepo());
  writeMark(join(repo.dir, '.git'), VALID);
  const read = readRunMarkWithId(repo.dir);
  assert.ok(read !== null);
  const owner = ownerOf(read);

  assert.equal(ownerMatches(owner, read), true, 'an equal record');
  assert.equal(ownerMatches(null, read), false, 'no record');

  const variants: [string, RunOwner][] = [
    ['a different launch key', { ...owner, launchKey: `${owner.launchKey} 2` }],
    ['a different phase', { ...owner, phase: 'implement' }],
    ['a different inode', { ...owner, mark: { ...owner.mark, ino: owner.mark.ino + 1 } }],
    ['a different mtime', { ...owner, mark: { ...owner.mark, mtimeMs: owner.mark.mtimeMs + 1 } }],
    ['a different size', { ...owner, mark: { ...owner.mark, size: owner.mark.size + 1 } }],
  ];
  for (const [name, variant] of variants) assert.equal(ownerMatches(variant, read), false, name);
});

test('writeRunOwner leaves the mark alone', async (t) => {
  const repo = track(t, await fakeRepo());
  const gitDir = join(repo.dir, '.git');
  writeMark(gitDir, VALID);
  const read = readRunMarkWithId(repo.dir);
  assert.ok(read !== null);
  const before = readFileSync(MARK_PATH(gitDir));

  writeRunOwner(gitDir, ownerOf(read));

  assert.deepEqual(readRunOwner(gitDir), ownerOf(read));
  assert.deepEqual(readFileSync(MARK_PATH(gitDir)), before, 'the mark bytes are unchanged');
  assert.deepEqual(
    readdirSync(dirname(OWNER_PATH(gitDir))).filter((name) => name.endsWith('.tmp')),
    [],
  );
});

test('a failed write removes its temp file and rethrows', async (t) => {
  const repo = track(t, await fakeRepo());
  const gitDir = join(repo.dir, '.git');
  writeMark(gitDir, VALID);
  const read = readRunMarkWithId(repo.dir);
  assert.ok(read !== null);
  mkdirSync(OWNER_PATH(gitDir), { recursive: true });

  assert.throws(() => writeRunOwner(gitDir, ownerOf(read)), { code: 'EISDIR' });
  assert.deepEqual(
    readdirSync(dirname(OWNER_PATH(gitDir))).filter((name) => name.endsWith('.tmp')),
    [],
  );
});
