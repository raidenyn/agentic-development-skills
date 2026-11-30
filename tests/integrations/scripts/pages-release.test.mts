// Integration tests for scripts/pages-release.mts: the real CLI runs with fake git and gh
// executables on PATH, so the exact command lines and every branch are checked without the
// network or a real repository.
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';

import { runNode } from '../../support/process.mts';
import type { RunResult } from '../../support/process.mts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'pages-release.mts');

const GIT_LINE = 'git tag --merged origin/main --list v*';
const GH_LINE = 'gh release list --exclude-drafts --exclude-pre-releases --limit 1000 --json tagName -q .[].tagName';

interface Fixture {
  dir: string;
  bin: string;
  output: string;
  tags: string;
  releases: string;
  log: string;
}

/** Writes an executable stub that logs its argv and prints the given file's lines. */
function writeStub(bin: string, name: string, fileVar: string, exitCode: number): void {
  const path = join(bin, name);
  const lines = ['#!/bin/sh', `printf '%s\\n' "$*" >> "$FAKE_LOG"`, `cat "$${fileVar}"`];
  if (exitCode !== 0) lines.push(`exit ${exitCode}`);
  writeFileSync(path, `${lines.join('\n')}\n`, { mode: 0o755 });
  chmodSync(path, 0o755);
}

/** A temp dir with fake git and gh binaries, both output files, an empty GITHUB_OUTPUT and a log. */
function makeFixture({ failGit = false }: { failGit?: boolean } = {}): Fixture {
  const dir = mkdtempSync(join(tmpdir(), 'pages-release-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeStub(bin, 'git', 'FAKE_TAGS', failGit ? 1 : 0);
  writeStub(bin, 'gh', 'FAKE_RELEASES', 0);
  const output = join(dir, 'output');
  writeFileSync(output, '');
  return { dir, bin, output, tags: join(dir, 'tags'), releases: join(dir, 'releases'), log: join(dir, 'log') };
}

/** Writes the tag files, runs the real picker with the fake bin first on PATH, and returns its run. */
function runPicker(f: Fixture, tags: string[], releases: string[]): Promise<RunResult> {
  writeFileSync(f.tags, tags.map((tag) => `${tag}\n`).join(''));
  writeFileSync(f.releases, releases.map((tag) => `${tag}\n`).join(''));
  return runNode(SCRIPT, [], {
    cwd: f.dir,
    env: {
      PATH: `${f.bin}${delimiter}${process.env.PATH ?? ''}`,
      GITHUB_OUTPUT: f.output,
      FAKE_TAGS: f.tags,
      FAKE_RELEASES: f.releases,
      FAKE_LOG: f.log,
    },
  });
}

/** The exact command lines: the stubs log only argv, and the first word tells git from gh. */
function loggedCommands(f: Fixture): string[] {
  return readFileSync(f.log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => (line.startsWith('tag ') ? `git ${line}` : `gh ${line}`));
}

/** Removes the fixture directory when the test ends. */
function useFixture(t: TestContext, options: { failGit?: boolean } = {}): Fixture {
  const f = makeFixture(options);
  t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  return f;
}

test('writes the newest published release', async (t) => {
  const f = useFixture(t);
  const result = await runPicker(f, ['v0.0.0', 'v0.1.0'], ['v0.0.0', 'v0.1.0']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(readFileSync(f.output, 'utf8'), 'tag=v0.1.0\nversion=0.1.0\n');
  assert.deepEqual(loggedCommands(f), [GIT_LINE, GH_LINE]);
});

test('no published release writes tag= and deploys nothing', async (t) => {
  const f = useFixture(t);
  const result = await runPicker(f, ['v0.0.0'], ['v0.0.0']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, 'no published release; nothing to deploy\n');
  assert.equal(readFileSync(f.output, 'utf8'), 'tag=\n');
  assert.deepEqual(loggedCommands(f), [GIT_LINE, GH_LINE]);
});

test('an orphan tag exits 1 and writes nothing', async (t) => {
  const f = useFixture(t);
  const result = await runPicker(f, ['v0.0.0', 'v0.1.0'], []);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, '');
  assert.equal(
    result.stderr,
    'tag v0.1.0 on main has no published GitHub release\nSee README → Releasing → Recovery\n',
  );
  assert.equal(readFileSync(f.output, 'utf8'), '');
  assert.deepEqual(loggedCommands(f), [GIT_LINE, GH_LINE]);
});

test('a failing git exits 1 and writes nothing', async (t) => {
  const f = useFixture(t, { failGit: true });
  const result = await runPicker(f, ['v0.0.0'], []);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /git tag --merged origin\/main --list v\* failed/);
  assert.equal(readFileSync(f.output, 'utf8'), '');
  assert.deepEqual(loggedCommands(f), [GIT_LINE]);
});
