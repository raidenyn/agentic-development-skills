// Unit tests for the commit-message checker, ported from Python's CommitMsgTests. The git cases
// use a fake Run that records (cmd, args, cwd); nothing here starts another program. capture()
// replaces console.log and console.error so each CLI line is asserted, then restores them. The
// checker delegates to the copied commits CLI, so every case awaits it; the copy is the installed
// release in .agents/harness/commits/.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { checkCommitMsgCli } from './commit-msg.mts';
import type { Run } from './git.types.mts';

const root = mkdtempSync(join(tmpdir(), 'commit-msg-'));
mkdirSync(join(root, 'repo'));

after(() => {
  rmSync(root, { recursive: true, force: true });
});

type Result = { status: number | null; stdout: string; error?: Error };
type Call = { cmd: string; args: string[]; cwd: string };
type Captured = { code: number; stdout: string; stderr: string };

/** Replaces both console streams while fn runs, then restores them in finally. */
async function capture(fn: () => number | Promise<number>): Promise<Captured> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => stdout.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => stderr.push(args.map(String).join(' '));
  try {
    const code = await fn();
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

// -- CLI ----------------------------------------------------------------

test('checkCommitMsgCli needs exactly one of path and text', async () => {
  const neither = await capture(() => checkCommitMsgCli(undefined, undefined));
  assert.deepEqual(neither, { code: 1, stdout: '', stderr: 'error: pass exactly one of PATH or --text\n' });
  const both = await capture(() => checkCommitMsgCli(tempPath('unused.txt'), 'feat: x'));
  assert.deepEqual(both, { code: 1, stdout: '', stderr: 'error: pass exactly one of PATH or --text\n' });
});

test('checkCommitMsgCli checks a title', async () => {
  const ok = await capture(() => checkCommitMsgCli(undefined, 'feat: x'));
  assert.deepEqual(ok, { code: 0, stdout: '', stderr: '' });
  const bad = await capture(() => checkCommitMsgCli(undefined, 'Added sandbox checks'));
  assert.equal(bad.code, 1);
  assert.equal(bad.stdout, '');
  assert.ok(bad.stderr.includes("invalid commit header: 'Added sandbox checks'"));
});

test('checkCommitMsgCli checks a file with its comment char', async () => {
  const path = tempPath('COMMIT_EDITMSG');
  writeFileSync(path, 'feat: x\n\n; comment\n');
  const ok = await capture(() => checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: ';\n' }]).run));
  assert.deepEqual(ok, { code: 0, stdout: '', stderr: '' });

  writeFileSync(path, 'update stuff\n');
  const bad = await capture(() => checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: '#\n' }]).run));
  assert.equal(bad.code, 1);
  assert.ok(bad.stderr.includes("invalid commit header: 'update stuff'"));
});

test('checkCommitMsgCli reports an unreadable file', async () => {
  const missing = tempPath('missing.txt');
  const result = await capture(() => checkCommitMsgCli(missing, undefined, scriptedRun([]).run));
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith(`error: cannot read ${missing}:`));
});

test('invalid UTF-8 is unreadable', async () => {
  const path = tempPath('invalid.txt');
  writeFileSync(path, Buffer.from([0x66, 0x65, 0xff, 0x0a]));
  const result = await capture(() => checkCommitMsgCli(path, undefined, scriptedRun([]).run));
  assert.equal(result.code, 1);
  assert.ok(result.stderr.startsWith(`error: cannot read ${path}:`));
});

test('a BOM before the header fails the check', async () => {
  const path = tempPath('bom.txt');
  writeFileSync(path, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('feat: x\n')]));
  const result = await capture(() =>
    checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: '#\n' }]).run),
  );
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes("invalid commit header: '\ufefffeat: x'"));
});

test('a CRLF file passes', async () => {
  const path = tempPath('crlf.txt');
  writeFileSync(path, 'feat: x\r\n\r\n# comment\r\n');
  const result = await capture(() =>
    checkCommitMsgCli(path, undefined, scriptedRun([{ status: 0, stdout: '#\n' }]).run),
  );
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
});

test('a missing copy names the restore step', async () => {
  const result = await capture(() =>
    checkCommitMsgCli(undefined, 'feat: x', scriptedRun([]).run, tempPath('no-copy/cli.mjs')),
  );
  assert.equal(result.code, 1);
  assert.equal(
    result.stderr,
    'error: .agents/harness/commits/cli.mjs is missing; restore .agents/harness from a commit that has it\n',
  );
});
