import type { Worktree } from './conductor.types.mts';

/** The worktrees of `git worktree list --porcelain`; a detached worktree has no branch. */
export function parseWorktrees(text: string): Worktree[] {
  const list: Worktree[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const current = list[list.length - 1];
    if (line.startsWith('worktree ')) list.push({ path: line.slice(9), head: '', branch: null });
    else if (current !== undefined && line.startsWith('HEAD ')) current.head = line.slice(5);
    else if (current !== undefined && line.startsWith('branch '))
      current.branch = line.slice(7).replace(/^refs\/heads\//, '');
  }
  return list;
}

export const samePath = (a: string, b: string): boolean => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
