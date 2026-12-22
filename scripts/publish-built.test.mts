// Unit tests for publish-built. A fake Run answers git and gh and records every call, and the
// injected build writes two small files under dist/skills/, so nothing here starts another program.
// The temporary repository is real on disk (only its git commands are faked), so the tests check what
// it holds when `git add -A` runs and that it is gone afterwards.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test, { after } from 'node:test';

import { decide, isPublished, publishBuilt, releaseVersion } from './publish-built.mts';
import type { Run } from './skills/git.types.mts';

const base = mkdtempSync(join(tmpdir(), 'publish-built-test-'));
let rootCount = 0;

after(() => {
  rmSync(base, { recursive: true, force: true });
});

type Call = { cmd: string; args: string[]; cwd: string };
type Result = ReturnType<Run>;
type Captured = { code: number; stdout: string; stderr: string };

const SOURCE = 'a'.repeat(40);
const BUILT_COMMIT = 'b'.repeat(40);
const BUILT_TREE = 'c'.repeat(40);
const REMOTE_SHA = 'd'.repeat(40);
const PUBLISHED = '{"isDraft":false,"isPrerelease":false}';

/** A fresh repository root for one case. */
function newRoot(): string {
  rootCount += 1;
  const root = join(base, `repo-${rootCount}`);
  mkdirSync(root);
  return root;
}

/** Replaces both console streams for the duration of fn, then restores them in finally. */
function capture(fn: () => number): Captured {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => stdout.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => stderr.push(args.map(String).join(' '));
  try {
    return { code: fn(), stdout: stdout.join('\n'), stderr: stderr.join('\n') };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

/** Every file under dir, relative and with forward slashes, sorted. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const abs = join(current, entry.name);
      if (entry.isDirectory()) walk(abs);
      else out.push(relative(dir, abs).split('\\').join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

type Scenario = {
  tags?: string;
  release?: Result;
  lsRemote?: string;
  remoteTree?: string;
  push?: Result;
  fetch?: Result;
  tracked?: string[];
};

const ok = (stdout = ''): Result => ({ status: 0, stdout });

/** The answer a git command gets in the temporary repository; ls-tree lists what git committed. */
function tempAnswer(args: string[], cwd: string, s: Scenario): Result {
  if (args.join(' ') === 'ls-tree -r --name-only -z HEAD') {
    return ok((s.tracked ?? filesUnder(cwd)).map((path) => `${path}\0`).join(''));
  }
  if (args.join(' ') === 'rev-parse HEAD') return ok(`${BUILT_COMMIT}\n`);
  if (args.join(' ') === 'rev-parse HEAD^{tree}') return ok(`${BUILT_TREE}\n`);
  return ok();
}

/** The answer a git command gets in the repository. */
function repoAnswer(args: string[], s: Scenario): Result {
  const line = args.join(' ');
  if (line === 'tag --points-at HEAD') return ok(s.tags ?? 'v0.3.0\n');
  if (line === 'rev-parse HEAD') return ok(`${SOURCE}\n`);
  if (args[0] === 'ls-remote') return ok(s.lsRemote ?? '');
  if (line === `rev-parse ${REMOTE_SHA}^{tree}`) return ok(`${s.remoteTree ?? BUILT_TREE}\n`);
  if (args[0] === 'push') return s.push ?? ok();
  if (args[0] === 'fetch' && args.includes('origin')) return s.fetch ?? ok();
  return ok();
}

type Harness = {
  root: string;
  calls: Call[];
  addSnapshot: string[];
  tempDir: string[];
  deps: Deps;
};

type Deps = NonNullable<Parameters<typeof publishBuilt>[1]>;

/** A fake Run and build for one scenario; build is recorded as the call `build`. */
function harness(s: Scenario = {}): Harness {
  const root = newRoot();
  const calls: Call[] = [];
  const addSnapshot: string[] = [];
  const tempDir: string[] = [];
  const run: Run = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    if (cmd === 'gh') return s.release ?? ok(PUBLISHED);
    if (cmd !== 'git') throw new Error(`unexpected command: ${cmd}`);
    if (opts.cwd === root) return repoAnswer(args, s);
    tempDir.push(opts.cwd);
    if (args.join(' ') === 'add -A') addSnapshot.push(...filesUnder(opts.cwd));
    return tempAnswer(args, opts.cwd, s);
  };
  const build = (dir: string): void => {
    calls.push({ cmd: 'build', args: [], cwd: dir });
    mkdirSync(join(dir, 'dist/skills/alpha/assets'), { recursive: true });
    writeFileSync(join(dir, 'dist/skills/alpha/SKILL.md'), '# alpha\n');
    writeFileSync(join(dir, 'dist/skills/alpha/assets/tool.mjs'), 'export {};\n');
  };
  return { root, calls, addSnapshot, tempDir, deps: { run, build, remote: 'origin' } };
}

/** Asserts no call forces a ref and no push happened when pushed is false. */
function assertSafe(calls: Call[], pushed: boolean): void {
  for (const call of calls) {
    assert.ok(!call.args.includes('--force') && !call.args.includes('-f'), call.args.join(' '));
    assert.ok(!call.args.some((arg) => arg.startsWith('+')), call.args.join(' '));
  }
  assert.equal(
    calls.some((call) => call.args[0] === 'push'),
    pushed,
  );
}

test('releaseVersion takes the one stable release tag', () => {
  assert.equal(releaseVersion(['v0.3.0']), '0.3.0');
  assert.equal(releaseVersion(['dist-v0.3.0', 'v1.2.3']), '1.2.3');
  assert.equal(releaseVersion([]), null);
  assert.equal(releaseVersion(['dist-v0.3.0']), null);
  assert.equal(releaseVersion(['v0.3.0-rc.1']), null);
});

test('two release tags at HEAD fail and name both, before anything is built or pushed', () => {
  const h = harness({ tags: 'v0.3.0\nv0.4.0\ndist-v0.3.0\n' });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 1);
  assert.match(out.stderr, /v0\.3\.0, v0\.4\.0\nSee README → Releasing → Recovery/);
  assert.deepEqual(
    h.calls.map((call) => call.args[0]),
    ['tag'],
  );
});

test('decide pushes a missing tag, passes an equal tree and refuses a different one', () => {
  assert.equal(decide(null, BUILT_TREE), 'push');
  assert.equal(decide(BUILT_TREE, BUILT_TREE), 'same');
  assert.equal(decide(REMOTE_SHA, BUILT_TREE), 'differs');
});

test('isPublished is true only for a release that is neither a draft nor a prerelease', () => {
  assert.equal(isPublished(PUBLISHED), true);
  assert.equal(isPublished('{"isDraft":true,"isPrerelease":false}'), false);
  assert.equal(isPublished('{"isDraft":false,"isPrerelease":true}'), false);
  assert.equal(isPublished('not json'), false);
  assert.equal(isPublished('{}'), false);
});

test('no release tag at HEAD is nothing to publish', () => {
  const h = harness({ tags: '' });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 0);
  assert.match(out.stdout, /nothing to publish/);
  assert.deepEqual(
    h.calls.map((call) => [call.cmd, ...call.args].join(' ')),
    ['git tag --points-at HEAD'],
  );
});

const unpublished: Array<[string, Result]> = [
  ['a failing gh release view', { status: 1, stdout: '', stderr: 'release not found' }],
  ['a draft', ok('{"isDraft":true,"isPrerelease":false}')],
  ['a prerelease', ok('{"isDraft":false,"isPrerelease":true}')],
];

for (const [name, release] of unpublished) {
  test(`a release tag with ${name} fails before building`, () => {
    const h = harness({ release });
    const out = capture(() => publishBuilt(h.root, h.deps));
    assert.equal(out.code, 1);
    assert.match(out.stderr, /v0\.3\.0 has no published GitHub release/);
    assert.match(out.stderr, /See README → Releasing → Recovery/);
    if (release.stderr !== undefined) assert.match(out.stderr, new RegExp(release.stderr));
    assert.ok(!h.calls.some((call) => call.cmd === 'build'));
    assertSafe(h.calls, false);
  });
}

test('push: builds, commits in a temporary repository and pushes the built tag', () => {
  const h = harness();
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 0, out.stderr);
  const tmp = h.tempDir[0];
  assert.ok(tmp !== undefined && tmp !== h.root);
  assert.ok(h.tempDir.every((dir) => dir === tmp));
  assert.deepEqual(h.calls, [
    { cmd: 'git', args: ['tag', '--points-at', 'HEAD'], cwd: h.root },
    { cmd: 'gh', args: ['release', 'view', 'v0.3.0', '--json', 'isDraft,isPrerelease'], cwd: h.root },
    { cmd: 'git', args: ['rev-parse', 'HEAD'], cwd: h.root },
    { cmd: 'build', args: [], cwd: h.root },
    { cmd: 'git', args: ['ls-remote', '--tags', 'origin', 'refs/tags/dist-v0.3.0'], cwd: h.root },
    { cmd: 'git', args: ['init'], cwd: tmp },
    { cmd: 'git', args: ['add', '-A'], cwd: tmp },
    {
      cmd: 'git',
      args: [
        '-c',
        'user.name=github-actions[bot]',
        '-c',
        'user.email=41898282+github-actions[bot]@users.noreply.github.com',
        'commit',
        '-m',
        `build: skills 0.3.0 from ${SOURCE}`,
      ],
      cwd: tmp,
    },
    { cmd: 'git', args: ['ls-tree', '-r', '--name-only', '-z', 'HEAD'], cwd: tmp },
    { cmd: 'git', args: ['rev-parse', 'HEAD'], cwd: tmp },
    { cmd: 'git', args: ['rev-parse', 'HEAD^{tree}'], cwd: tmp },
    { cmd: 'git', args: ['fetch', tmp, 'HEAD'], cwd: h.root },
    { cmd: 'git', args: ['push', 'origin', `${BUILT_COMMIT}:refs/tags/dist-v0.3.0`], cwd: h.root },
  ]);
  assertSafe(h.calls, true);
  assert.deepEqual(h.addSnapshot, ['skills/alpha/SKILL.md', 'skills/alpha/assets/tool.mjs']);
  assert.equal(existsSync(tmp), false);
  assert.match(out.stdout, /dist-v0\.3\.0/);
});

test('same: the remote tag holds the built tree, so nothing is pushed', () => {
  const h = harness({ lsRemote: `${REMOTE_SHA}\trefs/tags/dist-v0.3.0\n`, remoteTree: BUILT_TREE });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 0, out.stderr);
  const lines = h.calls.map((call) => [call.cmd, ...call.args].join(' '));
  assert.ok(lines.includes('git fetch --no-tags --refmap= origin refs/tags/dist-v0.3.0'), lines.join('\n'));
  assert.ok(lines.includes(`git rev-parse ${REMOTE_SHA}^{tree}`), lines.join('\n'));
  assertSafe(h.calls, false);
  assert.equal(existsSync(h.tempDir[0]), false);
});

test('differs: the remote tag holds another tree, so the step fails and names both', () => {
  const other = 'e'.repeat(40);
  const h = harness({ lsRemote: `${REMOTE_SHA}\trefs/tags/dist-v0.3.0\n`, remoteTree: other });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 1);
  assert.ok(out.stderr.includes(other) && out.stderr.includes(BUILT_TREE), out.stderr);
  assertSafe(h.calls, false);
  assert.equal(existsSync(h.tempDir[0]), false);
});

test('a failing push returns 1 and prints the runner stderr', () => {
  const h = harness({ push: { status: 1, stdout: '', stderr: 'remote rejected: tag exists' } });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 1);
  assert.match(out.stderr, /remote rejected: tag exists/);
  assert.equal(existsSync(h.tempDir[0]), false);
});

test('a built file git did not commit (ignored) fails the step before any push', () => {
  const h = harness({ tracked: ['skills/alpha/SKILL.md'] });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 1);
  assert.match(out.stderr, /skills\/alpha\/assets\/tool\.mjs/);
  assert.match(out.stderr, /not committed/);
  assertSafe(h.calls, false);
  assert.equal(existsSync(h.tempDir[0]), false);
});

test('a failing fetch of the remote built tag returns 1, prints stderr and removes the temp dir', () => {
  const h = harness({
    lsRemote: `${REMOTE_SHA}\trefs/tags/dist-v0.3.0\n`,
    fetch: { status: 128, stdout: '', stderr: 'fatal: could not read from remote' },
  });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 1);
  assert.match(out.stderr, /fatal: could not read from remote/);
  assertSafe(h.calls, false);
  assert.equal(existsSync(h.tempDir[0]), false);
});

const MANIFEST = 'groups/g/.claude-plugin/plugin.json';

/** A harness whose release checkout holds one group. */
function groupedHarness(s: Scenario = {}): Harness {
  const h = harness(s);
  mkdirSync(join(h.root, 'groups/g/.claude-plugin'), { recursive: true });
  writeFileSync(join(h.root, MANIFEST), '{"name":"g","dependencies":["alpha"]}\n');
  return h;
}

test('the built commit carries the groups', () => {
  const h = groupedHarness();
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(h.addSnapshot, [MANIFEST, 'skills/alpha/SKILL.md', 'skills/alpha/assets/tool.mjs']);
});

test('a group file git did not commit fails the step before any push', () => {
  const h = groupedHarness({ tracked: ['skills/alpha/SKILL.md', 'skills/alpha/assets/tool.mjs'] });
  const out = capture(() => publishBuilt(h.root, h.deps));
  assert.equal(out.code, 1);
  assert.ok(out.stderr.includes(MANIFEST), out.stderr);
  assertSafe(h.calls, false);
});
