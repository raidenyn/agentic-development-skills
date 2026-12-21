// The file-system git lookup the unit preload installs: walks up from a folder to the nearest one
// with a `.git` directory. No git runs. Unit fixtures create `<dir>/.git/` with mkdir; a linked
// worktree (its `.git` is a file) is integration territory.
import { realpathSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { GitLookup } from '../../modules/hook-runtime/api/lib/state.mts';

function findRoot(dir: string): string | null {
  let current = dir;
  for (;;) {
    const dotGit = join(current, '.git');
    try {
      if (statSync(dotGit).isDirectory()) return current;
    } catch {}
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

const rootOf = (dir: string): string => {
  const top = findRoot(dir);
  if (top === null) throw new Error(`not a git repository: ${dir}`);
  return top;
};

export function fsGitLookup(): GitLookup {
  return {
    gitDir: (dir) => realpathSync(join(rootOf(dir), '.git')),
    gitCommonDir: (dir) => realpathSync(join(rootOf(dir), '.git')),
    showToplevel: (dir) => {
      const top = findRoot(dir);
      return top === null ? null : realpathSync(top);
    },
    isWorkTree: (dir) => findRoot(dir) !== null,
  };
}
