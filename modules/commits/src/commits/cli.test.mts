// The commits CLI: the argument grammar and its usage exits, then install, update and check on a
// temp repo. A fake runner stands in for git, and a temp folder with an empty `.git` is a work tree
// to the file-system lookup the unit preload installs, so no git runs here.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { fakeRepo, tempDir } from '../../../../tests/support/temp.mts';
import type { Runner } from './cli.types.mts';
import { main, parseArgs } from './cli.mts';
import { printFindings } from './lib/output.mts';

const USAGE = 'usage: node cli.mjs install|update|check|lint [--repo DIR]';
const LINT_USAGE = 'usage: node cli.mjs lint (--file PATH | --title TEXT | --range A..B) [--repo DIR]';
const TOOL = 'commits';

/** A runner that runs nothing: neither the argument grammar nor install reaches git. */
const noRun: Runner = () => ({ status: 0, stdout: '' });

/** A runner that records its calls and succeeds, as `git config --get` does for an unset key. */
function recordingRun(): { calls: { cmd: string; args: string[]; cwd: string }[]; runner: Runner } {
  const calls: { cmd: string; args: string[]; cwd: string }[] = [];
  const runner: Runner = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    return { status: 0, stdout: '' };
  };
  return { calls, runner };
}

type Captured = { code: number; stdout: string; stderr: string };

/** Runs main with captured streams; each line is written on its own, so a line match is exact. */
async function run(argv: string[], runner: Runner = noRun): Promise<Captured> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), run: runner });
  return { code, stdout: out.join(''), stderr: err.join('') };
}

const hasLine = (text: string, line: string): boolean => text.split('\n').includes(line);

// Design D4's invalid-header message with the default types, as today's check-msg prints it.
const invalidHeader = (header: string): string =>
  `invalid commit header: '${header}'\n` +
  "expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'\n" +
  'types: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert\n';

// Step 0: how lint prints its findings (spec "Output and exit codes").
test('printFindings prints an error text and exits 1', () => {
  const written: string[] = [];
  const code = printFindings([{ severity: 'error', text: 'bad' }], (s) => written.push(s));
  assert.equal(code, 1);
  assert.deepEqual(written, ['bad\n']);
});

test('printFindings prints a warning with its label and exits 0', () => {
  const written: string[] = [];
  const code = printFindings([{ severity: 'warning', text: 'heads up' }], (s) => written.push(s));
  assert.equal(code, 0);
  assert.deepEqual(written, ['warning: heads up\n']);
});

test('printFindings writes one call per finding, each ending in a newline', () => {
  const written: string[] = [];
  const code = printFindings(
    [
      { severity: 'error', text: 'first' },
      { severity: 'warning', text: 'second' },
    ],
    (s) => written.push(s),
  );
  assert.equal(code, 1);
  assert.deepEqual(written, ['first\n', 'warning: second\n']);
});

test('printFindings prefixes every line of a multi-line error', () => {
  const written: string[] = [];
  const code = printFindings([{ severity: 'error', text: 'first\nsecond' }], (s) => written.push(s), 'abc1234 h: ');
  assert.equal(code, 1);
  assert.deepEqual(written, ['abc1234 h: first\nabc1234 h: second\n']);
});

test('printFindings prints a warning after the prefix', () => {
  const written: string[] = [];
  const code = printFindings([{ severity: 'warning', text: 'w' }], (s) => written.push(s), 'abc1234 h: ');
  assert.equal(code, 0);
  assert.deepEqual(written, ['abc1234 h: warning: w\n']);
});

test('printFindings labels a multi-line warning once and prefixes every line', () => {
  const written: string[] = [];
  const code = printFindings([{ severity: 'warning', text: 'a\nb' }], (s) => written.push(s), 'p: ');
  assert.equal(code, 0);
  assert.deepEqual(written, ['p: warning: a\np: b\n']);
});

test('printFindings prints nothing and exits 0 without findings', () => {
  const written: string[] = [];
  assert.equal(
    printFindings([], (s) => written.push(s)),
    0,
  );
  assert.deepEqual(written, []);
});

test('parseArgs checks a title that starts with a dash as data', () => {
  assert.deepEqual(parseArgs(['lint', '--title', '--help']), {
    command: 'lint',
    input: { kind: 'title', value: '--help' },
  });
});

test('parseArgs takes a repo before the range', () => {
  assert.deepEqual(parseArgs(['lint', '--repo', '/r', '--range', 'a..b']), {
    command: 'lint',
    input: { kind: 'range', value: 'a..b' },
    repo: '/r',
  });
});

test('parseArgs refuses two lint inputs', () => {
  assert.deepEqual(parseArgs(['lint', '--file', 'a', '--title', 'b']), {
    usage: LINT_USAGE,
    error: 'at most one of --file, --title and --range',
  });
});

test('parseArgs refuses lint without an input', () => {
  assert.deepEqual(parseArgs(['lint']), {
    usage: LINT_USAGE,
    error: 'one of --file, --title or --range is required',
  });
});

test('parseArgs names a value-less lint flag', () => {
  assert.deepEqual(parseArgs(['lint', '--title']), { usage: LINT_USAGE, error: 'unknown argument --title' });
});

test('parseArgs names an unknown lint argument', () => {
  assert.deepEqual(parseArgs(['lint', '--bogus', 'x']), { usage: LINT_USAGE, error: 'unknown argument --bogus' });
});

test('parseArgs names a bad install argument and a value-less repo', () => {
  assert.deepEqual(parseArgs(['check', '--bogus']), { usage: USAGE, error: 'unknown argument --bogus' });
  assert.deepEqual(parseArgs(['check', '--repo']), { usage: USAGE, error: 'unknown argument --repo' });
});

test('main names the bad argument before the usage line and exits 2', async () => {
  const result = await run(['check', '--bogus']);
  assert.equal(result.code, 2);
  assert.deepEqual(result.stderr, `unknown argument --bogus\n${USAGE}\n`);
});

test('an unknown command exits 2 with the usage line', async () => {
  const result = await run(['frob']);
  assert.equal(result.code, 2);
  assert.ok(hasLine(result.stderr, USAGE));
});

test('lint --range walks the range in the repo and checks each commit', async () => {
  const repo = await fakeRepo();
  const calls: { cmd: string; args: string[]; cwd: string }[] = [];
  const runner: Runner = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    if (args[0] === 'rev-list') return { status: 0, stdout: '1111111\n' };
    return { status: 0, stdout: 'feat: x\n\nbody\n' };
  };
  const result = await run(['lint', '--range', 'a..b', '--repo', repo.dir], runner);
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
  assert.deepEqual(calls, [
    { cmd: 'git', args: ['rev-list', '--reverse', '--no-merges', '--end-of-options', 'a..b'], cwd: repo.dir },
    { cmd: 'git', args: ['log', '-1', '--format=%B', '1111111'], cwd: repo.dir },
  ]);
  await repo.cleanup();
});

test('lint --range names a failing git command with its first stderr line and exits 1', async () => {
  const repo = await fakeRepo();
  const runner: Runner = (_cmd, args) => {
    if (args[0] === 'rev-list') return { status: 128, stdout: '', stderr: "fatal: bad revision 'a..b'\nmore\n" };
    return { status: 0, stdout: '' };
  };
  const result = await run(['lint', '--range', 'a..b', '--repo', repo.dir], runner);
  assert.equal(result.code, 1);
  assert.equal(
    result.stderr,
    "error: git rev-list --reverse --no-merges --end-of-options a..b: fatal: bad revision 'a..b'\n",
  );
  await repo.cleanup();
});

test('lint --title passes a conventional title without output or git', async () => {
  const repo = await fakeRepo();
  const { calls, runner } = recordingRun();
  const result = await run(['lint', '--title', 'feat: x', '--repo', repo.dir], runner);
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
  assert.deepEqual(calls, []);
  await repo.cleanup();
});

test('lint --title prints the invalid-header message and exits 1', async () => {
  const repo = await fakeRepo();
  const result = await run(['lint', '--title', 'Added sandbox checks', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, invalidHeader('Added sandbox checks'));
  await repo.cleanup();
});

test('lint --title takes a dash-leading title as data', async () => {
  const repo = await fakeRepo();
  const result = await run(['lint', '--title', '--help', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, invalidHeader('--help'));
  await repo.cleanup();
});

test('lint --title rejects an empty title', async () => {
  const repo = await fakeRepo();
  const result = await run(['lint', '--title', '', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, invalidHeader(''));
  await repo.cleanup();
});

test('lint --title checks the first line and passes the body', async () => {
  const repo = await fakeRepo();
  const result = await run(['lint', '--title', 'feat: x\n\nbody', '--repo', repo.dir]);
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
  await repo.cleanup();
});

test('lint --file reads the file, then looks up the comment character', async () => {
  const repo = await fakeRepo({ files: { 'msg.txt': 'feat: x\n' } });
  const { calls, runner } = recordingRun();
  const result = await run(['lint', '--file', join(repo.dir, 'msg.txt'), '--repo', repo.dir], runner);
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
  assert.deepEqual(calls, [{ cmd: 'git', args: ['config', '--get', 'core.commentString'], cwd: process.cwd() }]);
  await repo.cleanup();
});

test('lint --file reports an unreadable file and runs no git', async () => {
  const repo = await fakeRepo();
  const { calls, runner } = recordingRun();
  const path = join(repo.dir, 'missing.txt');
  const result = await run(['lint', '--file', path, '--repo', repo.dir], runner);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith(`error: cannot read ${path}: `), result.stderr);
  assert.deepEqual(calls, []);
  await repo.cleanup();
});

test('lint --file reports invalid UTF-8 as unreadable and runs no git', async () => {
  const repo = await fakeRepo();
  const { calls, runner } = recordingRun();
  const path = join(repo.dir, 'binary.txt');
  writeFileSync(path, Buffer.from([0x66, 0x65, 0x61, 0x74, 0x3a, 0x20, 0xff]));
  const result = await run(['lint', '--file', path, '--repo', repo.dir], runner);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith(`error: cannot read ${path}: `), result.stderr);
  assert.deepEqual(calls, []);
  await repo.cleanup();
});

test('lint --file reports a read error before a settings error', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [] } }) } });
  const { calls, runner } = recordingRun();
  const path = join(repo.dir, 'missing.txt');
  const result = await run(['lint', '--file', path, '--repo', repo.dir], runner);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith(`error: cannot read ${path}: `), result.stderr);
  assert.ok(!result.stderr.includes('.agents/harness.json'), result.stderr);
  assert.deepEqual(calls, []);
  await repo.cleanup();
});

test('lint --title prints one settings error line and checks nothing', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [] } }) } });
  const result = await run(['lint', '--title', 'Added sandbox checks', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, 'error: .agents/harness.json: commits.typs: unknown key "typs"\n');
  await repo.cleanup();
});

test('lint prints one error line per settings problem', async () => {
  const repo = await fakeRepo({
    files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [], headerMax: 0 } }) },
  });
  const result = await run(['lint', '--title', 'Added sandbox checks', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.equal(
    result.stderr,
    'error: .agents/harness.json: commits.typs: unknown key "typs"\n' +
      'error: .agents/harness.json: commits.headerMax: must be a positive integer, not 0\n',
  );
  await repo.cleanup();
});

test('lint --file reports a settings error without the comment-character lookup', async () => {
  const repo = await fakeRepo({
    files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [] } }), 'msg.txt': 'feat: x\n' },
  });
  const { calls, runner } = recordingRun();
  const result = await run(['lint', '--file', join(repo.dir, 'msg.txt'), '--repo', repo.dir], runner);
  assert.equal(result.code, 1);
  assert.equal(result.stderr, 'error: .agents/harness.json: commits.typs: unknown key "typs"\n');
  assert.deepEqual(calls, []);
  await repo.cleanup();
});

test('lint reports a config that is not valid JSON in one error line, without the absolute path', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': '{"commits":' } });
  const result = await run(['lint', '--title', 'feat: x', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  const lines = result.stderr.split('\n').filter((line) => line !== '');
  assert.equal(lines.length, 1);
  assert.ok(lines[0]?.startsWith('error: .agents/harness.json: is not valid JSON: '), result.stderr);
  assert.ok(!lines[0]?.includes(repo.dir), result.stderr);
  await repo.cleanup();
});

test('check on a repo without the section names the install command', async () => {
  const repo = await fakeRepo();
  const result = await run(['check', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(hasLine(result.stderr, `${TOOL}: no "commits" section; run install`));
  await repo.cleanup();
});

test('check reports an unknown section key by its exact message', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [] } }) } });
  const result = await run(['check', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(hasLine(result.stderr, `${TOOL}: .agents/harness.json: commits.typs: unknown key "typs"`));
  await repo.cleanup();
});

test('install copies the tool, adds the section and makes check pass', async () => {
  const repo = await fakeRepo();
  const installed = await run(['install', '--repo', repo.dir]);
  assert.equal(installed.code, 0);
  assert.ok(hasLine(installed.stdout, `${TOOL} 0.2.0 installed.`));
  assert.ok(hasLine(installed.stdout, `added "${TOOL}": {} to .agents/harness.json`));
  // Installing from src/ copies the .mts sources themselves; the built assets ship the .mjs files.
  assert.ok(existsSync(join(repo.dir, '.agents', 'harness', TOOL, 'tool.json')));
  const lock = JSON.parse(readFileSync(join(repo.dir, '.agents', 'harness', 'lock.json'), 'utf8'));
  assert.equal(lock.tools[TOOL].version, '0.2.0');
  const section: unknown = JSON.parse(readFileSync(join(repo.dir, '.agents', 'harness.json'), 'utf8'));
  assert.deepEqual(section, { [TOOL]: {} });
  const checked = await run(['check', '--repo', repo.dir]);
  assert.equal(checked.code, 0);
  assert.equal(checked.stderr, '');
  assert.ok(hasLine(checked.stdout, `${TOOL}: ok`));
  await repo.cleanup();
});

test('update on a fresh install reports the copy up to date', async () => {
  const repo = await fakeRepo();
  assert.equal((await run(['install', '--repo', repo.dir])).code, 0);
  const updated = await run(['update', '--repo', repo.dir]);
  assert.equal(updated.code, 0);
  assert.ok(hasLine(updated.stdout, `${TOOL} 0.2.0 is up to date.`));
  await repo.cleanup();
});

test('install refuses an invalid section before writing anything', async () => {
  const repo = await fakeRepo({ files: { '.agents/harness.json': JSON.stringify({ [TOOL]: { typs: [] } }) } });
  const result = await run(['install', '--repo', repo.dir]);
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith('.agents/harness.json: commits.typs: '));
  assert.equal(existsSync(join(repo.dir, '.agents', 'harness', TOOL)), false);
  await repo.cleanup();
});

test('install refuses a folder that is not a git work tree and writes nothing', async () => {
  const dir = await tempDir();
  const result = await run(['install', '--repo', dir.dir]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.stderr, `${dir.dir} is not a git work tree\n`);
  assert.equal(existsSync(join(dir.dir, '.agents')), false);
  await dir.cleanup();
});
