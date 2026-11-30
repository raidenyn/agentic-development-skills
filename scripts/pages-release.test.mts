// Unit tests for the Pages release picker, ported from Python's SelectReleaseTests and CliTests.
// A fake Run stands in for git and gh, so nothing here starts another program; GITHUB_OUTPUT is a
// temp file per case. capture() replaces console.log and console.error, then restores them.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { main, selectRelease } from './pages-release.mts';
import type { Run } from './skills/git.types.mts';

const root = mkdtempSync(join(tmpdir(), 'pages-release-'));

after(() => {
  rmSync(root, { recursive: true, force: true });
});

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

/** The stdout a command would print for these tags, with a trailing newline as the tools print it. */
function tagText(tags: string[]): string {
  return tags.length === 0 ? '' : `${tags.join('\n')}\n`;
}

/** A fake Run for git and gh that prints the given tags and records every call. */
function fakeRun(tags: string[], releases: string[]): { run: Run; calls: Call[] } {
  const calls: Call[] = [];
  const run: Run = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    if (cmd === 'git') return { status: 0, stdout: tagText(tags) };
    if (cmd === 'gh') return { status: 0, stdout: tagText(releases) };
    throw new Error(`unexpected command: ${cmd}`);
  };
  return { run, calls };
}

/** A fresh, empty GITHUB_OUTPUT file in the shared temp root. */
let outputCount = 0;
function outputFile(): string {
  outputCount += 1;
  const path = join(root, `output-${outputCount}`);
  writeFileSync(path, '');
  return path;
}

const GIT_ARGS = ['tag', '--merged', 'origin/main', '--list', 'v*'];
const GH_ARGS = [
  'release',
  'list',
  '--exclude-drafts',
  '--exclude-pre-releases',
  '--limit',
  '1000',
  '--json',
  'tagName',
  '-q',
  '.[].tagName',
];

/** Asserts the picker ran exactly the two git and gh command lines. */
function assertCommands(calls: Call[]): void {
  assert.deepEqual(
    calls.map((call) => [call.cmd, call.args]),
    [
      ['git', GIT_ARGS],
      ['gh', GH_ARGS],
    ],
  );
}

// -- selection ---------------------------------------------------------------------------------

test('seed tag only deploys nothing', () => {
  assert.deepEqual(selectRelease(['v0.0.0'], []), { tag: null, error: null });
});

test('seed and the first release deploy the release', () => {
  assert.deepEqual(selectRelease(['v0.0.0', 'v0.1.0'], ['v0.1.0']), { tag: 'v0.1.0', error: null });
});

test('an unpublished tag on main is an orphan', () => {
  const { tag, error } = selectRelease(['v0.0.0', 'v0.1.0'], []);
  assert.equal(tag, null);
  assert.ok(error !== null);
  assert.ok(error.includes('v0.1.0'));
});

test('semver order decides, not list order', () => {
  assert.deepEqual(selectRelease(['v0.9.0', 'v0.10.0'], ['v0.10.0', 'v0.9.0']), {
    tag: 'v0.10.0',
    error: null,
  });
});

test('ignores prereleases and unparsable tags', () => {
  assert.deepEqual(selectRelease(['v0.1.0', 'v1.0.0-beta.1', 'vfoo'], ['v0.1.0', 'v1.0.0-beta.1']), {
    tag: 'v0.1.0',
    error: null,
  });
});

test('ignores published tags that are not on main', () => {
  assert.deepEqual(selectRelease(['v0.1.0'], ['v0.1.0', 'v0.2.0']), { tag: 'v0.1.0', error: null });
});

// -- CLI ---------------------------------------------------------------------------------------

test('writes tag and version', () => {
  const output = outputFile();
  const { run, calls } = fakeRun(['v0.0.0', 'v0.1.0'], ['v0.0.0', 'v0.1.0']);
  const result = capture(() => main(run, { GITHUB_OUTPUT: output }));
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
  assert.equal(readFileSync(output, 'utf8'), 'tag=v0.1.0\nversion=0.1.0\n');
  assertCommands(calls);
});

test('no release deploys nothing', () => {
  const output = outputFile();
  const { run, calls } = fakeRun(['v0.0.0'], ['v0.0.0']);
  const result = capture(() => main(run, { GITHUB_OUTPUT: output }));
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, 'no published release; nothing to deploy\n');
  assert.equal(result.stderr, '');
  assert.equal(readFileSync(output, 'utf8'), 'tag=\n');
  assertCommands(calls);
});

test('an orphan fails without writing a tag', () => {
  const output = outputFile();
  const { run, calls } = fakeRun(['v0.0.0', 'v0.1.0'], []);
  const result = capture(() => main(run, { GITHUB_OUTPUT: output }));
  assert.equal(result.code, 1);
  assert.equal(result.stdout, '');
  assert.equal(
    result.stderr,
    'tag v0.1.0 on main has no published GitHub release\nSee README → Releasing → Recovery\n',
  );
  assert.equal(readFileSync(output, 'utf8'), '');
  assertCommands(calls);
});

test('v1.10.0 beats v1.9.0', () => {
  const output = outputFile();
  const { run, calls } = fakeRun(['v1.9.0', 'v1.10.0'], ['v1.10.0', 'v1.9.0']);
  const result = capture(() => main(run, { GITHUB_OUTPUT: output }));
  assert.equal(result.code, 0, result.stderr);
  assert.equal(readFileSync(output, 'utf8'), 'tag=v1.10.0\nversion=1.10.0\n');
  assertCommands(calls);
});

test('a failing git throws and writes nothing', () => {
  const output = outputFile();
  const calls: Call[] = [];
  const run: Run = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    return { status: 1, stdout: '' };
  };
  assert.throws(
    () => capture(() => main(run, { GITHUB_OUTPUT: output })),
    /git tag --merged origin\/main --list v\* failed/,
  );
  assert.deepEqual(
    calls.map((call) => [call.cmd, call.args]),
    [['git', GIT_ARGS]],
  );
  assert.equal(readFileSync(output, 'utf8'), '');
});
