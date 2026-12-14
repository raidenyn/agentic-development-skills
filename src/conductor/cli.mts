import { randomBytes } from 'node:crypto';
import { access, chmod, mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { commandCaller } from './lib/github.mts';
import type { CliDeps } from './lib/conductor.types.mts';
import { check, install, remove, startPayload, workflowsDir } from './lib/install.mts';
import { startRun, t3Home } from './lib/server.mts';
import { secretPath } from './lib/webhook.mts';

const USAGE =
  'usage: cli.mjs install|check|remove [--dir <d>] | secret [--stdin] [--replace] | start --board <url> --issue <owner/name#n> --project <folder>';
const RESTART = 'If a run does not use the new code, restart the T3 server.';
const GH_TIMEOUT_MS = 60_000;
const T3_TIMEOUT_MS = 30_000;
/** The shortest value `secret --stdin` stores, as the spec's "at least 32 characters" says. */
const SECRET_MIN = 32;

/** The parsed command line: `--dir <d>` and the other string options, and the flags. */
type Values = Record<string, string | boolean | undefined>;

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

async function runStart(values: Values, deps: CliDeps): Promise<number> {
  const { board, issue, project } = values;
  if (typeof board !== 'string' || typeof issue !== 'string' || typeof project !== 'string') {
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

/** Whether the path exists; any other answer of `stat` is a failure to write over the file and is not an existence. */
async function fileExists(path: string, deps: CliDeps): Promise<boolean> {
  return deps.stat(path).then(
    () => true,
    () => false,
  );
}

/** The secret to store: 32 random bytes as hex, or the value the owner pipes in; null when the value is too short. */
async function secretValue(values: Values, deps: CliDeps): Promise<string | null> {
  if (values.stdin !== true) return deps.random().toString('hex');
  const value = (await deps.stdin()).trim();
  if (value.length < SECRET_MIN) {
    deps.err(`the secret from standard input is shorter than ${SECRET_MIN} characters`);
    return null;
  }
  return value;
}

/** `secret`: writes the webhook secret with mode 0600 and prints none of it; an existing file needs `--replace`. */
async function runSecret(values: Values, deps: CliDeps): Promise<number> {
  const path = secretPath(t3Home(deps.env, deps.home));
  if ((await fileExists(path, deps)) && values.replace !== true) {
    deps.err(`${path} already exists; use --replace to replace it`);
    return 1;
  }
  const secret = await secretValue(values, deps);
  if (secret === null) return 1;
  await deps.writeFile(path, secret, { mode: 0o600 });
  deps.out(`wrote ${path}`);
  return 0;
}

async function dispatch(command: string | undefined, values: Values, deps: CliDeps) {
  if (command === 'start') return runStart(values, deps);
  if (command === 'secret') return runSecret(values, deps);
  if (command !== 'install' && command !== 'check' && command !== 'remove') {
    deps.err(USAGE);
    return 2;
  }
  const dir = typeof values.dir === 'string' ? values.dir : workflowsDir(deps.env, deps.home);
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
  stdin: { type: 'boolean' },
  replace: { type: 'boolean' },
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

/** The whole of standard input, read to its end; the terminal does not echo a secret the owner pipes in. */
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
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
    writeFile: async (path, data, opts) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, data, opts);
      // `mode` applies only to a new file, so a replaced secret gets its mode back as well.
      await chmod(path, 0o600);
    },
    stat: async (path) => {
      const file = await stat(path);
      return { isFile: file.isFile(), uid: file.uid, mode: file.mode };
    },
    now: () => new Date(),
    random: () => randomBytes(32),
    stdin: readStdin,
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
