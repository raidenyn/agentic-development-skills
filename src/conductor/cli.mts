import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { commandCaller } from './lib/github.mts';
import type { CliDeps } from './lib/conductor.types.mts';
import { check, install, remove, startPayload, workflowsDir } from './lib/install.mts';
import { startRun } from './lib/server.mts';

const USAGE =
  'usage: cli.mjs install|check|remove [--dir <d>] | start --board <url> --issue <owner/name#n> --project <folder>';
const RESTART = 'If a run does not use the new code, restart the T3 server.';
const GH_TIMEOUT_MS = 60_000;
const T3_TIMEOUT_MS = 30_000;

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

async function runInstall(dir: string, deps: CliDeps): Promise<number> {
  const upgrade = await exists(join(dir, 'project-conductor', 'install.json'));
  const { written } = await install(dir, deps.source, deps.t3);
  deps.out(`installed ${written.length} files`);
  if (upgrade) deps.out(RESTART);
  return 0;
}

async function runCheck(dir: string, deps: CliDeps): Promise<number> {
  const { missing, differing, extra } = await check(dir, deps.source);
  for (const f of missing) deps.out(`missing ${f}`);
  for (const f of differing) deps.out(`differing ${f}`);
  for (const f of extra) deps.out(`extra ${f}`);
  return missing.length + differing.length + extra.length === 0 ? 0 : 1;
}

async function runStart(values: Record<string, string | undefined>, deps: CliDeps): Promise<number> {
  const { board, issue, project } = values;
  if (board === undefined || issue === undefined || project === undefined) {
    deps.err(USAGE);
    return 2;
  }
  const payload = await startPayload(deps.gh, board, issue, project);
  if ('refused' in payload) {
    deps.err(payload.refused);
    return 1;
  }
  deps.out(await startRun(deps.t3, payload.input, payload.key));
  return 0;
}

async function dispatch(command: string | undefined, values: Record<string, string | undefined>, deps: CliDeps) {
  if (command === 'start') return runStart(values, deps);
  if (command !== 'install' && command !== 'check' && command !== 'remove') {
    deps.err(USAGE);
    return 2;
  }
  const dir = values.dir ?? workflowsDir(deps.env, deps.home);
  if (command === 'install') return runInstall(dir, deps);
  if (command === 'check') return runCheck(dir, deps);
  await remove(dir, deps.t3);
  deps.out('removed');
  return 0;
}

const OPTIONS = {
  dir: { type: 'string' },
  board: { type: 'string' },
  issue: { type: 'string' },
  project: { type: 'string' },
} as const;

function parse(argv: string[]) {
  try {
    return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch {
    return null;
  }
}

export async function main(argv: string[], deps: CliDeps): Promise<number> {
  try {
    const parsed = parse(argv);
    if (parsed === null) {
      deps.err(USAGE);
      return 2;
    }
    const { positionals, values } = parsed;
    return await dispatch(positionals[0], values, deps);
  } catch (e) {
    deps.err(e instanceof Error ? e.message : String(e));
    return 1;
  }
}

// Resolved from the built cli.mjs in skills/project-conductor/assets/conductor/.
function realCliDeps(): CliDeps {
  return {
    gh: commandCaller('gh', GH_TIMEOUT_MS),
    t3: commandCaller('t3', T3_TIMEOUT_MS),
    env: process.env,
    home: homedir(),
    source: {
      modulesDir: fileURLToPath(new URL('./', import.meta.url)),
      templatesDir: fileURLToPath(new URL('../../templates/', import.meta.url)),
    },
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
  };
}

const isScript = (() => {
  try {
    return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1]!)).href;
  } catch {
    return false;
  }
})();

if (isScript) process.exitCode = await main(process.argv.slice(2), realCliDeps());
