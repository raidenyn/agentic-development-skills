// The finalize-pending predicate (spec "Finalize-pending predicate", "Searched checkouts"): a change
// with an apply receipt and no finalize receipt is pending, across the checkouts that share a
// repository. The checkout list is read from the filesystem — `.git` file or directory, the common
// directory's `worktrees/*/gitdir` links and `core.bare` — never by spawning git, because the handler
// may not spawn a process. Receipts are read with one non-blocking, capped read.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { linkedWorktree, tempRepo } from '../../../../tests/support/temp.mts';

const lib = (name: string) => import(pathToFileURL(join(ASSETS.superspecGuards, 'lib', name)).href);
const { finalizePending } = await lib('finalize.mjs');
const { changeRoots, StopError } = await lib('git-layout.mjs');

const cleanups: any = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

/** @param {Record<string, string>} [files] */
async function repo(files = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const RECEIPT = (iteration: any) => `# Apply\n\n**Iteration**: ${iteration}\n`;
const VERIFY = (iteration: any, tick: any) => `# Verify\n\n**Iteration**: ${iteration}\n\n- [x] ${tick}\n`;
const changePath = (...parts: any[]) => join('openspec', 'changes', ...parts);
const pending = (name: any, iteration: any, verify = 'none') => ({ name, iteration, verify });
const isStopError = (error: any) => {
  assert.ok(error instanceof StopError);
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'StopError');
  return true;
};

/** @param {any} r @param {string} branch */
async function relativeWorktree(r: any, branch = 'wt') {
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

// A hand-made linked checkout whose common directory is `.git`, so only the config's `bare` value
// decides whether the parent counts as the main tree.
/** @param {string} config */
async function bareConfig(config: any) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'agent-harness-bare-config-')));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const gitdir = join(parent, '.git', 'worktrees', 'wt');
  const checkout = join(parent, 'checkout');
  await mkdir(gitdir, { recursive: true });
  await mkdir(checkout, { recursive: true });
  await writeFile(join(gitdir, 'gitdir'), `${join(checkout, '.git')}\n`);
  await writeFile(join(gitdir, 'commondir'), '../..\n');
  await writeFile(join(checkout, '.git'), `gitdir: ${gitdir}\n`);
  await writeFile(join(parent, '.git', 'config'), config);
  return { parent, checkout };
}

// ---- changeRoots --------------------------------------------------------------------------------

test('roots of a plain checkout are its real path', async () => {
  const r = await repo();
  assert.deepEqual(changeRoots(r.dir), [await realpath(r.dir)]);
});

test('a nested repository root resolves to its checkout', async () => {
  const r = await repo();
  await mkdir(join(r.dir, 'app'), { recursive: true });
  assert.deepEqual(changeRoots(join(r.dir, 'app')), [await realpath(r.dir)]);
});

test('a non-file .git under a nested root does not shadow the checkout', async (t) => {
  const r = await repo();
  const nested = join(r.dir, 'app');
  await mkdir(nested, { recursive: true });
  try {
    execFileSync('mkfifo', [join(nested, '.git')], { stdio: 'ignore' });
  } catch {
    t.skip('mkfifo is unavailable');
    return;
  }
  assert.deepEqual(changeRoots(nested), [await realpath(r.dir)]);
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
  assert.deepEqual(
    changeRoots(r.dir),
    [await realpath(r.dir), await realpath(wt.dir)],
    'the main checkout discovers the relative linked checkout',
  );
});

test('a relative worktree reached through a symlink resolves from the real checkout', async () => {
  const r = await repo();
  const wt = await relativeWorktree(r);
  const parent = await mkdtemp(join(tmpdir(), 'agent-harness-alias-'));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const alias = join(parent, 'deep', 'a', 'b', 'checkout');
  await mkdir(dirname(alias), { recursive: true });
  await symlink(wt.dir, alias, 'dir');
  assert.notEqual(await realpath(alias), alias, 'the checkout is reached through a symlink');
  assert.deepEqual(
    changeRoots(alias),
    [await realpath(wt.dir), await realpath(r.dir)],
    'the relative links are resolved from the real checkout, not the alias parent',
  );
});

test('only the exact [core] section sets bare, and the last assignment wins', async () => {
  const subsection = await bareConfig('[core "worktree"]\n\tbare = true\n');
  assert.deepEqual(
    changeRoots(subsection.checkout),
    [await realpath(subsection.checkout), await realpath(subsection.parent)],
    'a subsection is not [core]',
  );
  const last = await bareConfig('[core]\n\tbare = true\n[core]\n\tbare = false\n');
  assert.deepEqual(
    changeRoots(last.checkout),
    [await realpath(last.checkout), await realpath(last.parent)],
    'the last bare assignment wins',
  );
  const bare = await bareConfig('[core]\n\tbare = true\n');
  assert.deepEqual(changeRoots(bare.checkout), [await realpath(bare.checkout)], 'a bare main tree is skipped');
});

test('the worktree cap counts only entries that have a gitdir link', async () => {
  const r = await repo();
  const wt = await linkedWorktree(r, { branch: 'zz' });
  cleanups.push(wt.cleanup);
  for (let i = 0; i < 40; i += 1) {
    await mkdir(join(r.dir, '.git', 'worktrees', `a${String(i).padStart(2, '0')}`), { recursive: true });
  }
  assert.deepEqual(
    changeRoots(r.dir),
    [await realpath(r.dir), await realpath(wt.dir)],
    'thirty-two stray entries do not hide the only linked checkout',
  );
});

test('a config over the metadata limit fails open instead of parsing a truncated value', async () => {
  const config = `${'#'.repeat(73020)}\n[core]\n\tbare = true\n`;
  const fixture = await bareConfig(config);
  assert.throws(
    () => changeRoots(fixture.checkout),
    isStopError,
    'the bare assignment is past the boundary and must not be dropped',
  );
});

test('a FIFO in git metadata throws StopError instead of hanging', async (t) => {
  const r = await repo();
  const wt = await linkedWorktree(r);
  const commondir = join(r.dir, '.git', 'worktrees', 'wt', 'commondir');
  // Unlink the FIFO before git runs, or `git worktree remove` in the cleanup would block on it too.
  cleanups.push(async () => {
    await rm(commondir, { force: true });
    await wt.cleanup();
  });
  await rm(commondir, { force: true });
  try {
    execFileSync('mkfifo', [commondir]);
  } catch {
    t.skip('mkfifo is not available');
    return;
  }
  assert.throws(() => changeRoots(wt.dir), isStopError, 'an unreadable commondir');

  const other = await repo();
  const config = join(other.dir, '.git', 'config');
  await rm(config, { force: true });
  execFileSync('mkfifo', [config]);
  assert.throws(() => changeRoots(other.dir), isStopError, 'an unreadable repository config');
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
  assert.throws(() => finalizePending(changeRoots(r.dir), ['add-x']), isStopError);
});

test('a FIFO apply receipt is unreadable, not an empty receipt', async (t) => {
  const r = await repo();
  await mkdir(join(r.dir, changePath('add-x')), { recursive: true });
  try {
    execFileSync('mkfifo', [join(r.dir, changePath('add-x', 'apply.md'))]);
  } catch {
    t.skip('mkfifo is not available');
    return;
  }
  assert.throws(() => finalizePending(changeRoots(r.dir), ['add-x']), isStopError);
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
