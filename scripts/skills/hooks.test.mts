// Unit tests for install-hooks, ported from Python's InstallHooksTests. git is a fake Run that
// records (cmd, args, cwd) and replays canned results; nothing here starts another program.
// capture() replaces console.log and console.error for the duration of a call.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Run } from './git.types.mts';
import { gitToplevel, installHooks, installHooksCli, NOT_A_CHECKOUT } from './hooks.mts';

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

// -- gitToplevel --------------------------------------------------------

test('gitToplevel returns the trimmed root', () => {
  const fake = scriptedRun([{ status: 0, stdout: '/repo\n' }]);
  assert.equal(gitToplevel('/repo/sub', fake.run), '/repo');
  assert.deepEqual(fake.calls, [{ cmd: 'git', args: ['rev-parse', '--show-toplevel'], cwd: '/repo/sub' }]);
});

test('gitToplevel returns null on a non-zero status', () => {
  const fake = scriptedRun([{ status: 128, stdout: '' }]);
  assert.equal(gitToplevel('/tmp', fake.run), null);
});

test('gitToplevel returns null on a spawn error', () => {
  const fake = scriptedRun([{ status: null, stdout: '', error: new Error('spawn git ENOENT') }]);
  assert.equal(gitToplevel('/tmp', fake.run), null);
});

test('gitToplevel returns null for an empty root', () => {
  const fake = scriptedRun([{ status: 0, stdout: '\n' }]);
  assert.equal(gitToplevel('/tmp', fake.run), null);
});

// -- installHooks -------------------------------------------------------

test('installHooks accepts an already installed hooks path without a write', () => {
  const fake = scriptedRun([{ status: 0, stdout: '.githooks\n' }]);
  const result = capture(() => installHooks('/repo', false, fake.run));
  assert.deepEqual(result, { code: 0, stdout: 'core.hooksPath already .githooks\n', stderr: '' });
  assert.equal(fake.calls.length, 1);
});

test('installHooks refuses to replace another value without force', () => {
  const fake = scriptedRun([{ status: 0, stdout: '/somewhere/else\n' }]);
  const result = capture(() => installHooks('/repo', false, fake.run));
  assert.deepEqual(result, {
    code: 1,
    stdout: '',
    stderr: "core.hooksPath is '/somewhere/else'; refusing to replace it (use --force)\n",
  });
  assert.equal(fake.calls.length, 1);
});

test('installHooks replaces another value with force', () => {
  const fake = scriptedRun([
    { status: 0, stdout: '/somewhere/else\n' },
    { status: 0, stdout: '' },
  ]);
  const result = capture(() => installHooks('/repo', true, fake.run));
  assert.deepEqual(result, { code: 0, stdout: 'core.hooksPath set to .githooks\n', stderr: '' });
  assert.deepEqual(fake.calls[1], { cmd: 'git', args: ['config', 'core.hooksPath', '.githooks'], cwd: '/repo' });
});

test('installHooks sets an absent hooks path', () => {
  const fake = scriptedRun([
    { status: 1, stdout: '' },
    { status: 0, stdout: '' },
  ]);
  const result = capture(() => installHooks('/repo', false, fake.run));
  assert.deepEqual(result, { code: 0, stdout: 'core.hooksPath set to .githooks\n', stderr: '' });
  assert.deepEqual(fake.calls[1], { cmd: 'git', args: ['config', 'core.hooksPath', '.githooks'], cwd: '/repo' });
});

test('installHooks reports a git error without a write', () => {
  const fake = scriptedRun([{ status: null, stdout: '', error: new Error('spawn git ENOENT') }]);
  const result = capture(() => installHooks('/tmp', false, fake.run));
  assert.deepEqual(result, { code: 1, stdout: '', stderr: `${NOT_A_CHECKOUT}\n` });
  assert.equal(fake.calls.length, 1);
});

test('installHooks reports an unexpected status without a write', () => {
  const fake = scriptedRun([{ status: 128, stdout: '' }]);
  const result = capture(() => installHooks('/tmp', false, fake.run));
  assert.deepEqual(result, { code: 1, stdout: '', stderr: `${NOT_A_CHECKOUT}\n` });
  assert.equal(fake.calls.length, 1);
});

test('installHooks reports a failed write as not a checkout', () => {
  const fake = scriptedRun([
    { status: 1, stdout: '' },
    { status: 2, stdout: '' },
  ]);
  const result = capture(() => installHooks('/tmp', false, fake.run));
  assert.deepEqual(result, { code: 1, stdout: '', stderr: `${NOT_A_CHECKOUT}\n` });
});

// -- installHooksCli ----------------------------------------------------

test('installHooksCli reports a missing checkout', () => {
  const fake = scriptedRun([{ status: 128, stdout: '' }]);
  const result = capture(() => installHooksCli(false, fake.run));
  assert.deepEqual(result, { code: 1, stdout: '', stderr: `${NOT_A_CHECKOUT}\n` });
});

test('installHooksCli installs in the toplevel of the current directory', () => {
  const fake = scriptedRun([
    { status: 0, stdout: '/repo\n' },
    { status: 1, stdout: '' },
    { status: 0, stdout: '' },
  ]);
  const result = capture(() => installHooksCli(false, fake.run));
  assert.deepEqual(result, { code: 0, stdout: 'core.hooksPath set to .githooks\n', stderr: '' });
  assert.equal(fake.calls[0]?.cwd, process.cwd());
  assert.equal(fake.calls[1]?.cwd, '/repo');
  assert.equal(fake.calls[2]?.cwd, '/repo');
});
