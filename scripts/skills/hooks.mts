// The install-hooks command, a port of Python's install_hooks, install_hooks_cli and git_toplevel.
// Every git call goes through the injectable Run so unit tests use fakes and never start git.
import { realRun } from './git.mts';
import type { Run } from './git.types.mts';

export const NOT_A_CHECKOUT = 'not a git checkout (or git not found)';

/** Returns the working-tree root containing cwd, or null outside a checkout. */
export function gitToplevel(cwd: string, run: Run = realRun): string | null {
  const result = run('git', ['rev-parse', '--show-toplevel'], { cwd });
  if (result.error || result.status !== 0) return null;
  const root = result.stdout.trim();
  return root === '' ? null : root;
}

/** Points repo's core.hooksPath at .githooks, refusing another value. */
export function installHooks(repo: string, force: boolean, run: Run = realRun): number {
  const current = run('git', ['config', '--get', 'core.hooksPath'], { cwd: repo });
  // `--get` exits 1 when the key is absent; anything else is a git error.
  if (current.error || (current.status !== 0 && current.status !== 1)) {
    console.error(NOT_A_CHECKOUT);
    return 1;
  }
  const value = current.status === 0 ? current.stdout.trim() : '';
  if (value === '.githooks') {
    console.log('core.hooksPath already .githooks');
    return 0;
  }
  if (value !== '' && !force) {
    console.error(`core.hooksPath is '${value}'; refusing to replace it (use --force)`);
    return 1;
  }
  const written = run('git', ['config', 'core.hooksPath', '.githooks'], { cwd: repo });
  if (written.error || written.status !== 0) {
    console.error(NOT_A_CHECKOUT);
    return 1;
  }
  console.log('core.hooksPath set to .githooks');
  return 0;
}

/** Runs install-hooks against the checkout that contains the current directory. */
export function installHooksCli(force: boolean, run: Run = realRun): number {
  const root = gitToplevel(process.cwd(), run);
  if (root === null) {
    console.error(NOT_A_CHECKOUT);
    return 1;
  }
  return installHooks(root, force, run);
}
