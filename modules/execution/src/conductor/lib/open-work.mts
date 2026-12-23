import type { Deps, Need } from './conductor.types.mts';

const MARK = 'agent-harness/conductor-run.json';
const PHASES = new Set(['plan', 'implement']);

/** What the tick reads of a worktree and its run mark. */
type Reads = Pick<Deps, 'git' | 'readFile'>;

/** The worktree's git folder and checked-out commit, or null when git cannot name them. */
async function checkoutOf(deps: Reads, worktree: string): Promise<{ gitDir: string; commit: string } | null> {
  const r = await deps.git(['-C', worktree, 'rev-parse', '--absolute-git-dir', 'HEAD']);
  const [gitDir = '', commit = ''] = r.stdout.split('\n');
  return r.code === 0 && gitDir !== '' && commit !== '' ? { gitDir, commit } : null;
}

/** The mark of this launch key that does not wait, or null; a mark without `handoff` is damaged. */
async function markOf(deps: Reads, gitDir: string, launchKey: string): Promise<Record<string, unknown> | null> {
  const mark: unknown = JSON.parse(await deps.readFile(`${gitDir}/${MARK}`));
  if (typeof mark !== 'object' || mark === null || Array.isArray(mark)) return null;
  const read = mark as Record<string, unknown>;
  const own = read.launchKey === launchKey && Object.hasOwn(read, 'handoff');
  return own && read.handoff !== 'waiting' ? read : null;
}

async function merging(deps: Reads, worktree: string): Promise<boolean> {
  return (await deps.git(['-C', worktree, 'rev-parse', '--quiet', '--verify', 'MERGE_HEAD'])).code === 0;
}

/** The open work of a mark: an unfinished merge first, then a phase that was never handed off. */
async function workOf(deps: Reads, worktree: string, mark: Record<string, unknown>, commit: string) {
  if (await merging(deps, worktree)) {
    return {
      key: `merge:${commit}`,
      text: 'your turn ended with an unfinished merge in the worktree: finish or abort it, then go on',
    };
  }
  if (mark.handoff !== null) return null;
  const phase = typeof mark.phase === 'string' && PHASES.has(mark.phase) ? ` in phase \`${mark.phase}\`` : '';
  const text = `your turn ended${phase} with no hand-off in the run mark: go on with the phase, or record the hand-off as task-run says`;
  return { key: `phase:${commit}`, text };
}

/**
 * What the worktree of a thread shows is still open, or null. It reads only; a thread without a worktree, a worktree or
 * mark that cannot be read and a mark of another launch key are no open work.
 */
export async function openWork(deps: Reads, worktree: string | null, launchKey: string): Promise<Need | null> {
  if (worktree === null) return null;
  try {
    const checkout = await checkoutOf(deps, worktree);
    if (checkout === null) return null;
    const mark = await markOf(deps, checkout.gitDir, launchKey);
    return mark === null ? null : await workOf(deps, worktree, mark, checkout.commit);
  } catch {
    return null;
  }
}
