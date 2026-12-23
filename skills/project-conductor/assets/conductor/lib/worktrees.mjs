// Generated from modules/execution/src/conductor/lib/worktrees.mts by scripts/build.mts. Do not edit.
/** The worktrees of `git worktree list --porcelain`; a detached worktree has no branch. */
export function parseWorktrees(text) {
  const list = [];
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

export const samePath = (a, b) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
