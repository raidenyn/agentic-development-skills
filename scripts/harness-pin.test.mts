// Unit tests for harness-pin. A fake Run answers git and records every call, so nothing here starts
// another program; the refusals tested here all happen before the pin makes a temporary folder.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { checkPin, findBuiltTool, main, newer, pin, RECORD, readRecord, releases, toolOrder } from './harness-pin.mts';
import type { Run } from './skills/git.types.mts';

const base = mkdtempSync(join(tmpdir(), 'harness-pin-test-'));
let count = 0;

after(() => {
  rmSync(base, { recursive: true, force: true });
});

type Call = { cmd: string; args: string[] };
type Result = ReturnType<Run>;
type Captured = { code: number; out: string };

const BUILT = 'b'.repeat(40);
const RELEASE = 'c'.repeat(40);

function newDir(): string {
  count += 1;
  const dir = join(base, `dir-${count}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** A Run that answers each command from answer (by its joined text) and records every call. */
function fakeRun(answer: (line: string) => Result): { run: Run; calls: Call[] } {
  const calls: Call[] = [];
  const run: Run = (cmd, args) => {
    calls.push({ cmd, args });
    return answer([cmd, ...args].join(' '));
  };
  return { run, calls };
}

/** Runs fn with both console streams captured, then restores them. */
function capture(fn: () => number): Captured {
  const lines: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    return { code: fn(), out: lines.join('\n') };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

const ok = (stdout = ''): Result => ({ status: 0, stdout });
const fail = (stderr = 'fatal'): Result => ({ status: 128, stdout: '', stderr });

test('toolOrder puts the rule engine after hook-runtime, before its plug-ins', () => {
  assert.deepEqual(toolOrder(['commits', 'hooked-rules', 'rule-engine', 'hook-runtime']), [
    'hook-runtime',
    'rule-engine',
    'commits',
    'hooked-rules',
  ]);
});

test('toolOrder puts hook-runtime first and keeps the rest as given', () => {
  assert.deepEqual(toolOrder(['commits', 'hook-runtime', 'verify-gate']), ['hook-runtime', 'commits', 'verify-gate']);
  assert.deepEqual(toolOrder(['commits', 'verify-gate']), ['commits', 'verify-gate']);
});

test('readRecord returns null for a missing record and the object for a written one', () => {
  const root = newDir();
  assert.equal(readRecord(root), null);
  mkdirSync(join(root, '.agents', 'harness'), { recursive: true });
  writeFileSync(join(root, RECORD), '{"release":"0.2.0","commit":"abc"}\n');
  assert.deepEqual(readRecord(root), { release: '0.2.0', commit: 'abc' });
});

test('findBuiltTool finds the folder whose tool.json names the tool', () => {
  const extracted = newDir();
  const folder = join(extracted, 'skills', 'agent-harness-commits', 'assets', 'commits');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'tool.json'), '{"name":"commits","version":"0.1.0"}\n');
  const other = join(extracted, 'skills', 'other', 'assets', 'verify-gate');
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, 'tool.json'), '{"name":"something-else"}\n');
  assert.equal(findBuiltTool(extracted, 'commits'), folder);
  assert.equal(findBuiltTool(extracted, 'verify-gate'), null);
  assert.equal(findBuiltTool(extracted, 'hook-runtime'), null);
});

test('a version that is not major.minor.patch fails without a git call', () => {
  const { run, calls } = fakeRun(() => ok());
  const result = capture(() => pin('abc', newDir(), run));
  assert.equal(result.code, 1);
  assert.match(result.out, /abc/);
  assert.deepEqual(calls, []);
});

test('a missing built tag fails naming it and git fetch --tags', () => {
  const { run, calls } = fakeRun(() => fail());
  const result = capture(() => pin('9.9.9', newDir(), run));
  assert.equal(result.code, 1);
  assert.match(result.out, /dist-v9\.9\.9/);
  assert.match(result.out, /git fetch --tags/);
  assert.deepEqual(calls[0], { cmd: 'git', args: ['rev-parse', '--verify', 'refs/tags/dist-v9.9.9^{commit}'] });
});

test('a built tag without its release tag fails naming the release tag', () => {
  const { run } = fakeRun((line) => (line.includes('refs/tags/dist-v0.3.0') ? ok(`${BUILT}\n`) : fail()));
  const result = capture(() => pin('0.3.0', newDir(), run));
  assert.equal(result.code, 1);
  assert.match(result.out, /v0\.3\.0/);
  assert.match(result.out, /git fetch --tags/);
});

test('a working tree with changes fails and runs nothing after the status', () => {
  const { run, calls } = fakeRun((line) => {
    if (line.includes('refs/tags/dist-v0.3.0')) return ok(`${BUILT}\n`);
    if (line.includes('refs/tags/v0.3.0')) return ok(`${RELEASE}\n`);
    if (line.startsWith('git status --porcelain')) return ok(' M README.md\n');
    return ok();
  });
  const result = capture(() => pin('0.3.0', newDir(), run));
  assert.equal(result.code, 1);
  assert.match(result.out, /the working tree must be clean/);
  assert.deepEqual(calls.at(-1), { cmd: 'git', args: ['status', '--porcelain', '--untracked-files=normal'] });
});

test('findBuiltTool names the tag and the tool when a built tool.json is not JSON', () => {
  const extracted = newDir();
  const folder = join(extracted, 'skills', 'agent-harness-commits', 'assets', 'commits');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'tool.json'), '{"name":');
  assert.throws(
    () => findBuiltTool(extracted, 'commits', 'dist-v0.3.0'),
    (error: Error) => /dist-v0\.3\.0/.test(error.message) && /commits/.test(error.message),
  );
});

test('releases keeps the versions that have both tags, in version order', () => {
  const tags = ['v0.2.0', 'dist-v0.2.0', 'dist-v0.10.0', 'v0.10.0', 'dist-v0.3.0', 'v0.9.0'];
  assert.deepEqual(releases(tags), ['0.2.0', '0.10.0']);
});

test('newer keeps the versions above the pinned one, in order', () => {
  assert.deepEqual(newer(['0.2.0', '0.3.0', '0.10.0'], '0.2.0'), ['0.3.0', '0.10.0']);
  assert.deepEqual(newer(['0.2.0'], '0.2.0'), []);
});

test('checkPin without a record fails, and passes with allowUnpinned, without a git call', () => {
  const { run, calls } = fakeRun(() => ok());
  const strict = capture(() => checkPin(newDir(), false, run));
  assert.equal(strict.code, 1);
  assert.match(strict.out, /not pinned/);
  const allowed = capture(() => checkPin(newDir(), true, run));
  assert.equal(allowed.code, 0);
  assert.equal(allowed.out, 'not pinned to a release');
  assert.deepEqual(calls, []);
});

test('main accepts --check, --check --allow-unpinned and --status, and refuses other options', () => {
  const { run } = fakeRun(() => ok());
  assert.equal(capture(() => main(['--check', '--allow-unpinned'], newDir(), run)).code, 0);
  assert.equal(capture(() => main(['--allow-unpinned', '--check'], newDir(), run)).code, 0);
  assert.equal(capture(() => main(['--check'], newDir(), run)).code, 1);
  assert.equal(capture(() => main(['--status'], newDir(), run)).code, 0);
  for (const argv of [['--allow-unpinned'], ['--status', '--allow-unpinned'], ['--check', '0.2.0'], []]) {
    const result = capture(() => main(argv, newDir(), run));
    assert.equal(result.code, 2, argv.join(' '));
    assert.match(result.out, /--check/);
  }
});

/** A repository root whose lock lists commits, installed with tool.json and dotfiles, recorded at BUILT. */
function pinnedRoot(): string {
  const root = newDir();
  const tool = join(root, '.agents', 'harness', 'commits');
  mkdirSync(join(tool, '.cache'), { recursive: true });
  writeFileSync(join(tool, 'tool.json'), '{"name":"commits"}\n');
  writeFileSync(join(tool, '.DS_Store'), 'x');
  writeFileSync(join(tool, '.cache', 'state'), 'x');
  writeFileSync(join(root, '.agents', 'harness', 'lock.json'), '{"version":1,"tools":{"commits":{}}}\n');
  writeFileSync(join(root, RECORD), `{"release":"0.3.0","commit":"${BUILT}"}\n`);
  return root;
}

/** Answers the tag at BUILT, and stands in for tar by writing the built commits tool with a dotfile. */
function builtAnswer(line: string, args: string[]): Result {
  if (line.includes('refs/tags/dist-v0.3.0')) return ok(`${BUILT}\n`);
  if (line.includes('refs/tags/v0.3.0')) return ok(`${RELEASE}\n`);
  if (args[0] === '-xf') {
    const tool = join(args[3], 'skills', 'agent-harness-commits', 'assets', 'commits');
    mkdirSync(tool, { recursive: true });
    writeFileSync(join(tool, 'tool.json'), '{"name":"commits"}\n');
    writeFileSync(join(tool, '.gitkeep'), '');
  }
  return ok();
}

function fakeBuiltRun(): { run: Run; calls: Call[] } {
  const calls: Call[] = [];
  const run: Run = (cmd, args) => {
    calls.push({ cmd, args });
    return builtAnswer([cmd, ...args].join(' '), args);
  };
  return { run, calls };
}

const archiveRevision = (calls: Call[]): string | undefined =>
  calls.find((call) => call.args[0] === 'archive')?.args.at(-2);

test('checkPin archives the recorded commit, not the tag name', () => {
  const { run, calls } = fakeBuiltRun();
  capture(() => checkPin(pinnedRoot(), false, run));
  assert.equal(archiveRevision(calls), BUILT);
});

test('pin archives the commit the built tag resolved to, not the tag name', () => {
  const { run, calls } = fakeBuiltRun();
  capture(() => pin('0.3.0', newDir(), run));
  assert.equal(archiveRevision(calls), BUILT);
});

test('checkPin skips dot entries on both sides, as the tools list their files', () => {
  const { run } = fakeBuiltRun();
  const result = capture(() => checkPin(pinnedRoot(), false, run));
  assert.equal(result.code, 0, result.out);
});

test('checkPin with an absent recorded tag asks for git fetch --tags or a pin, not a version', () => {
  const { run } = fakeRun(() => fail());
  const result = capture(() => checkPin(pinnedRoot(), false, run));
  assert.equal(result.code, 1);
  assert.match(result.out, /git fetch --tags/);
  assert.match(result.out, /pin a published release/);
  assert.doesNotMatch(result.out, /name a published release/);
});
