// Unit tests for the commits tool's compatibility layer, moved from
// scripts/skills/commit-msg.test.mts (Task 2.2): the rule cases, the git config lookup and the file
// reader. The git cases use a fake Runner that records (cmd, args, cwd); nothing here starts another
// program.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import type { Runner } from '../cli.types.mts';
import { checkCommitMsg, gitCommentChar, readCommitFile, SCISSORS_TAIL } from './message.mts';

const root = mkdtempSync(join(tmpdir(), 'commit-msg-'));

after(() => {
  rmSync(root, { recursive: true, force: true });
});

type Result = { status: number | null; stdout: string; error?: Error };
type Call = { cmd: string; args: string[]; cwd: string };

/** A fake Runner that replays results in order and records every call. */
function scriptedRun(results: Result[]): { run: Runner; calls: Call[] } {
  const calls: Call[] = [];
  const run: Runner = (cmd, args, opts) => {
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

// D2 makes the first line the title's header, with only the trailing newlines removed, so unlike the
// old module, which checked the whole argument, a body after the first line neither counts nor is quoted.
test('title mode takes only the first line as the header, as D2 decides', () => {
  const title = `feat: x\n${'a'.repeat(120)}`;
  assert.equal([...title].length, 128);
  assert.equal(checkCommitMsg(title, 'title'), null);
  const bad = checkCommitMsg('bad\nfeat: x', 'title');
  assert.ok(bad !== null);
  assert.ok(bad.startsWith("invalid commit header: 'bad'\n"));
  assert.ok(!bad.includes('bad\nfeat: x'));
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

// D2 reads file text with CRLF and lone CR turned into LF (readCommitFile in the CLI path), so the text
// after a lone CR is another line; the old module counted it inside the header.
test('file mode treats a lone CR as a line break, as D2 decides', () => {
  const message = `feat: x\r${'a'.repeat(120)}\n`;
  assert.equal(checkCommitMsg(message, 'file'), null);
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

// -- files --------------------------------------------------------------

test('readCommitFile normalizes CRLF and lone CR', () => {
  const path = tempPath('endings.txt');
  writeFileSync(path, 'feat: x\r\n\r\nbody\rmore\r\n');
  assert.equal(readCommitFile(path), 'feat: x\n\nbody\nmore\n');
});
