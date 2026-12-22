import { CommandError, decodeJson, fail } from './github.mts';
import { threadShow, threadsTitled } from './server.mts';
import { parseWorktrees } from './worktrees.mts';
import type { Deps, LaunchResult, LocalBranch, ThreadLaunch } from './conductor.types.mts';

/** `t3 thread start` makes a worktree before it answers. */
const START_TIMEOUT_MS = 120_000;

/** Whether the project has a local branch of this name, and the worktree that has it checked out. */
export async function localBranch(deps: Deps, project: string, branch: string): Promise<LocalBranch> {
  const ref = await deps.git(['-C', project, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
  if (ref.code !== 0 && ref.code !== 1) fail('git show-ref', ref);
  const listed = await deps.git(['-C', project, 'worktree', 'list', '--porcelain']);
  if (listed.code !== 0) fail('git worktree list', listed);
  const worktree = parseWorktrees(listed.stdout).find((tree) => tree.branch === branch)?.path ?? null;
  return { exists: ref.code === 0 || worktree !== null, worktree };
}

/** Why no thread can be opened on `branch`: T3 refuses a branch that exists locally. Null when it can. */
export function leftBranchReason(branch: string, found: LocalBranch): string | null {
  if (!found.exists) return null;
  const where = found.worktree === null ? '' : `, in the worktree ${found.worktree}`;
  return `the branch ${branch} exists on this machine already${where}`;
}

/** Why the thread is not the one the launch asked for; null when it is. */
async function mismatch(deps: Deps, launch: ThreadLaunch, id: string): Promise<string | null> {
  const thread = await threadShow(deps.t3, id);
  if (thread.archived) return `the thread ${id} is archived`;
  if (thread.title !== launch.launchKey) return `the thread ${id} is titled ${thread.title}, not ${launch.launchKey}`;
  if (thread.branch === launch.branch) return null;
  return `the thread ${id} titled ${launch.launchKey} is on ${thread.branch ?? 'no branch'}, not ${launch.branch}`;
}

async function startThread(deps: Deps, launch: ThreadLaunch): Promise<string> {
  const name = 't3 thread start';
  const { instanceId, model, options } = launch.model.configure;
  const args = ['thread', 'start', '--provider', instanceId, '--model', model];
  for (const [id, value] of Object.entries(options)) args.push('--option', `${id}=${value}`);
  args.push('--worktree', `origin/${launch.branch}`, '--branch', launch.branch);
  args.push('--title', launch.launchKey, '--json', launch.project, '-');
  const r = await deps.t3(args, { input: launch.message, timeoutMs: START_TIMEOUT_MS });
  if (r.timedOut) throw new CommandError(`${name} did not answer in time`);
  const id = (decodeJson(name, r) as { threadId?: unknown } | null)?.threadId;
  if (typeof id !== 'string' || id === '') throw new CommandError(`${name}: no thread id`);
  return id;
}

async function findOrStart(deps: Deps, launch: ThreadLaunch): Promise<LaunchResult> {
  const { project, branch, launchKey } = launch;
  const found = await threadsTitled(deps.t3, project, launchKey);
  if (found.length > 1) {
    return { ok: false, reason: `${found.length} threads are titled ${launchKey}: ${found.join(', ')}` };
  }
  const opened = found.length === 0;
  if (opened) {
    const left = leftBranchReason(branch, await localBranch(deps, project, branch));
    if (left !== null) return { ok: false, reason: left };
    const fetched = await deps.git(['-C', project, 'fetch', 'origin', branch]);
    if (fetched.code !== 0) fail('git fetch', fetched);
  }
  const thread = found[0] ?? (await startThread(deps, launch));
  const wrong = await mismatch(deps, launch, thread);
  return wrong === null ? { ok: true, thread, opened } : { ok: false, reason: wrong };
}

/**
 * The visible thread of one attempt: the live thread titled with the launch key on the claimed branch, or a new one.
 * Every doubt and every failed call refuses, so no second thread is opened.
 */
export async function openThread(deps: Deps, launch: ThreadLaunch): Promise<LaunchResult> {
  try {
    return await findOrStart(deps, launch);
  } catch (error) {
    if (error instanceof CommandError) return { ok: false, reason: error.message };
    throw error;
  }
}
