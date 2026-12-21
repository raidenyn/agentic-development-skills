import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { covered } from '../../../modules/execution/src/conductor/lib/coverage.mts';
import { gitCaller } from '../../../modules/execution/src/conductor/lib/github.mts';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...IDENTITY },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function put(dir: string, rel: string, text: string): void {
  const file = join(dir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

interface Fixture {
  origin: string;
  project: string;
}

function makeFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'coverage-'));
  roots.push(root);
  const origin = join(root, 'origin.git');
  const project = join(root, 'project');
  mkdirSync(origin);
  mkdirSync(project);
  git(origin, 'init', '-q', '--bare', '-b', 'main');
  git(project, 'init', '-q', '-b', 'main');
  git(project, 'remote', 'add', 'origin', origin);
  put(project, 'README.md', '# test\n');
  git(project, 'add', 'README.md');
  git(project, 'commit', '-q', '-m', 'init');
  git(project, 'push', '-q', 'origin', 'main');
  return { origin, project };
}

function commit(f: Fixture, rel: string, text: string): string {
  put(f.project, rel, text);
  git(f.project, 'add', rel);
  git(f.project, 'commit', '-q', '-m', `edit ${rel}`);
  return git(f.project, 'rev-parse', 'HEAD');
}

function startFeature(f: Fixture): string {
  git(f.project, 'checkout', '-q', '-b', 'task/1');
  const reviewed = commit(f, 'a.txt', 'a\n');
  git(f.project, 'push', '-q', '-u', 'origin', 'task/1');
  return reviewed;
}

function moveBase(f: Fixture): string {
  git(f.project, 'checkout', '-q', 'main');
  const base = commit(f, 'b.txt', 'b\n');
  git(f.project, 'push', '-q', 'origin', 'main');
  return base;
}

function pushBranch(f: Fixture): string {
  git(f.project, 'checkout', '-q', 'task/1');
  git(f.project, 'fetch', '-q', 'origin');
  const head = git(f.project, 'rev-parse', 'HEAD');
  git(f.project, 'push', '-q', 'origin', 'task/1');
  return head;
}

const review = (sha: string): string => `Head review: 1 round, reviewer fable, clean, head ${sha}\n`;

async function isCovered(f: Fixture, head: string, body: string): Promise<boolean> {
  const result = await covered(gitCaller(), {
    project: f.project,
    branch: 'task/1',
    base: 'main',
    head,
    body,
    runId: 'run-1',
  });
  assert.equal(git(f.project, 'for-each-ref', 'refs/project-conductor'), '', 'the private refs remain');
  return result;
}

test('Branch update', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  moveBase(f);
  git(f.project, 'checkout', '-q', 'task/1');
  git(f.project, 'fetch', '-q', 'origin');
  git(f.project, 'merge', '-q', '--no-ff', '-m', 'merge main', 'origin/main');
  const head = pushBranch(f);
  assert.equal(await isCovered(f, head, review(reviewed)), true);
});

test('Conflict resolved by hand', async () => {
  const f = makeFixture();
  git(f.project, 'checkout', '-q', '-b', 'task/1');
  const reviewed = commit(f, 'a.txt', 'base\n');
  git(f.project, 'push', '-q', '-u', 'origin', 'task/1');
  git(f.project, 'checkout', '-q', 'main');
  commit(f, 'a.txt', 'main\n');
  git(f.project, 'push', '-q', 'origin', 'main');
  git(f.project, 'checkout', '-q', 'task/1');
  git(f.project, 'fetch', '-q', 'origin');
  assert.throws(() => git(f.project, 'merge', '-q', '--no-ff', 'origin/main'));
  put(f.project, 'a.txt', 'resolved by hand\n');
  git(f.project, 'add', 'a.txt');
  git(f.project, 'commit', '-q', '-m', 'merge main by hand');
  const head = pushBranch(f);
  assert.equal(await isCovered(f, head, review(reviewed)), false);
});

test('Merge with an extra change', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  moveBase(f);
  git(f.project, 'checkout', '-q', 'task/1');
  git(f.project, 'fetch', '-q', 'origin');
  git(f.project, 'merge', '-q', '--no-ff', '--no-commit', 'origin/main');
  put(f.project, 'extra.txt', 'extra\n');
  git(f.project, 'add', 'extra.txt');
  git(f.project, 'commit', '-q', '-m', 'merge with an extra change');
  const head = pushBranch(f);
  assert.equal(await isCovered(f, head, review(reviewed)), false);
});

test('Merge of another branch', async () => {
  const f = makeFixture();
  const reviewed = startFeature(f);
  git(f.project, 'checkout', '-q', '-b', 'side', 'main');
  commit(f, 'side.txt', 'side\n');
  git(f.project, 'checkout', '-q', 'task/1');
  git(f.project, 'fetch', '-q', 'origin');
  git(f.project, 'merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  const head = pushBranch(f);
  assert.equal(await isCovered(f, head, review(reviewed)), false);
});
