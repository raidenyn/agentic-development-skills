// The head-review check against real git repositories: a bare `origin` at `<tmp>/a/b.git` holding
// `main` and the PR heads under `refs/pull/<n>/head`, a clone, and a fake `gh` that prints a JSON
// fixture. Integration only; it loads the built copy.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { RunResult, Runner } from '../../../modules/hooked-rules/src/hooked-rules/lib/head-review.types.mts';
import { ASSETS, importAsset } from '../../support/assets.mts';
import { stretchChildTimeouts } from '../../support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the 500 ms ref cleanup.
stretchChildTimeouts();

type Module = typeof import('../../../modules/hooked-rules/src/hooked-rules/lib/head-review.mts');
const mod = await importAsset<Module>(join(ASSETS.hookedRules, 'lib', 'head-review.mjs'));
const { checkHeadReview, RECOVERY } = mod;

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

type Fixture = { root: string; origin: string; clone: string; bin: string };

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...IDENTITY },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

function put(dir: string, rel: string, text: string): void {
  const file = join(dir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

// Commits one file in the clone and returns the new commit.
function commit(f: Fixture, rel: string, text: string): string {
  put(f.clone, rel, text);
  git(f.clone, 'add', rel);
  git(f.clone, 'commit', '-q', '-m', `edit ${rel}`);
  return git(f.clone, 'rev-parse', 'HEAD');
}

const FAKE_GH = '#!/bin/sh\ncat "$(dirname "$0")/pr-$3.json"\n';

function makeFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'head-review-'));
  roots.push(root);
  const origin = join(root, 'a', 'b.git');
  const clone = join(root, 'clone');
  const bin = join(root, 'bin');
  mkdirSync(origin, { recursive: true });
  mkdirSync(clone);
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), FAKE_GH);
  chmodSync(join(bin, 'gh'), 0o755);
  git(origin, 'init', '-q', '--bare', '-b', 'main');
  git(clone, 'init', '-q', '-b', 'main');
  git(clone, 'remote', 'add', 'origin', origin);
  const f = { root, origin, clone, bin };
  commit(f, 'README.md', '# test\n');
  git(clone, 'push', '-q', 'origin', 'main');
  return f;
}

// A feature branch with a change under `openspec/changes/`; returns the reviewed head.
function startFeature(f: Fixture): string {
  git(f.clone, 'checkout', '-q', '-b', 'feature');
  return commit(f, 'openspec/changes/x/proposal.md', 'proposal\n');
}

const body = (sha: string): string =>
  `Intro\n<!-- superspec:orientation -->\nHead review: 1 rounds, reviewer x, clean, head ${sha}\n<!-- superspec:orientation -->\n`;

// Publishes the current feature head as PR `n` and writes the fake `gh` fixture naming `reviewed`.
function publish(f: Fixture, n: number, reviewed: string): void {
  git(f.clone, 'push', '-q', '-f', 'origin', `HEAD:refs/pull/${n}/head`);
  const pr = {
    number: n,
    url: `https://github.com/a/b/pull/${n}`,
    body: body(reviewed),
    headRefOid: git(f.clone, 'rev-parse', 'HEAD'),
    baseRefName: 'main',
    isDraft: false,
  };
  writeFileSync(join(f.bin, `pr-${n}.json`), JSON.stringify(pr));
}

type ExecError = (NodeJS.ErrnoException & { killed?: boolean }) | null;

// The RunResult of one finished `execFile`.
function toResult(file: string, err: ExecError, stdout: string, stderr: string): RunResult {
  const result: RunResult = { code: 0, stdout, stderr, timedOut: false, truncated: false };
  if (err === null) return result;
  result.code = typeof err.code === 'number' ? err.code : null;
  result.timedOut = err.killed === true;
  if (typeof err.code === 'string') result.error = err.code === 'ENOENT' ? `spawn ${file} ENOENT` : err.message;
  return result;
}

const runnerFor =
  (f: Fixture): Runner =>
  (argv, timeoutMs) =>
    new Promise((resolve) => {
      const env = { ...process.env, ...IDENTITY, PATH: `${f.bin}:${process.env.PATH}` };
      const options = { cwd: f.clone, env, timeout: timeoutMs, maxBuffer: 1 << 20 };
      execFile(argv[0], argv.slice(1), options, (err, stdout, stderr) => {
        resolve(toResult(argv[0], err as ExecError, stdout, stderr));
      });
    });

const check = (f: Fixture, n: number) =>
  checkHeadReview({
    selector: String(n),
    ghRepo: null,
    runner: runnerFor(f),
    deadline: Date.now() + 60_000,
    ciDraftPass: false,
  });

async function assertFails(f: Fixture, n: number, fragment: string): Promise<void> {
  const result = await check(f, n);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.text.startsWith('head-review: '), result.text);
  assert.ok(result.text.includes(fragment), result.text);
  assert.ok(result.text.endsWith(RECOVERY(n)), result.text);
}

test('covered head passes', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  publish(f, 5, reviewed);
  assert.deepEqual(await check(f, 5), { ok: true });
});

test('receipts after the record pass', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  commit(f, 'openspec/changes/archive/x/finalize.md', 'receipt\n');
  publish(f, 5, reviewed);
  assert.deepEqual(await check(f, 5), { ok: true });
});

test('clean base merge passes', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  git(f.clone, 'checkout', '-q', 'main');
  commit(f, 'other.txt', 'other\n');
  git(f.clone, 'push', '-q', 'origin', 'main');
  git(f.clone, 'checkout', '-q', 'feature');
  git(f.clone, 'merge', '-q', '--no-ff', '-m', 'merge main', 'main');
  publish(f, 5, reviewed);
  assert.deepEqual(await check(f, 5), { ok: true });
});

test('hand-resolved base merge fails', async () => {
  const f = makeFixture();
  git(f.clone, 'checkout', '-q', '-b', 'feature');
  commit(f, 'f.txt', 'feature\n');
  const reviewed = commit(f, 'openspec/changes/x/proposal.md', 'proposal\n');
  git(f.clone, 'checkout', '-q', 'main');
  commit(f, 'f.txt', 'main\n');
  git(f.clone, 'push', '-q', 'origin', 'main');
  git(f.clone, 'checkout', '-q', 'feature');
  assert.throws(() => git(f.clone, 'merge', '-q', '--no-ff', '-m', 'merge main', 'main'));
  put(f.clone, 'f.txt', 'hand resolved\n');
  git(f.clone, 'add', 'f.txt');
  git(f.clone, 'commit', '-q', '-m', 'merge main by hand');
  const merge = git(f.clone, 'rev-parse', '--short=7', 'HEAD');
  publish(f, 5, reviewed);
  await assertFails(f, 5, `commit ${merge} "merge main by hand" after the reviewed head is not covered`);
});

test('feature-branch merge fails', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  git(f.clone, 'checkout', '-q', '-b', 'side', 'main');
  commit(f, 'openspec/changes/y/z.md', 'side\n');
  git(f.clone, 'checkout', '-q', 'feature');
  git(f.clone, 'merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  const merge = git(f.clone, 'rev-parse', '--short=7', 'HEAD');
  publish(f, 5, reviewed);
  await assertFails(f, 5, `commit ${merge} "merge side" after the reviewed head is not covered`);
});

test('rebased branch fails', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  git(f.clone, 'checkout', '-q', 'main');
  commit(f, 'other.txt', 'other\n');
  git(f.clone, 'push', '-q', 'origin', 'main');
  git(f.clone, 'checkout', '-q', 'feature');
  git(f.clone, 'rebase', '-q', 'main');
  publish(f, 5, reviewed);
  await assertFails(f, 5, `reviewed commit ${reviewed.slice(0, 7)} is not on the PR head`);
});

test('two checks at once', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  publish(f, 5, reviewed);
  commit(f, 'src.txt', 'unreviewed\n');
  const uncovered = git(f.clone, 'rev-parse', '--short=7', 'HEAD');
  publish(f, 6, reviewed);
  const [covered, stale] = await Promise.all([check(f, 5), check(f, 6)]);
  assert.deepEqual(covered, { ok: true });
  assert.equal(stale.ok, false);
  if (!stale.ok) {
    assert.ok(stale.text.includes(`commit ${uncovered} "edit src.txt"`), stale.text);
    assert.ok(stale.text.endsWith(RECOVERY(6)), stale.text);
  }
});

test('private refs removed', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  publish(f, 5, reviewed);
  git(f.clone, 'fetch', '-q', 'origin');
  const before = git(f.clone, 'rev-parse', 'origin/main');
  git(f.clone, 'checkout', '-q', '-b', 'later', 'main');
  commit(f, 'later.txt', 'later\n');
  // The bare origin fetches the commit itself, so no push from the clone can update the clone's
  // `origin/main` (newer git does that even for a push to the remote's path).
  git(f.origin, 'fetch', '-q', f.clone, 'refs/heads/later:refs/heads/main');
  git(f.clone, 'checkout', '-q', 'feature');
  assert.notEqual(git(f.origin, 'rev-parse', 'main'), before, 'origin main moved ahead');
  assert.deepEqual(await check(f, 5), { ok: true });
  assert.equal(git(f.clone, 'for-each-ref', 'refs/agent-harness/head-review'), '');
  assert.equal(git(f.clone, 'rev-parse', 'origin/main'), before);
});
