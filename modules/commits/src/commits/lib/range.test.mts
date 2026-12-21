// The --range walk (design D2, spec "Output and exit codes") over a fake runner: the prefix and the
// findings share one parse, so a CRLF stored message leaves no carriage return before the colon.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Io, Runner } from '../cli.types.mts';
import { lintRange } from './range.mts';
import { defaultSettings } from './settings.mts';

const SHA = 'abcdef1234567890';

/** A runner that lists SHA and answers `git log` with message, recording each argv it saw. */
function rangeRun(message: string): { code: number; stderr: string[]; calls: string[][] } {
  const stderr: string[] = [];
  const calls: string[][] = [];
  const run: Runner = (_cmd, args) => {
    calls.push(args);
    return { status: 0, stdout: args[0] === 'rev-list' ? `${SHA}\n` : message };
  };
  const io: Io = { out: (s) => s, err: (s) => stderr.push(s), run };
  return { code: lintRange('/repo', 'a..b', defaultSettings(), io), stderr, calls };
}

test('a CRLF stored message prefixes the header without its carriage return', () => {
  const { code, stderr } = rangeRun('update stuff\r\n\r\nbody\r\n');
  assert.equal(code, 1);
  const written = stderr.join('');
  const lines = written.split('\n').filter((line) => line !== '');
  assert.ok(lines.length > 0, written);
  for (const line of lines) assert.ok(line.startsWith('abcdef1 update stuff: '), line);
  assert.ok(!written.includes('\r'), written);
});

test('lintRange asks for the range and then each commit message in the repo', () => {
  const { code, calls } = rangeRun('feat: x\n');
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    ['rev-list', '--reverse', '--no-merges', '--end-of-options', 'a..b'],
    ['log', '-1', '--format=%B', SHA],
  ]);
});
