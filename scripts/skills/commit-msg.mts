// The `check-commit-msg` compatibility layer (design D8): the rule itself lives in the copied
// commits validator at `.agents/harness/commits/cli.mjs`, so this module only keeps today's CLI
// contract. The copy is resolved from this file's own location with no git call, loaded lazily by
// that one subcommand, and a missing copy is a named error rather than a crash. The copy ends each
// output line with a newline and console adds its own, so `err` drops the one it was given.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { realRun } from './git.mts';
import type { Run } from './git.types.mts';

const COPY = resolve(import.meta.dirname, '../../.agents/harness/commits/cli.mjs');
// The copy is an installed release that changes only with a pin, so a missing one is restored from git.
const MISSING_COPY =
  'error: .agents/harness/commits/cli.mjs is missing; restore .agents/harness from a commit that has it';

/** The copied validator's one export this wrapper needs (design D8). */
interface CommitsCli {
  main(argv: string[], io: { out(s: string): unknown; err(s: string): unknown; run: Run }): Promise<number>;
}

/** The copied validator, or null when the copy is not installed. */
async function loadCopy(copy: string): Promise<CommitsCli | null> {
  if (!existsSync(copy)) return null;
  return (await import(pathToFileURL(copy).href)) as CommitsCli;
}

/** Runs check-commit-msg; exactly one of path and text must be given. `copy` is the validator to load. */
export async function checkCommitMsgCli(
  path: string | undefined,
  text: string | undefined,
  run: Run = realRun,
  copy: string = COPY,
): Promise<number> {
  if ((path === undefined) === (text === undefined)) {
    console.error('error: pass exactly one of PATH or --text');
    return 1;
  }
  const cli = await loadCopy(copy);
  if (cli === null) {
    console.error(MISSING_COPY);
    return 1;
  }
  const argv = text !== undefined ? ['lint', '--title', text] : ['lint', '--file', path as string];
  return cli.main(argv, {
    out: (s) => console.log(s.replace(/\n$/, '')),
    err: (s) => console.error(s.replace(/\n$/, '')),
    run,
  });
}
