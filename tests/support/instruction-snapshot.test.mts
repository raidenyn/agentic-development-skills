// The snapshot every check group stands on: the in-memory builder answers each documented kind of
// entry, and the git-backed builder parses one injected runner's output (real git is Task 14).
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { GitError, gitSnapshot, normalizeText } from '../../modules/instruction-files/src/instruction-files/lib/snapshot.mts';
import type { GitRunner, Snapshot } from '../../modules/instruction-files/src/instruction-files/lib/snapshot.types.mts';
import { memorySnapshot } from './instruction-snapshot.mts';
import { tempDir } from './temp.mts';

const RULES_LINK = '.claude/rules';
const BAR_LINK = '.claude/skills/bar';
const BAZ_LINK = '.claude/skills/baz';
const FOO_LINK = '.claude/skills/foo';

/** One memory snapshot with every kind of entry the brief names. */
function memoryFixture(): Snapshot {
  return memorySnapshot({
    files: {
      'AGENTS.md': 'a\r\nb\rc',
      'docs/AGENTS.md': 'nested',
      'latin.txt': 'aä',
      'untracked.txt': 'x',
    },
    untracked: ['untracked.txt'],
    links: { [RULES_LINK]: '../.agents/rules' },
    untrackedLinks: { [FOO_LINK]: '../../.agents/skills/foo' },
    committedLinks: { [BAR_LINK]: '../../.agents/skills/bar' },
    standIns: { [BAZ_LINK]: { content: 'stand-in', target: '../../.agents/skills/baz' } },
    dirs: ['docs', '.claude'],
    unreadable: ['secret.txt'],
    platform: 'win32',
  });
}

test('normalizeText turns CRLF and lone CR into LF', () => {
  assert.equal(normalizeText('a\r\nb\rc'), 'a\nb\nc');
  assert.equal(normalizeText('a\nb'), 'a\nb');
  assert.equal(normalizeText('a\r\r\n'), 'a\n\n');
});

test('memorySnapshot lists every entry sorted and indexes the tracked ones', () => {
  const snap = memoryFixture();
  assert.deepEqual(snap.files, [
    RULES_LINK,
    BAR_LINK,
    BAZ_LINK,
    FOO_LINK,
    'AGENTS.md',
    'docs/AGENTS.md',
    'latin.txt',
    'secret.txt',
    'untracked.txt',
  ]);
  assert.deepEqual([...snap.index.keys()].sort(), [
    RULES_LINK,
    BAR_LINK,
    BAZ_LINK,
    'AGENTS.md',
    'docs/AGENTS.md',
    'latin.txt',
  ]);
  assert.equal(snap.index.get(RULES_LINK)?.mode, '120000');
  assert.equal(snap.index.get(BAR_LINK)?.mode, '120000');
  assert.equal(snap.index.get(BAZ_LINK)?.mode, '120000');
  assert.equal(snap.index.get('AGENTS.md')?.mode, '100644');
  assert.equal(snap.index.has(FOO_LINK), false);
  assert.equal(snap.index.has('untracked.txt'), false);
  assert.equal(snap.index.has('secret.txt'), false);
});

test('memorySnapshot holds every link path in links, tracked or not', () => {
  const snap = memoryFixture();
  assert.deepEqual([...snap.links].sort(), [RULES_LINK, BAR_LINK, BAZ_LINK, FOO_LINK]);
  assert.equal(snap.links.has('AGENTS.md'), false);
  assert.equal(snap.links.has('docs'), false);
});

test('memorySnapshot reads text with CRLF normalised and null when unreadable', () => {
  const snap = memoryFixture();
  assert.equal(snap.read('AGENTS.md'), 'a\nb\nc');
  assert.equal(snap.read('latin.txt'), 'aä');
  assert.equal(snap.read('untracked.txt'), 'x');
  assert.equal(snap.read(BAZ_LINK), 'stand-in');
  assert.equal(snap.read('secret.txt'), null);
  assert.equal(snap.read(RULES_LINK), null);
  assert.equal(snap.read(BAR_LINK), null);
  assert.equal(snap.read('missing.md'), null);
});

test('memorySnapshot sizes the UTF-8 bytes of the content', () => {
  const snap = memoryFixture();
  assert.equal(snap.size('AGENTS.md'), 6);
  assert.equal(snap.size('latin.txt'), 3);
  assert.equal(snap.size(BAZ_LINK), 8);
  assert.equal(snap.size('secret.txt'), null);
  assert.equal(snap.size(RULES_LINK), null);
  assert.equal(snap.size('missing.md'), null);
});

test('memorySnapshot reads link targets only where the worktree holds a link', () => {
  const snap = memoryFixture();
  assert.equal(snap.readlink(RULES_LINK), '../.agents/rules');
  assert.equal(snap.readlink(FOO_LINK), '../../.agents/skills/foo');
  assert.equal(snap.readlink(BAR_LINK), null);
  assert.equal(snap.readlink(BAZ_LINK), null);
  assert.equal(snap.readlink('AGENTS.md'), null);
});

test('memorySnapshot answers blob for a tracked, a committed and a stand-in link', () => {
  const snap = memoryFixture();
  assert.equal(snap.blob(snap.index.get(RULES_LINK)?.sha as string), '../.agents/rules');
  assert.equal(snap.blob(snap.index.get(BAR_LINK)?.sha as string), '../../.agents/skills/bar');
  assert.equal(snap.blob(snap.index.get(BAZ_LINK)?.sha as string), '../../.agents/skills/baz');
  assert.throws(() => snap.blob('no-such-blob'));
});

test('memorySnapshot knows which worktree entries exist and which are directories', () => {
  const snap = memoryFixture();
  for (const path of ['AGENTS.md', 'docs', '.claude', RULES_LINK, FOO_LINK, BAZ_LINK, 'secret.txt']) {
    assert.equal(snap.lexists(path), true, path);
  }
  assert.equal(snap.lexists(BAR_LINK), false);
  assert.equal(snap.lexists('missing.md'), false);
  assert.equal(snap.isDir('docs'), true);
  assert.equal(snap.isDir('.claude'), true);
  assert.equal(snap.isDir('AGENTS.md'), false);
  assert.equal(snap.isDir(RULES_LINK), false);
  assert.equal(snap.isDir(BAR_LINK), false);
  assert.equal(snap.isDir('missing'), false);
});

test('memorySnapshot keeps the given platform, or the process one', () => {
  assert.equal(memoryFixture().platform, 'win32');
  assert.equal(memorySnapshot({}).platform, process.platform);
  const empty = memorySnapshot({});
  assert.deepEqual(empty.files, []);
  assert.equal(empty.index.size, 0);
  assert.equal(empty.links.size, 0);
});

const SHA_RULES = 'sha-rules';
const SHA_BAR = 'sha-bar';

function fakeGit(outputs: Record<string, string>): { run: GitRunner; calls: string[][] } {
  const calls: string[][] = [];
  const run: GitRunner = (args) => {
    calls.push(args);
    const output = outputs[args.join(' ')];
    if (output === undefined) throw new Error(`unexpected git call: ${args.join(' ')}`);
    return output;
  };
  return { run, calls };
}

/** A temp repo with a CRLF file, a non-ASCII file, an invalid-UTF-8 file and an untracked link. */
async function snapshotRepo() {
  const repo = await tempDir({
    files: {
      'AGENTS.md': 'one\r\ntwo\r\n',
      'docs/AGENTS.md': 'nested',
      'latin.txt': 'aä',
    },
  });
  writeFileSync(join(repo.dir, 'binary.bin'), Buffer.from([0xff, 0xfe, 0x41]));
  mkdirSync(join(repo.dir, '.claude'), { recursive: true });
  symlinkRules(repo.dir);
  return repo;
}

function symlinkRules(dir: string): void {
  symlinkSync('../.agents/rules', join(dir, '.claude', 'rules'));
}

/** The two git outputs: a `/`-ending nested worktree, malformed index lines, and a committed link. */
function gitOutputs(): Record<string, string> {
  const listed = [
    'AGENTS.md',
    'docs/AGENTS.md',
    'latin.txt',
    'binary.bin',
    '.claude/rules',
    '.claude/skills/bar',
    'vendor/nested-worktree/',
  ];
  const index = [
    '100644 sha-agents 0\tAGENTS.md',
    '100644 sha-docs 0\tdocs/AGENTS.md',
    '100644 sha-latin 0\tlatin.txt',
    '100644 sha-binary 0\tbinary.bin',
    `120000 ${SHA_RULES} 0\t.claude/rules`,
    `120000 ${SHA_BAR} 0\t.claude/skills/bar`,
    'garbage-without-a-tab',
    '100644\tno-sha.ts',
  ];
  return {
    'ls-files -z -co --exclude-standard': `${listed.join('\0')}\0`,
    'ls-files -s -z': `${index.join('\0')}\0`,
    [`cat-file -p ${SHA_BAR}`]: '../../.agents/skills/bar',
  };
}

test('gitSnapshot runs each listing command once and sorts the file list', async () => {
  const repo = await snapshotRepo();
  try {
    const { run, calls } = fakeGit(gitOutputs());
    const snap = gitSnapshot(repo.dir, run);
    assert.deepEqual(calls, [
      ['ls-files', '-z', '-co', '--exclude-standard'],
      ['ls-files', '-s', '-z'],
    ]);
    assert.deepEqual(snap.files, [
      '.claude/rules',
      '.claude/skills/bar',
      'AGENTS.md',
      'binary.bin',
      'docs/AGENTS.md',
      'latin.txt',
    ]);
    assert.equal(snap.index.size, 6);
    assert.deepEqual(snap.index.get('.claude/skills/bar'), { mode: '120000', sha: SHA_BAR });
    assert.deepEqual(snap.index.get('AGENTS.md'), { mode: '100644', sha: 'sha-agents' });
    assert.deepEqual([...snap.links].sort(), ['.claude/rules', '.claude/skills/bar']);
  } finally {
    await repo.cleanup();
  }
});

test('gitSnapshot answers its accessors from the worktree and the runner', async () => {
  const repo = await snapshotRepo();
  try {
    const { run, calls } = fakeGit(gitOutputs());
    const snap = gitSnapshot(repo.dir, run);
    assert.equal(snap.root, resolve(repo.dir));
    assert.equal(snap.platform, process.platform);
    assert.equal(snap.read('AGENTS.md'), 'one\ntwo\n');
    assert.equal(snap.read('binary.bin'), '\uFFFD\uFFFDA');
    assert.equal(snap.read('.claude/skills/bar'), null);
    assert.equal(snap.read('missing.md'), null);
    assert.equal(snap.size('latin.txt'), 3);
    assert.equal(snap.size('AGENTS.md'), 10);
    assert.equal(snap.size('.claude/skills/bar'), null);
    assert.equal(snap.readlink('.claude/rules'), '../.agents/rules');
    assert.equal(snap.readlink('AGENTS.md'), null);
    assert.equal(snap.blob(SHA_BAR), '../../.agents/skills/bar');
    assert.deepEqual(calls[2], ['cat-file', '-p', SHA_BAR]);
    assert.equal(snap.lexists('AGENTS.md'), true);
    assert.equal(snap.lexists('.claude/skills/bar'), false);
    assert.equal(snap.lexists('missing.md'), false);
    assert.equal(snap.isDir('docs'), true);
    assert.equal(snap.isDir('AGENTS.md'), false);
    assert.equal(snap.isDir('.claude/rules'), false);
    assert.equal(gitSnapshot(repo.dir, run, 'win32').platform, 'win32');
  } finally {
    await repo.cleanup();
  }
});

test('GitError is an error that keeps its message', () => {
  const error = new GitError('git status failed in /repo: boom');
  assert.ok(error instanceof Error);
  assert.equal(error.message, 'git status failed in /repo: boom');
});
