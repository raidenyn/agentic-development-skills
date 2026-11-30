// Unit tests for the commit-message checker, ported from Python's CommitMsgTests. The git cases
// use a fake Run that records (cmd, args, cwd); nothing here starts another program. capture()
// replaces console.log and console.error so each CLI line is asserted, then restores them.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { checkCommitMsg, checkCommitMsgCli, gitCommentChar, readCommitFile, SCISSORS_TAIL } from './commit-msg.mts';
import type { Run } from './git.types.mts';

const root = mkdtempSync(join(tmpdir(), 'commit-msg-'));
mkdirSync(join(root, 'repo'));

after(() => {
  rmSync(root, { recursive: true, force: true });
});

type Result = { status: number | null; stdout: string; error?: Error };
type Call = { cmd: string; args: string[]; cwd: string };
type Captured = { code: number; stdout: string; stderr: string };

/** Replaces both console streams for the duration of fn, then restores them in finally. */
function capture(fn: () => number): Captured {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => stdout.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => stderr.push(args.map(String).join(' '));
  try {
    const code = fn();
    return {
      code,
      stdout: stdout.length > 0 ? `${stdout.join('\n')}\n` : '',
      stderr: stderr.length > 0 ? `${stderr.join('\n')}\n` : '',
    };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

/** A fake Run that replays results in order and records every call. */
function scriptedRun(results: Result[]): { run: Run; calls: Call[] } {
  const calls: Call[] = [];
  const run: Run = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    const result = results[calls.length - 1];
    if (result === undefined) throw new Error(`unexpected run: ${cmd} ${args.join(' ')}`);
    return result;
  };
  return { run, calls };
}

/** A path under the shared temp root. */
function tempPath(name: string): string {
  return join(root, name);
}

// -- title mode ---------------------------------------------------------

test('title mode accepts a conventional header', () => {
  assert.equal(checkCommitMsg('feat(harness-audit): add sandbox checks', 'title'), null);
});

test('title mode rejects a plain sentence', () => {
  const error = checkCommitMsg('Added sandbox checks', 'title');
  assert.ok(error !== null);
  assert.ok(error.includes("invalid commit header: 'Added sandbox checks'"));
  assert.ok(error.includes('feat: add sandbox checks'));
});

test('title mode rejects git headers', () => {
  for (const title of ["Merge branch 'feature'", 'fixup! feat: x', 'Revert "feat: x"']) {
    assert.notEqual(checkCommitMsg(title, 'title'), null, title);
  }
});

test('title mode limits', () => {
  const atLimit = `feat: ${'a'.repeat(86)}`;
  const overLimit = `feat: ${'a'.repeat(87)}`;
  assert.equal([...atLimit].length, 92);
  assert.equal([...overLimit].length, 93);
  assert.equal(checkCommitMsg(atLimit, 'title'), null);
  assert.equal(checkCommitMsg(overLimit, 'title'), 'header is 93 characters (max 92)');
});

test('92 code points with emoji are accepted', () => {
  const title = `feat: ${'😀'.repeat(86)}`;
  assert.equal([...title].length, 92);
  assert.equal(checkCommitMsg(title, 'title'), null);
});

test('93 code points with emoji are rejected', () => {
  const title = `feat: ${'😀'.repeat(87)}`;
  assert.equal([...title].length, 93);
  assert.equal(checkCommitMsg(title, 'title'), 'header is 93 characters (max 92)');
});

// -- file mode ----------------------------------------------------------

test('file mode accepts a valid message', () => {
  assert.equal(checkCommitMsg('feat: x\n\n# comment\n', 'file'), null);
});

test('file mode accepts git and autosquash headers', () => {
  const messages = [
    "Merge branch 'b2'\n",
    'Revert "feat: x"\n\nThis reverts commit abc.\n',
    'Reapply "feat: x"\n\nThis reverts commit def.\n',
    'fixup! feat: x\n',
    'squash! feat: x\n',
    'amend! feat: x\n',
  ];
  for (const message of messages) assert.equal(checkCommitMsg(message, 'file'), null, message);
});

test('file mode accepts an empty message', () => {
  for (const message of ['', '\n\n', '# only comments\n']) {
    assert.equal(checkCommitMsg(message, 'file'), null, message);
  }
});

test('file mode accepts CRLF and leading blank lines', () => {
  assert.equal(checkCommitMsg('\r\n\r\nfeat: x\r\n', 'file'), null);
});

test('file mode rejects an invalid header', () => {
  assert.equal(
    checkCommitMsg('update stuff\n', 'file'),
    "invalid commit header: 'update stuff'\n" +
      "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
      'types: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert',
  );
});

test('unknown mode is rejected', () => {
  assert.throws(() => checkCommitMsg('feat: x', 'body' as unknown as 'file'), /unknown mode: 'body'/);
});

test('file mode limits', () => {
  const header = `feat: ${'a'.repeat(95)}`;
  assert.equal(header.length, 101);
  assert.equal(checkCommitMsg(`${header}\n`, 'file'), 'header is 101 characters (max 100)');
});

test('file mode ignores comments with a custom char', () => {
  assert.equal(checkCommitMsg('feat: x\n\n; comment\n', 'file', ';'), null);
});

test('file mode checks the first non-blank, non-comment line', () => {
  assert.equal(checkCommitMsg('# a comment\nfeat: x\n\nbody\n', 'file'), null);
  assert.match(checkCommitMsg('\n\nupdate stuff\nfeat: x\n', 'file') ?? '', /invalid commit header: 'update stuff'/);
});

test('scissors truncates', () => {
  const scissors = '# ------------------------ >8 ------------------------';
  assert.equal(scissors, `#${SCISSORS_TAIL}`);
  // Below the scissors line, a diff can contain lines that are not headers.
  assert.equal(checkCommitMsg(`feat: x\n\n${scissors}\nnot a header\n`, 'file'), null);
  // Above the header, the same text is the header and fails.
  assert.notEqual(checkCommitMsg('not a header\nfeat: x\n', 'file'), null);
  // With the scissors line first, only the cut keeps `not a header` out.
  assert.equal(checkCommitMsg(`${scissors}\nnot a header\n`, 'file'), null);
});

// -- git config ---------------------------------------------------------

test('gitCommentChar prefers core.commentString', () => {
  const fake = scriptedRun([{ status: 0, stdout: '%\n' }]);
  assert.equal(gitCommentChar('/repo', fake.run), '%');
  assert.deepEqual(fake.calls, [{ cmd: 'git', args: ['config', '--get', 'core.commentString'], cwd: '/repo' }]);
});

test('gitCommentChar returns # for auto without falling through', () => {
  const fake = scriptedRun([{ status: 0, stdout: 'auto\n' }]);
  assert.equal(gitCommentChar('/repo', fake.run), '#');
  assert.equal(fake.calls.length, 1);
});

test('gitCommentChar falls through to core.commentChar when the key is missing', () => {
  const fake = scriptedRun([
    { status: 1, stdout: '' },
    { status: 0, stdout: ';\n' },
  ]);
  assert.equal(gitCommentChar('/repo', fake.run), ';');
  assert.deepEqual(
    fake.calls.map((call) => call.args.at(-1)),
    ['core.commentString', 'core.commentChar'],
  );
});

test('gitCommentChar returns # on a spawn error without a second run', () => {
  const fake = scriptedRun([{ status: null, stdout: '', error: new Error('spawn git ENOENT') }]);
  assert.equal(gitCommentChar('/repo', fake.run), '#');
  assert.equal(fake.calls.length, 1);
});

// -- CLI ----------------------------------------------------------------

test('checkCommitMsgCli needs exactly one of path and text', () => {
  const neither = capture(() => checkCommitMsgCli(undefined, undefined));
  assert.deepEqual(neither, { code: 1, stdout: '', stderr: 'error: pass exactly one of PATH or --text\n' });
  const both = capture(() => checkCommitMsgCli(tempPath('unused.txt'), 'feat: x'));
  assert.deepEqual(both, { code: 1, stdout: '', stderr: 'error: pass exactly one of PATH or --text\n' });
});

test('checkCommitMsgCli checks a title', () => {
  const ok = capture(() => checkCommitMsgCli(undefined, 'feat: x'));
  assert.deepEqual(ok, { code: 0, stdout: '', stderr: '' });
  const bad = capture(() => checkCommitMsgCli(undefined, 'Added sandbox checks'));
  assert.equal(bad.code, 1);
  assert.equal(bad.stdout, '');
  assert.ok(bad.stderr.includes("invalid commit header: 'Added sandbox checks'"));
});

test('checkCommitMsgCli checks a file with its comment char', () => {
  const path = tempPath('COMMIT_EDITMSG');
  writeFileSync(path, 'feat: x\n\n; comment\n');
  const ok = capture(() => checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: ';\n' }]).run));
  assert.deepEqual(ok, { code: 0, stdout: '', stderr: '' });

  writeFileSync(path, 'update stuff\n');
  const bad = capture(() => checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: '#\n' }]).run));
  assert.equal(bad.code, 1);
  assert.ok(bad.stderr.includes("invalid commit header: 'update stuff'"));
});

test('checkCommitMsgCli reports an unreadable file', () => {
  const missing = tempPath('missing.txt');
  const result = capture(() => checkCommitMsgCli(missing, undefined, scriptedRun([]).run));
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith(`error: cannot read ${missing}:`));
});

test('invalid UTF-8 is unreadable', () => {
  const path = tempPath('invalid.txt');
  writeFileSync(path, Buffer.from([0x66, 0x65, 0xff, 0x0a]));
  const result = capture(() => checkCommitMsgCli(path, undefined, scriptedRun([]).run));
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith(`error: cannot read ${path}:`));
});

test('a BOM before the header fails the check', () => {
  const path = tempPath('bom.txt');
  writeFileSync(path, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('feat: x\n')]));
  const result = capture(() => checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: '#\n' }]).run));
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes("invalid commit header: '\ufefffeat: x'"));
});

test('a CRLF file passes', () => {
  const path = tempPath('crlf.txt');
  writeFileSync(path, 'feat: x\r\n\r\n# comment\r\n');
  const result = capture(() => checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: '#\n' }]).run));
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
});

test('readCommitFile normalizes CRLF and lone CR', () => {
  const path = tempPath('endings.txt');
  writeFileSync(path, 'feat: x\r\n\r\nbody\rmore\r\n');
  assert.equal(readCommitFile(path), 'feat: x\n\nbody\nmore\n');
});
