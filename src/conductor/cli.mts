import { randomBytes } from 'node:crypto';
import { access, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { commandCaller } from './lib/github.mts';
import type { CliDeps } from './lib/conductor.types.mts';
import { check, install, recordKeeper, remove, startPayload, workflowsDir } from './lib/install.mts';
import { runView, startRun, TICK_WORKFLOW, t3Home } from './lib/server.mts';
import { handTickKey, restartLine } from './tick.mts';
import type { BoardResult, RestartReport } from './lib/conductor.types.mts';
import { secretPath } from './lib/webhook.mts';

const USAGE =
  'usage: cli.mjs install [--project <folder>] | check | remove [--dir <d>] | secret [--stdin] [--replace] | start --board <url> --issue <owner/name#n> --project <folder> | restart --board <url> <owner/name#n> attempt <n>';
const RESTART = 'If a run does not use the new code, restart the T3 server.';
const GH_TIMEOUT_MS = 60_000;
const T3_TIMEOUT_MS = 30_000;
/** The shortest value `secret --stdin` stores, as the spec's "at least 32 characters" says. */
const SECRET_MIN = 32;
/** How long `restart` waits outside any lock for the restart to finish: ten one-minute polls. */
const RESTART_WAIT_MINUTES = 10;
const RESTART_POLL_MS = 60_000;
/** The statuses of a run that has ended. */
const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];

/** The parsed command line: `--dir <d>` and the other string options, and the flags. */
type Values = Record<string, string | boolean | undefined>;

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

/** Records the keeper folder `--project` names, verified; a folder that fails is refused before anything is said of it. */
async function recordProject(project: string, deps: CliDeps): Promise<number> {
  const kept = await recordKeeper(deps.t3, project);
  if (kept !== 'written') {
    deps.err(kept.refused);
    return 1;
  }
  deps.out(`keeper project: ${project}`);
  return 0;
}

async function runInstall(dir: string, deps: CliDeps, project: string | undefined): Promise<number> {
  const upgrade = await exists(join(dir, 'project-conductor', 'install.json'));
  const { written } = await install(dir, deps.source, deps.t3);
  deps.out(`installed ${written.length} files`);
  if (project !== undefined && (await recordProject(project, deps)) !== 0) return 1;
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

/** An issue written `<owner>/<name>#<n>`, as the restart command takes it. */
const ISSUE_REF = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#([1-9][0-9]*)$/;

/** The restart the command names: its repository, issue and attempt, or the reason it names none. */
function restartRequest(positionals: string[]): { repo: string; issue: number; attempt: number } | string {
  const ref = positionals[1] ?? '';
  const match = ISSUE_REF.exec(ref);
  if (match === null) return `the issue must be written owner/name#n, not ${ref}`;
  if (positionals[2] !== 'attempt') return 'the restart needs `attempt <n>` after the issue';
  const text = positionals[3] ?? '';
  const attempt = Number(text);
  if (!/^[1-9][0-9]*$/.test(text) || attempt < 2) {
    return `the attempt must be a whole number of 2 or more, not ${text}`;
  }
  return { repo: match[1]!, issue: Number(match[2]), attempt };
}

/** A run id in a `workflow start` answer: its last word. */
function runIdOf(stdout: string): string {
  return stdout.trim().split(/\s+/).at(-1) ?? '';
}

/** What one read of a started run says: still going, ended (with its status and results), or asking the owner. */
type RunWait =
  | { kind: 'running' }
  | { kind: 'ended'; status: string; results: BoardResult[] | null }
  | { kind: 'asked' };

/** One read of a run as `restart` waits on it. */
async function runWait(deps: CliDeps, runId: string): Promise<RunWait> {
  let view: Awaited<ReturnType<typeof runView>>;
  try {
    view = await runView(deps.t3, runId);
  } catch {
    return { kind: 'running' };
  }
  if (!ENDED.includes(view.status)) {
    // A run that waits for its board's pool carries `queue <pool>`; a run with no detail has just started. Only a
    // wait with another detail is the run asking the owner, which ends this command's wait.
    const detail = view.detail ?? '';
    return view.status === 'waiting' && detail !== '' && !detail.startsWith('queue ')
      ? { kind: 'asked' }
      : { kind: 'running' };
  }
  return {
    kind: 'ended',
    status: view.status,
    results: Array.isArray(view.result) ? (view.result as BoardResult[]) : null,
  };
}

/** The restart report of a tick's results for the requested item, or null when it names no restart of it. */
function reportOfResults(
  results: BoardResult[] | null,
  request: { repo: string; issue: number; attempt: number },
): RestartReport | null {
  const found = (results ?? []).map((result) => result.restart).find((report) => report !== undefined);
  if (found === undefined) return null;
  const named = found.issue.toLowerCase() === `${request.repo}#${request.issue}`.toLowerCase();
  return named && found.attempt === request.attempt ? found : null;
}

/** The command that makes this restart again, as the reports print it. */
function commandOf(board: string, request: { repo: string; issue: number; attempt: number }): string {
  return `cli.mjs restart --board ${board} ${request.repo}#${request.issue} attempt ${request.attempt}`;
}

/** The pending report: the run that still finishes the restart, and the command that makes it again. */
function pendingLine(board: string, request: { repo: string; issue: number; attempt: number }, runId: string): string {
  return `restart ${request.repo}#${request.issue} attempt ${request.attempt}: pending, the run ${runId} has not finished; ${commandOf(board, request)}`;
}

/** The final report of a restart, or the line that says the tick reported nothing for the item. */
function finalLine(
  board: string,
  request: { repo: string; issue: number; attempt: number },
  report: RestartReport | null,
): string {
  if (report !== null) return restartLine(report);
  return `restart ${request.repo}#${request.issue} attempt ${request.attempt}: the tick reports nothing for this item; ${commandOf(board, request)}`;
}

/** The line of a run that ended or finished after a pending report: the run and what became of it. */
function endedLine(
  board: string,
  request: { repo: string; issue: number; attempt: number },
  runId: string,
  state: string,
): string {
  return `restart ${request.repo}#${request.issue} attempt ${request.attempt}: the restart run ${runId} ${state}; ${commandOf(board, request)}`;
}

/** Whether step 14's decision for the restart comment is recorded in the tick's `restart/<comment>` entry. */
async function decisionRecorded(deps: CliDeps, comment: number): Promise<boolean> {
  const key = `project-conductor/restart/${comment}`;
  try {
    const r = await deps.t3(['workflow', 'store', 'list', key, '--json']);
    if (r.code !== 0) return false;
    const body: unknown = JSON.parse(r.stdout);
    return Array.isArray(body) && body.some((entry: any) => String(entry?.key ?? '') === key);
  } catch {
    return false;
  }
}

/** What waiting for a replacement run came to: it ended, it asked, step 14's decision is recorded, or the time ran out. */
type RestartWait = { end: 'ended' | 'asked' | 'decided' | 'timeout'; status?: string };

/** Waits for a replacement run up to ten minutes: its end, step 14's decision, an asking run, or the deadline. */
async function waitRestart(deps: CliDeps, runId: string, comment: number | undefined): Promise<RestartWait> {
  for (let minute = 0; minute <= RESTART_WAIT_MINUTES; minute++) {
    if (comment !== undefined && (await decisionRecorded(deps, comment))) return { end: 'decided' };
    const wait = await runWait(deps, runId);
    if (wait.kind === 'ended') return { end: 'ended', status: wait.status };
    if (wait.kind === 'asked') return { end: 'asked' };
    if (minute < RESTART_WAIT_MINUTES) await deps.sleep(RESTART_POLL_MS);
  }
  return { end: 'timeout' };
}

/**
 * Waits for one started run up to the restart deadline: its final results, or null when it asked, ended without a
 * readable result, or the ten minutes passed.
 */
async function waitRun(deps: CliDeps, runId: string): Promise<RunWait> {
  for (let minute = 0; minute <= RESTART_WAIT_MINUTES; minute++) {
    const wait = await runWait(deps, runId);
    // A run that ended, or one that waits for an answer, ends the wait; asking is reported as pending by the caller.
    if (wait.kind === 'ended' || wait.kind === 'asked') return wait;
    if (minute < RESTART_WAIT_MINUTES) await deps.sleep(RESTART_POLL_MS);
  }
  return { kind: 'running' };
}

/**
 * `restart`: a tick for the board with the owner's restart request as its hint, under a fresh hand key. The tick makes
 * the restart's writes inside the board's lock; this command waits, outside any lock, up to ten minutes for the tick's
 * final restart report and prints it, or a report marked pending that names the run.
 */
async function runRestart(values: Values, positionals: string[], deps: CliDeps): Promise<number> {
  const board = values.board;
  if (typeof board !== 'string') {
    deps.err(USAGE);
    return 2;
  }
  const request = restartRequest(positionals);
  if (typeof request === 'string') {
    deps.err(request);
    return 1;
  }
  const payload = { manual: true, board, restart: request };
  const key = handTickKey(board, deps.now(), deps.random().toString('hex'));
  const r = await deps.t3(['workflow', 'start', TICK_WORKFLOW, '--input', JSON.stringify(payload), '--key', key]);
  if (r.code !== 0) {
    deps.err(`the tick could not be started: ${r.stderr.trim() || `exit ${r.code}`}`);
    return 1;
  }
  const runId = runIdOf(r.stdout);
  if (runId === '') {
    deps.out(r.stdout.trim());
    return 0;
  }
  const tick = await waitRun(deps, runId);
  if (tick.kind !== 'ended' || tick.results === null) {
    deps.out(pendingLine(board, request, runId));
    return 0;
  }
  deps.out(await restartReport(deps, board, request, reportOfResults(tick.results, request)));
  return 0;
}

/** The line `restart` prints for the tick's report: the report itself, the run's end, or the pending state. */
async function restartReport(
  deps: CliDeps,
  board: string,
  request: { repo: string; issue: number; attempt: number },
  report: RestartReport | null,
): Promise<string> {
  if (report === null) return finalLine(board, request, null);
  // Only a restart whose run finishes it waits further: a finish or a stop is already the final report.
  const target = report.outcome === 'restarted' || report.outcome === 'pending' ? report.runId : undefined;
  if (target === undefined) return restartLine(report);
  // The wait ends at the run's end or step 14's decision; anything else is pending, naming the run.
  const waited = await waitRestart(deps, target, report.comment);
  if (waited.end === 'ended' || waited.end === 'decided') {
    if (report.outcome === 'restarted') return restartLine(report);
    return endedLine(board, request, target, waited.end === 'decided' ? 'finished' : (waited.status ?? 'ended'));
  }
  return pendingLine(board, request, target);
}

/** The `code` of a file-system error, or null when the failure is not one. */
function errnoOf(error: unknown): string | null {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' ? code : null;
}

/** The message of a failure, for a line the owner reads. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What `secret` found at the secret's path: absent, there, or a failure that must not be read as either. */
type SecretState = 'present' | 'absent' | { error: string };

/** Whether the secret file is there; only `ENOENT` is absence, and another failure is reported, never written over. */
async function secretState(path: string, deps: CliDeps): Promise<SecretState> {
  try {
    await deps.stat(path);
    return 'present';
  } catch (error) {
    if (errnoOf(error) === 'ENOENT') return 'absent';
    return { error: messageOf(error) };
  }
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

/** A secret no file holds yet: one exclusive create with mode 0600, so a file that appeared meanwhile is not replaced. */
async function createSecret(path: string, secret: string, deps: CliDeps): Promise<number> {
  try {
    await deps.writeFile(path, secret, { mode: 0o600, exclusive: true });
  } catch (error) {
    if (errnoOf(error) === 'EEXIST') {
      deps.err(`${path} already exists; use --replace to replace it`);
      return 1;
    }
    deps.err(`the secret file cannot be written: ${messageOf(error)}`);
    return 1;
  }
  deps.out(`wrote ${path}`);
  return 0;
}

/**
 * A replaced secret: a fresh 0600 file renamed over the old one, so the secret never lands in a file whose mode is
 * still open to others, and a replacement that fails leaves the old file as it was. Only a temporary file this
 * invocation created is removed with the failure.
 */
async function replaceSecret(path: string, secret: string, deps: CliDeps): Promise<number> {
  const temp = `${path}.${deps.random().toString('hex')}.tmp`;
  let created = false;
  try {
    await deps.writeFile(temp, secret, { mode: 0o600, exclusive: true });
    created = true;
    await deps.rename(temp, path);
  } catch (error) {
    if (created) await deps.remove(temp).catch(() => null);
    deps.err(`the secret file cannot be replaced: ${messageOf(error)}`);
    return 1;
  }
  deps.out(`wrote ${path}`);
  return 0;
}

/** `secret`: writes the webhook secret with mode 0600 and prints none of it; an existing file needs `--replace`. */
async function runSecret(values: Values, deps: CliDeps): Promise<number> {
  const path = secretPath(t3Home(deps.env, deps.home));
  const state = await secretState(path, deps);
  if (typeof state === 'object') {
    deps.err(`the secret file cannot be checked: ${state.error}`);
    return 1;
  }
  const replace = values.replace === true;
  if (state === 'present' && !replace) {
    deps.err(`${path} already exists; use --replace to replace it`);
    return 1;
  }
  const secret = await secretValue(values, deps);
  if (secret === null) return 1;
  return replace ? replaceSecret(path, secret, deps) : createSecret(path, secret, deps);
}

async function dispatch(command: string | undefined, values: Values, positionals: string[], deps: CliDeps) {
  if (command === 'start') return runStart(values, deps);
  if (command === 'restart') return runRestart(values, positionals, deps);
  if (command === 'secret') return runSecret(values, deps);
  if (command !== 'install' && command !== 'check' && command !== 'remove') {
    deps.err(USAGE);
    return 2;
  }
  const dir = typeof values.dir === 'string' ? values.dir : workflowsDir(deps.env, deps.home);
  if (command === 'install')
    return runInstall(dir, deps, typeof values.project === 'string' ? values.project : undefined);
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
    return await dispatch(positionals[0], values, positionals, deps);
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
      // Mode 0600 is the file's from its creation, so a replaced secret is never briefly open to others.
      await writeFile(path, data, { mode: opts.mode, flag: opts.exclusive === true ? 'wx' : 'w' });
    },
    rename: (from, to) => rename(from, to),
    remove: (path) => rm(path, { force: true }),
    stat: async (path) => {
      const file = await stat(path);
      return { isFile: file.isFile(), uid: file.uid, mode: file.mode };
    },
    now: () => new Date(),
    random: () => randomBytes(32),
    stdin: readStdin,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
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
