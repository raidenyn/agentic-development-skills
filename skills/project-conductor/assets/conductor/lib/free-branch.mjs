// Generated from modules/execution/src/conductor/lib/free-branch.mts by scripts/build.mts. Do not edit.
import { fail } from './github.mjs';
import { localBranch } from './launch.mjs';
import { markTried } from './states.mjs';
import { parseWorktrees, samePath } from './worktrees.mjs';

/** The branch a restart frees on this machine. */

/** What of the branch is on this machine. */

async function git(deps, folder, ...args) {
  const r = await deps.git(['-C', folder, ...args]);
  if (r.code !== 0) fail(`git ${args[0]}`, r);
  return r.stdout;
}

/** Whether every commit of the local branch is in the remote branch `into`, which is fetched first. */
async function onRemote(deps, project, branch, into) {
  await git(deps, project, 'fetch', 'origin', into);
  const r = await deps.git(['-C', project, 'merge-base', '--is-ancestor', branch, `origin/${into}`]);
  if (r.code !== 0 && r.code !== 1) fail('git merge-base', r);
  return r.code === 0;
}

/** Why the worktree may not be touched, or null: it is the project's own or it holds uncommitted changes. */
async function worktreeReason(deps, project, path) {
  // The first worktree git lists is the main checkout, also when the project folder is another one.
  const main = parseWorktrees(await git(deps, project, 'worktree', 'list', '--porcelain'))[0]?.path ?? project;
  if (samePath(path, project) || samePath(path, main)) {
    return `the branch is checked out in the project's own checkout ${path}: switch that folder to another branch`;
  }
  const changes = await git(deps, path, 'status', '--porcelain');
  return changes.trim() === '' ? null : `the worktree ${path} holds uncommitted changes: push them or remove them`;
}

/** What has to go before a thread can be opened on the branch. It throws when anything would be lost. */
export async function readLocal(deps, input) {
  const { project, branch, defaultBranch, pushed, item } = input;
  const found = await localBranch(deps, project, branch);
  if (!found.exists) return { worktree: null, branchLocal: false };
  const { worktree } = found;
  const reason = worktree === null ? null : await worktreeReason(deps, project, worktree);
  if (reason !== null) throw new Error(reason);
  const safe =
    (pushed && (await onRemote(deps, project, branch, branch))) ||
    (item && (await onRemote(deps, project, branch, defaultBranch)));
  if (!safe) {
    const head = (await git(deps, project, 'rev-parse', '--verify', `refs/heads/${branch}`)).trim();
    const where = worktree === null ? '' : ` in the worktree ${worktree}`;
    throw new Error(`the local branch ${branch}${where} is at ${head}, which is not on the remote branch: push it`);
  }
  return { worktree: worktree === null ? null : { path: worktree, keep: item }, branchLocal: true };
}

/** What the store entry of an item calls the worktree an item run leaves. */
const KEPT = 'worktree ';

/** The worktree the newest earlier attempt of an item run left, from what the item's store entry says was tried. */
export function keptWorktree(tried) {
  return tried.findLast((what) => what.startsWith(KEPT))?.slice(KEPT.length) ?? null;
}

/** Frees the branch, on facts read again: the worktree goes, or is detached and recorded, then the local branch. */
export async function freeBranch(deps, store, key, input) {
  const { worktree, branchLocal } = await readLocal(deps, input);
  if (worktree?.keep === true) {
    await markTried(store, key, `${KEPT}${worktree.path}`);
    await git(deps, worktree.path, 'checkout', '--detach');
  } else if (worktree !== null) {
    await git(deps, input.project, 'worktree', 'remove', worktree.path);
  }
  if (branchLocal) await git(deps, input.project, 'branch', '-D', input.branch);
}
