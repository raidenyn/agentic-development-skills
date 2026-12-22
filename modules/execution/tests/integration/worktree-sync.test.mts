// The worktree commands of `## A care turn` in `care-github.md`, run on a real repository.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { type FenceRun, runFence } from '../../../../tests/support/doc-fence.mts';

const REFS = path.join(import.meta.dirname, '..', '..', 'skills', 'task-run', 'references');
const care = () => readFile(path.join(REFS, 'care-github.md'), 'utf8');
const STATUS_WORDS = ['up to date', 'fast-forward', 'rebased', 'conflict'];

/** The text of the `## A care turn` section of care-github.md. */
async function careSection(): Promise<string> {
  const doc = await care();
  const start = doc.indexOf('\n## A care turn\n');
  assert.ok(start >= 0, 'no section ## A care turn');
  const next = doc.indexOf('\n## ', start + 1);
  return doc.slice(start, next < 0 ? undefined : next);
}

/** The one `sh` fence of the `## A care turn` section. */
async function careFence(): Promise<string> {
  const section = await careSection();
  const fences = [...section.matchAll(/```sh\n([\s\S]*?)\n```/g)];
  assert.equal(fences.length, 1, 'expected one sh fence under ## A care turn');
  return fences[0]![1]!;
}

interface Repo {
  dir: string;
  git(...args: string[]): string;
}

function repo(dir: string): Repo {
  return {
    dir,
    git: (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
  };
}

function configure(r: Repo): void {
  r.git('config', 'user.email', 'test@example.com');
  r.git('config', 'user.name', 'Test');
  r.git('config', 'commit.gpgsign', 'false');
}

function commit(r: Repo, files: Record<string, string>, message: string): void {
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(r.dir, name), text);
  r.git('add', '-A');
  r.git('commit', '-q', '-m', message);
}

interface OriginFixture {
  origin: string;
  seed: Repo;
  cleanup(): Promise<void>;
}

/** A bare origin with `main` and `feature`, and a seed clone that can move them. */
async function withOrigin(): Promise<OriginFixture> {
  const base = await mkdtemp(path.join(tmpdir(), 'worktree-sync-'));
  try {
    const origin = path.join(base, 'origin.git');
    execFileSync('git', ['init', '-q', '--bare', origin]);
    const seed = repo(path.join(base, 'seed'));
    execFileSync('git', ['init', '-q', '-b', 'main', seed.dir]);
    configure(seed);
    commit(seed, { 'README.md': '# test\n' }, 'init');
    seed.git('remote', 'add', 'origin', origin);
    seed.git('push', '-q', 'origin', 'main');
    seed.git('checkout', '-q', '-b', 'feature');
    commit(seed, { 'feature.txt': 'base\n' }, 'feature');
    seed.git('push', '-q', 'origin', 'feature');
    return { origin, seed, cleanup: () => rm(base, { recursive: true, force: true }) };
  } catch (error) {
    await rm(base, { recursive: true, force: true });
    throw error;
  }
}

/** Make `dir` a worktree of `origin` on `feature`, tracking `origin/feature`. */
async function prepareWorktree(dir: string, origin: string): Promise<Repo> {
  const work = repo(dir);
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  configure(work);
  work.git('remote', 'add', 'origin', origin);
  await writeFile(path.join(dir, '.git', 'info', 'exclude'), 'bin/\n');
  work.git('fetch', '-q', 'origin');
  work.git('checkout', '-q', '-b', 'feature', '--track', 'origin/feature');
  return work;
}

interface CareRun {
  run: FenceRun;
  work: Repo;
}

/** Run the documented fence on a prepared worktree, after `prepare` changes local and remote state. */
async function runCare(fixture: OriginFixture, prepare: (work: Repo, seed: Repo) => void): Promise<CareRun> {
  let work: Repo | undefined;
  const run = await runFence(
    await careFence(),
    { '<branch>': 'feature' },
    {},
    {
      errexit: false,
      prepare: async (dir) => {
        work = await prepareWorktree(dir, fixture.origin);
        prepare(work, fixture.seed);
      },
    },
  );
  return { run, work: work! };
}

function assertNoStatusWord(out: string): void {
  for (const word of STATUS_WORDS) assert.ok(!out.includes(word), `unexpected status word ${word}`);
}

function isAncestor(r: Repo, ancestor: string, descendant: string): boolean {
  try {
    r.git('merge-base', '--is-ancestor', ancestor, descendant);
    return true;
  } catch {
    return false;
  }
}

function assertRemoteIsAncestor(work: Repo): void {
  const shas = work.git('rev-list', 'origin/feature').trim().split('\n');
  assert.ok(shas.length > 0);
  for (const sha of shas) assert.ok(isAncestor(work, sha, 'HEAD'), `${sha} is not an ancestor of HEAD`);
}

async function cleanup(run: CareRun, fixture: OriginFixture): Promise<void> {
  await rm(run.run.dir, { recursive: true, force: true });
  await fixture.cleanup();
}

test("the care turn's fence takes only branch and prints the four status words", async () => {
  const fence = await careFence();
  assert.match(fence, /^branch='<branch>'$/m);
  const placeholders = fence.match(/<[A-Za-z][A-Za-z0-9 _-]*>/g) ?? [];
  assert.deepEqual([...new Set(placeholders)], ['<branch>']);
  for (const status of STATUS_WORDS) {
    assert.ok(fence.includes(`"${status}"`), `fence does not print ${status}`);
  }
});

test('a failed fetch exits non-zero, prints no status and leaves the worktree unchanged', async () => {
  const fixture = await withOrigin();
  let run: CareRun | undefined;
  try {
    let head = '';
    let status = '';
    run = await runCare(fixture, (work) => {
      work.git('remote', 'set-url', 'origin', path.join(work.dir, 'missing-origin.git'));
      head = work.git('rev-parse', 'HEAD').trim();
      status = work.git('status', '--porcelain');
    });
    assert.notEqual(run.run.code, 0);
    assertNoStatusWord(run.run.out);
    assert.equal(run.work.git('rev-parse', 'HEAD').trim(), head);
    assert.equal(run.work.git('status', '--porcelain'), status);
    assert.equal(await readFile(path.join(run.work.dir, 'feature.txt'), 'utf8'), 'base\n');
  } finally {
    if (run) await cleanup(run, fixture);
    else await fixture.cleanup();
  }
});

test('a dirty worktree exits non-zero, prints no status and leaves the worktree unchanged', async () => {
  const fixture = await withOrigin();
  let run: CareRun | undefined;
  try {
    let head = '';
    let status = '';
    run = await runCare(fixture, (work, seed) => {
      writeFileSync(path.join(work.dir, 'feature.txt'), 'dirty\n');
      head = work.git('rev-parse', 'HEAD').trim();
      status = work.git('status', '--porcelain');
      commit(seed, { 'remote.txt': 'remote work\n' }, 'remote update');
      seed.git('push', '-q', 'origin', 'feature');
    });
    assert.notEqual(run.run.code, 0);
    assertNoStatusWord(run.run.out);
    assert.equal(run.work.git('rev-parse', 'HEAD').trim(), head);
    assert.equal(run.work.git('status', '--porcelain'), status);
    assert.equal(await readFile(path.join(run.work.dir, 'feature.txt'), 'utf8'), 'dirty\n');
    assert.equal(await readFile(path.join(run.work.dir, 'remote.txt'), 'utf8').catch(() => 'absent'), 'absent');
  } finally {
    if (run) await cleanup(run, fixture);
    else await fixture.cleanup();
  }
});

test('Worktree behind after a branch update fast-forwards to the remote head', async () => {
  const fixture = await withOrigin();
  let run: CareRun | undefined;
  try {
    let remoteHead = '';
    run = await runCare(fixture, (_work, seed) => {
      commit(seed, { 'remote.txt': 'remote work\n' }, 'remote update');
      seed.git('push', '-q', 'origin', 'feature');
      remoteHead = seed.git('rev-parse', 'HEAD').trim();
    });
    assert.equal(run.run.code, 0, run.run.out);
    assert.equal(run.run.out.trim(), 'fast-forward');
    assert.equal(run.work.git('rev-parse', 'HEAD').trim(), remoteHead);
    assert.equal(await readFile(path.join(run.work.dir, 'remote.txt'), 'utf8'), 'remote work\n');
    assert.equal(run.work.git('status', '--porcelain'), '');
  } finally {
    if (run) await cleanup(run, fixture);
    else await fixture.cleanup();
  }
});

test('Unpushed commit and a moved branch rebases onto the remote head, keeping pushed shas', async () => {
  const fixture = await withOrigin();
  let run: CareRun | undefined;
  try {
    run = await runCare(fixture, (work, seed) => {
      commit(work, { 'local.txt': 'local work\n' }, 'local change');
      seed.git('checkout', '-q', 'main');
      commit(seed, { 'base.txt': 'base work\n' }, 'base change');
      seed.git('push', '-q', 'origin', 'main');
      seed.git('checkout', '-q', 'feature');
      seed.git('merge', '-q', '--no-edit', 'main');
      seed.git('push', '-q', 'origin', 'feature');
    });
    assert.equal(run.run.code, 0, run.run.out);
    assert.equal(run.run.out.trim(), 'rebased');
    assertRemoteIsAncestor(run.work);
    assert.equal(await readFile(path.join(run.work.dir, 'local.txt'), 'utf8'), 'local work\n');
    assert.match(run.work.git('log', '--format=%s'), /local change/);
    assert.equal(run.work.git('status', '--porcelain'), '');
  } finally {
    if (run) await cleanup(run, fixture);
    else await fixture.cleanup();
  }
});

test('a local merge commit is kept as a merge', async () => {
  const fixture = await withOrigin();
  let run: CareRun | undefined;
  try {
    run = await runCare(fixture, (work, seed) => {
      work.git('checkout', '-q', '-b', 'side');
      commit(work, { 'side.txt': 'side work\n' }, 'side change');
      work.git('checkout', '-q', 'feature');
      commit(work, { 'local.txt': 'local work\n' }, 'local change');
      work.git('merge', '-q', '--no-ff', '-m', 'local merge', 'side');
      commit(seed, { 'remote.txt': 'remote work\n' }, 'remote update');
      seed.git('push', '-q', 'origin', 'feature');
    });
    assert.equal(run.run.code, 0, run.run.out);
    assert.equal(run.run.out.trim(), 'rebased');
    assertRemoteIsAncestor(run.work);
    const head = run.work.git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(/\s+/);
    assert.equal(head.length, 3, `HEAD is not a merge: ${head.join(' ')}`);
    assert.match(run.work.git('log', '--merges', '--format=%s'), /local merge/);
    assert.equal(await readFile(path.join(run.work.dir, 'side.txt'), 'utf8'), 'side work\n');
    assert.equal(await readFile(path.join(run.work.dir, 'remote.txt'), 'utf8'), 'remote work\n');
  } finally {
    if (run) await cleanup(run, fixture);
    else await fixture.cleanup();
  }
});

test('a conflict prints conflict and leaves HEAD and the status as before', async () => {
  const fixture = await withOrigin();
  let run: CareRun | undefined;
  try {
    let head = '';
    let status = '';
    run = await runCare(fixture, (work, seed) => {
      commit(work, { 'feature.txt': 'local line\n' }, 'local change');
      head = work.git('rev-parse', 'HEAD').trim();
      status = work.git('status', '--porcelain');
      commit(seed, { 'feature.txt': 'remote line\n' }, 'remote change');
      seed.git('push', '-q', 'origin', 'feature');
    });
    assert.equal(run.run.out.trim(), 'conflict');
    assert.equal(run.work.git('rev-parse', 'HEAD').trim(), head);
    assert.equal(run.work.git('status', '--porcelain'), status);
    assert.equal(await readFile(path.join(run.work.dir, 'feature.txt'), 'utf8'), 'local line\n');
  } finally {
    if (run) await cleanup(run, fixture);
    else await fixture.cleanup();
  }
});
