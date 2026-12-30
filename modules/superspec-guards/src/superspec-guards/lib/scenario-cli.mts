// `cli.mjs scenarios [--base REF]`: the tests changed since the base whose scenario is as before.
import { execFile } from 'node:child_process';
import type { Io } from '../../../../rule-engine/api/lib/plugin-cli.types.mts';
import { unmatchedScenarios } from './scenario-check.mts';
import type { GitRun } from './scenario-check.types.mts';

const MAX_BYTES = 64 * 1024 * 1024;
const USAGE = 'usage: node cli.mjs scenarios [--base REF] [--repo DIR]';

const execGit =
  (cwd: string): GitRun =>
  (args) =>
    new Promise((resolve) => {
      execFile('git', args, { cwd, maxBuffer: MAX_BYTES, encoding: 'utf8' }, (error, stdout) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : null;
        resolve({ code, stdout, truncated: false });
      });
    });

function baseOf(rest: string[]): string | null | undefined {
  if (rest.length === 0) return undefined;
  const [flag, ref] = rest;
  return rest.length === 2 && flag === '--base' && !ref!.startsWith('-') ? ref! : null;
}

/** Prints one line per scenario and exits 0 also when there are some: whether one still holds is a judgement. */
export async function scenariosCommand(rest: string[], repoRoot: string, io: Io): Promise<number> {
  const base = baseOf(rest);
  if (base === null) return io.fail([USAGE]);
  const found = await unmatchedScenarios({
    root: repoRoot,
    git: execGit(repoRoot),
    ...(base === undefined ? {} : { base }),
  });
  if (found.length === 0)
    return io.ok(['superspec-guards: every changed test that names a scenario has a changed scenario']);
  return io.ok(
    found.map(({ scenarios, paths }) => {
      const names = scenarios.map(({ capability, name }) => `${capability}: ${name}`).join(' | ');
      return `${names} (${paths.join(', ')})`;
    }),
  );
}
