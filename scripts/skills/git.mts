// The real command runner behind the injectable Run type. Unit tests never call it: the preload
// blocks child_process, and every runner-backed function takes a fake Run instead.
import { spawnSync } from 'node:child_process';

import type { Run } from './git.types.mts';

/** Runs a command with spawnSync, as a git subprocess would. */
export const realRun: Run = (cmd, args, opts) => {
  const result = spawnSync(cmd, args, { cwd: opts.cwd, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error };
};
