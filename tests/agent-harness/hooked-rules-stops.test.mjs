// The finalize-pending predicate (spec "Finalize-pending predicate", "Searched checkouts"): a change
// with an apply receipt and no finalize receipt is pending, across the checkouts that share a
// repository. The checkout list is read from the filesystem — `.git` file or directory, the common
// directory's `worktrees/*/gitdir` links and `core.bare` — never by spawning git, because the handler
// may not spawn a process. Receipts are read with one non-blocking, capped read.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS, linkedWorktree, tempRepo } from './helpers.mjs';

const { changeRoots, finalizePending, StopError } = await import(
  pathToFileURL(join(ASSETS.hookedRules, 'lib', 'stops.mjs')).href
);

const cleanups = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

/** @param {Record<string, string>} [files] */
async function repo(files = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const RECEIPT = (iteration) => `# Apply\n\n**Iteration**: ${iteration}\n`;
const VERIFY = (iteration, tick) => `# Verify\n\n**Iteration**: ${iteration}\n\n- [x] ${tick}\n`;
const changePath = (...parts) => join('openspec', 'changes', ...parts);
const pending = (name, iteration, verify = 'none') => ({ name, iteration, verify });

/** @param {any} r @param {string} branch */
async function relativeWorktree(r, branch = 'wt') {
  const parent = await mkdtemp(join(tmpdir(), 'agent-harness-relwt-'));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const dir = join(await realpath(parent), 'wt');
  execFileSync('git', ['-c', 'worktree.useRelativePaths=true', 'worktree', 'add', '-q', '-b', branch, dir], {
    cwd: r.dir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const common = join(r.dir, '.git');
  const link = join(common, 'worktrees', branch, 'gitdir');
  const dotGit = join(dir, '.git');
  // Gits older than worktree.useRelativePaths ignore the option. Write the layout it produces by
  // hand instead: both links relative to the directory that holds them.
  const written = (await readFile(dotGit, 'utf8')).replace(/^gitdir:\s*/, '').trim();
  if (isAbsolute(written)) {
    await writeFile(dotGit, `gitdir: ${relative(dir, link)}\n`);
    await writeFile(link, `${relative(join(common, 'worktrees', branch), dotGit)}\n`);
  }
  return { dir, link, dotGit };
}

// ---- changeRoots --------------------------------------------------------------------------------

test('roots of a plain checkout are its real path', async () => {
  const r = await repo();
  assert.deepEqual(changeRoots(r.dir), [await realpath(r.dir)]);
});

test('roots from a linked worktree put the worktree before the main tree', async () => {
  const r = await repo();
  const wt = await linkedWorktree(r);
  cleanups.push(wt.cleanup);
  assert.deepEqual(changeRoots(wt.dir), [await realpath(wt.dir), await realpath(r.dir)]);
  assert.deepEqual(changeRoots(r.dir), [await realpath(r.dir), await realpath(wt.dir)], 'the link dedups');
});

test('a bare main repository has no main tree root', async () => {
  const source = await repo();
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'agent-harness-bare-')));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  // The bare repository is the common directory, so its basename is `.git` and only `core.bare`
  // keeps it out of the roots.
  const common = join(parent, '.git');
  execFileSync('git', ['clone', '-q', '--bare', source.dir, common], { stdio: ['ignore', 'pipe', 'pipe'] });
  const dir = join(parent, 'wt');
  execFileSync('git', ['-C', common, 'worktree', 'add', '-q', dir, 'main'], { stdio: ['ignore', 'pipe', 'pipe'] });
  assert.deepEqual(changeRoots(dir), [await realpath(dir)]);
});

test('a common directory not named .git has no main tree', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'agent-harness-modules-')));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const checkout = join(parent, 'checkout');
  const common = join(parent, 'modules', 'x');
  await mkdir(checkout, { recursive: true });
  await mkdir(common, { recursive: true });
  await writeFile(join(checkout, '.git'), `gitdir: ${common}\n`);
  assert.deepEqual(changeRoots(checkout), [await realpath(checkout)]);
});

test('a relative gitdir still finds the main tree', async () => {
  const r = await repo();
  const wt = await relativeWorktree(r);
  const written = (await readFile(wt.dotGit, 'utf8')).replace(/^gitdir:\s*/, '').trim();
  assert.equal(isAbsolute(written), false, 'the worktree link is relative');
  const linked = (await readFile(wt.link, 'utf8')).trim();
  assert.equal(isAbsolute(linked), false, 'the worktrees gitdir link is relative');
  assert.deepEqual(changeRoots(wt.dir), [await realpath(wt.dir), await realpath(r.dir)]);
});

// ---- finalizePending ----------------------------------------------------------------------------

test('an applied change with no finalize receipt is pending', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [pending('add-x', 1)]);
});

test('an apply receipt with no iteration line is iteration 0', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), '# Apply\n');
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [pending('add-x', 0)]);
});

test('a finalize receipt in another worktree clears the change', async () => {
  const r = await repo();
  const wt = await linkedWorktree(r);
  cleanups.push(wt.cleanup);
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  await wt.write(changePath('add-x', 'finalize.md'), '# Finalize\n');
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), []);
});

test('a finalize receipt clears the change whatever it holds', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  await r.write(changePath('add-x', 'finalize.md'), 'x'.repeat(70000));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [], 'an oversized finalize exists');
});

test('an archive entry clears only the exact change name', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  await r.write(changePath('archive', '2026-11-28-hook-add-x', 'apply.md'), RECEIPT(1));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [pending('add-x', 1)], 'a longer name');
  await r.write(changePath('archive', '2026-11-28-add-x', 'apply.md'), RECEIPT(1));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), []);
});

test('a ticked FAIL at the newest apply iteration clears the change', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  await r.write(changePath('add-x', 'verify.md'), VERIFY(1, '❌ FAIL'));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), []);
});

test('a FAIL from an older iteration leaves a newer apply pending', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(2));
  await r.write(changePath('add-x', 'verify.md'), VERIFY(1, '❌ FAIL'));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [pending('add-x', 2)]);
});

test('a ticked PASS at the newest apply iteration makes verify pass', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  await r.write(changePath('add-x', 'verify.md'), VERIFY(1, '✅ PASS'));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [pending('add-x', 1, 'pass')]);
});

test('a PASS WITH WARNINGS makes verify pass, but not from another iteration', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(2));
  await r.write(changePath('add-x', 'verify.md'), VERIFY(2, '⚠️ PASS WITH WARNINGS'));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [pending('add-x', 2, 'pass')]);
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(3));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), [pending('add-x', 3)]);
});

test('the newest apply receipt decides, and the verify beside it', async () => {
  const r = await repo();
  const wt = await linkedWorktree(r);
  cleanups.push(wt.cleanup);
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  await r.write(changePath('add-x', 'verify.md'), VERIFY(1, '✅ PASS'));
  await wt.write(changePath('add-x', 'apply.md'), RECEIPT(2));
  assert.deepEqual(
    finalizePending(changeRoots(r.dir), ['add-x']),
    [pending('add-x', 2)],
    'the newer apply has no verify beside it',
  );
});

test('an oversized apply receipt makes the change not pending', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), 'x'.repeat(70000));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), []);
});

test('an oversized verify receipt makes the change not pending', async () => {
  const r = await repo();
  await r.write(changePath('add-x', 'apply.md'), RECEIPT(1));
  await r.write(changePath('add-x', 'verify.md'), 'x'.repeat(70000));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), []);
});

test('an unreadable apply receipt throws StopError', async () => {
  const r = await repo();
  await mkdir(join(r.dir, changePath('add-x', 'apply.md')), { recursive: true });
  assert.throws(
    () => finalizePending(changeRoots(r.dir), ['add-x']),
    (error) => {
      assert.ok(error instanceof StopError);
      assert.ok(error instanceof Error);
      assert.equal(error.name, 'StopError');
      return true;
    },
  );
});

test('a change name that is not a change name is skipped', async () => {
  const r = await repo();
  await r.write(changePath('Bad_Name', 'apply.md'), RECEIPT(1));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['Bad_Name']), []);
});

test('no apply receipt anywhere leaves the change out, and the list is sorted by name', async () => {
  const r = await repo();
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['add-x']), []);
  await r.write(changePath('b-change', 'apply.md'), RECEIPT(1));
  await r.write(changePath('a-change', 'apply.md'), RECEIPT(1));
  assert.deepEqual(finalizePending(changeRoots(r.dir), ['b-change', 'a-change']), [
    pending('a-change', 1),
    pending('b-change', 1),
  ]);
});
