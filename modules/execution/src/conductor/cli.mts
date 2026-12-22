import { randomBytes } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { commandCaller, decodeJson } from './lib/github.mts';
import type { CliDeps, Deps } from './lib/conductor.types.mts';
import { check, install, keeperEntry, recordKeeper, refusal, remove, workflowsDir } from './lib/install.mts';
import { folderIsProject } from './lib/keeper.mts';
import { hookReportText, registerHook } from './lib/hooks.mts';
import { CLOSE_TITLE } from './lib/owner.mts';
import { runView, SMOKE_WORKFLOW, TICK_WORKFLOW, t3Home } from './lib/server.mts';
import { canonicalBoard } from './lib/run-key.mts';
import { recordKey } from './lib/run-record.mts';
import { commandStore } from './lib/store.mts';
import {
  controlCheck,
  openQuestion,
  readStatus,
  redactHookUrls,
  statusText,
  tickResults,
  tickText,
} from './lib/status.mts';
import { checkTriggers, triggerText } from './lib/triggers.mts';
import { handTickKey, restartLine } from './tick.mts';
import type { BoardResult, RestartReport } from './lib/conductor.types.mts';
import { openSecretFile, secretPath } from './lib/webhook.mts';

const USAGE =
  'usage: cli.mjs install [--project <folder>] | check | remove [--dir <d>] | secret [--stdin] [--replace] | register-hook --board <url> <owner/name> --origin <url> [--replace-hook <id>] [--confirmed] | status --board <url> [--check-triggers [--repair | --read-only]] | tick --board <url> | smoke --board <url> | start --board <url> --issue <owner/name#n> | answer <run id> [--choice <name> | --take-over] | cancel <run id> | resume <run id> | restart --board <url> <owner/name#n> attempt <n>';
const RESTART = 'If a run does not use the new code, restart the T3 server.';
const GH_TIMEOUT_MS = 60_000;
const T3_TIMEOUT_MS = 30_000;
/** The shortest value `secret --stdin` stores, as the spec's "at least 32 characters" says. */
const SECRET_MIN = 32;
/** How long `restart` waits outside any lock for the restart to finish: ten one-minute polls. */
const RESTART_WAIT_MINUTES = 10;
/** How long `smoke` waits for its run: two turns of at most five minutes each, with room for the first start. */
const SMOKE_WAIT_MINUTES = 15;
const RESTART_POLL_MS = 60_000;
/** Failed run reads in a row that end a wait as an error; a shorter failure is retried on the next poll. */
const READ_FAILURES = 3;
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

/** Whether every installed file matches the source: the one case a `keeper`-only install may run while busy. */
async function filesClean(dir: string, deps: CliDeps): Promise<boolean> {
  const { missing, differing, extra } = await check(dir, deps.source);
  return missing.length + differing.length + extra.length === 0;
}

/** Whether this folder is a T3 project; a failed check is no project, so the install goes on without a keeper. */
async function isProject(t3: CliDeps['t3'], folder: string): Promise<boolean> {
  try {
    return await folderIsProject(t3, folder);
  } catch {
    return false;
  }
}

/** A plain install's keeper: an existing entry stays; this folder is verified when none is; else the remedy is printed. */
async function plainKeeper(deps: CliDeps): Promise<void> {
  if ((await keeperEntry(deps.t3)) !== null) return;
  if (await isProject(deps.t3, deps.cwd)) {
    await recordProject(deps.cwd, deps);
    return;
  }
  deps.out('no keeper project: run install --project <folder> in the folder T3 opens for this repository');
}

/** `install --project <folder>` is verified before it writes anything, so a bad folder refuses the whole install. */
async function keeperInstall(dir: string, deps: CliDeps, project: string): Promise<number> {
  const upgrade = await exists(join(dir, 'project-conductor', 'install.json'));
  const busy = await refusal(deps.t3);
  if (busy !== null) {
    // A later `--project` may replace the entry while a run or a claim is unfinished, but only when no file differs.
    if (!(await filesClean(dir, deps))) {
      deps.err(`refused: ${busy}`);
      return 1;
    }
    return recordProject(project, deps);
  }
  if ((await recordProject(project, deps)) !== 0) return 1;
  const { written } = await install(dir, deps.source, deps.t3);
  deps.out(`installed ${written.length} files`);
  if (upgrade) deps.out(RESTART);
  return 0;
}

async function runInstall(dir: string, deps: CliDeps, project: string | undefined): Promise<number> {
  if (project !== undefined) return keeperInstall(dir, deps, project);
  const upgrade = await exists(join(dir, 'project-conductor', 'install.json'));
  const busy = await refusal(deps.t3);
  if (busy !== null) {
    deps.err(`refused: ${busy}`);
    return 1;
  }
  const { written } = await install(dir, deps.source, deps.t3);
  deps.out(`installed ${written.length} files`);
  await plainKeeper(deps);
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

/** The run a `workflow start --json` answer names, or why its answer cannot be read. */
function startedRun(r: { stdout: string }): { runId: string } | { error: string } {
  let body: unknown;
  try {
    body = decodeJson('t3 workflow start', { code: 0, stdout: r.stdout, stderr: '', timedOut: false });
  } catch (error) {
    return { error: messageOf(error) };
  }
  const run = typeof body === 'object' && body !== null ? (body as { run?: unknown }).run : undefined;
  const runId = typeof run === 'object' && run !== null ? (run as { runId?: unknown }).runId : undefined;
  return typeof runId === 'string' && runId !== ''
    ? { runId }
    : { error: 't3 workflow start: the answer names no run.runId' };
}

/** What one read of a started run says: still going, ended (with its status and results), asking, or unreadable. */
type RunWait =
  | { kind: 'running' }
  | { kind: 'ended'; status: string; value: unknown; results: BoardResult[] | null }
  | { kind: 'asked' }
  | { kind: 'error'; reason: string };

/** One read of a run as `restart` waits on it. */
async function runWait(deps: CliDeps, runId: string): Promise<RunWait> {
  let view: Awaited<ReturnType<typeof runView>>;
  try {
    view = await runView(deps.t3, runId);
  } catch (error) {
    return { kind: 'error', reason: messageOf(error) };
  }
  if (!ENDED.includes(view.status)) {
    return view.asking ? { kind: 'asked' } : { kind: 'running' };
  }
  return {
    kind: 'ended',
    status: view.status,
    value: view.result,
    // A tick's `RunEnd` holds its boards under `results`; only an older caller hands a bare array.
    results: tickResults(view.result),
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

/** Whether the replacement run has recorded its own step-14 label decision. */
async function decisionRecorded(deps: CliDeps, runId: string): Promise<boolean> {
  const key = recordKey(runId);
  try {
    const body = decodeJson('t3 workflow store list', await deps.t3(['workflow', 'store', 'list', key, '--json']));
    if (!Array.isArray(body)) return false;
    const decision: unknown = body.find((entry) => entry?.key === key)?.value?.labelDecision;
    return decision === 'removed' || decision === 'kept';
  } catch {
    return false;
  }
}

/** What waiting for a replacement run came to: it ended, it asked, step 14's decision is recorded, or the time ran out. */
type RestartWait = { end: 'ended' | 'asked' | 'decided' | 'timeout' | 'error'; status?: string; reason?: string };

/** Waits for a replacement run up to ten minutes: its end, step 14's decision, an asking run, or the deadline. */
async function waitRestart(deps: CliDeps, runId: string): Promise<RestartWait> {
  let failures = 0;
  for (let minute = 0; minute <= RESTART_WAIT_MINUTES; minute++) {
    if (await decisionRecorded(deps, runId)) return { end: 'decided' };
    const wait = await runWait(deps, runId);
    if (wait.kind === 'ended') return { end: 'ended', status: wait.status };
    if (wait.kind === 'asked') return { end: 'asked' };
    if (wait.kind === 'error') {
      failures += 1;
      if (failures >= READ_FAILURES) return { end: 'error', reason: wait.reason };
    } else {
      failures = 0;
    }
    if (minute < RESTART_WAIT_MINUTES) await deps.sleep(RESTART_POLL_MS);
  }
  return { end: 'timeout' };
}

/**
 * Waits for one started run up to the restart deadline: its final results, or null when it asked, ended without a
 * readable result, or the ten minutes passed. A failed read is retried on the next poll; reads that keep failing
 * end the wait as an error.
 */
async function waitRun(deps: CliDeps, runId: string, minutes = RESTART_WAIT_MINUTES): Promise<RunWait> {
  let failures = 0;
  for (let minute = 0; minute <= minutes; minute++) {
    const wait = await runWait(deps, runId);
    if (wait.kind === 'ended' || wait.kind === 'asked') return wait;
    if (wait.kind === 'error') {
      failures += 1;
      if (failures >= READ_FAILURES) return wait;
    } else {
      failures = 0;
    }
    if (minute < minutes) await deps.sleep(RESTART_POLL_MS);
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
  const r = await deps.t3([
    'workflow',
    'start',
    TICK_WORKFLOW,
    '--input',
    JSON.stringify(payload),
    '--key',
    key,
    '--json',
  ]);
  if (r.code !== 0) {
    deps.err(`the tick could not be started: ${r.stderr.trim() || `exit ${r.code}`}`);
    return 1;
  }
  const started = startedRun(r);
  if ('error' in started) {
    deps.err(started.error);
    return 1;
  }
  const runId = started.runId;
  const tick = await waitRun(deps, runId);
  if (tick.kind === 'error') {
    deps.err(`the tick run ${runId} cannot be read: ${tick.reason}`);
    return 1;
  }
  if (tick.kind === 'asked') {
    deps.out(pendingLine(board, request, runId));
    return 0;
  }
  if (tick.kind !== 'ended' || tick.results === null) {
    if (tick.kind === 'ended') {
      deps.out(endedTickLine(board, request, runId, tick));
      return 0;
    }
    deps.out(pendingLine(board, request, runId));
    return 0;
  }
  deps.out(await restartReport(deps, board, request, reportOfResults(tick.results, request)));
  return 0;
}

/** The line of a restart whose tick ended without a report: the run and the tick's own end, never pending. */
function endedTickLine(
  board: string,
  request: { repo: string; issue: number; attempt: number },
  runId: string,
  tick: { status: string; value: unknown },
): string {
  const ended = isTickOutcome(tick.value)
    ? `${String(tick.value.outcome)}${typeof tick.value.reason === 'string' ? `: ${tick.value.reason}` : ''}`
    : tick.status;
  return `restart ${request.repo}#${request.issue} attempt ${request.attempt}: the tick run ${runId} ended ${ended}; ${commandOf(board, request)}`;
}

function isTickOutcome(value: unknown): value is { outcome: unknown; reason?: unknown } {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && 'outcome' in value;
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
  const waited = await waitRestart(deps, target);
  if (waited.end === 'error') throw new Error(`the run ${target} cannot be read: ${waited.reason ?? 'unknown error'}`);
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

/** The conductor's own dependencies for the reads the status and the controls make. */
function conductorDeps(deps: CliDeps): Deps {
  return {
    gh: deps.gh,
    git: commandCaller('git', GH_TIMEOUT_MS),
    t3: deps.t3,
    readFile: (path) => readFile(path, 'utf8'),
    open: openSecretFile,
    uid: process.getuid?.() ?? 0,
    now: deps.now,
    nonce: () => deps.random().toString('hex'),
    t3Home: t3Home(deps.env, deps.home),
    templatesDir: deps.source.templatesDir,
    installed: {
      dir: workflowsDir(deps.env, deps.home),
      reinstall: async () => (await install(workflowsDir(deps.env, deps.home), deps.source, deps.t3)).written,
    },
  };
}

/** A command's outcome as the line the owner reads, or the failure on standard error. */
async function commandLine(deps: CliDeps, args: string[], done: string): Promise<number> {
  const r = await deps.t3(args);
  if (r.code !== 0) {
    deps.err(redactHookUrls(`the command failed: ${r.stderr.trim() || `exit ${r.code}`}`));
    return 1;
  }
  deps.out(redactHookUrls(done));
  return 0;
}

/** What a tick's result says, or how far it got when it is still running or waiting for the owner. */
async function tickResult(deps: CliDeps, board: string, runId: string): Promise<number> {
  const tick = await waitRun(deps, runId);
  if (tick.kind === 'error') {
    deps.err(`the tick run ${runId} cannot be read: ${tick.reason}`);
    return 1;
  }
  if (tick.kind === 'ended') {
    deps.out(tickText(tick.value));
    return 0;
  }
  if (tick.kind === 'asked') {
    deps.out(redactHookUrls(`tick ${runId} asks the owner; answer it with cli.mjs answer ${runId}`));
    return 0;
  }
  deps.out(redactHookUrls(`tick ${runId} is still running; read the board with cli.mjs status --board ${board}`));
  return 0;
}

/**
 * `tick` and `start`: a tick for the board under a fresh hand key, then its result. `start` adds the issue as the
 * tick's hint, which orders what the result reports first and decides nothing.
 */
async function runTick(values: Values, deps: CliDeps, hint: boolean): Promise<number> {
  const board = values.board;
  // The keeper folder belongs to `install --project`; a tick reads it from the store.
  if (typeof board !== 'string' || values.project !== undefined) {
    deps.err(USAGE);
    return 2;
  }
  const payload: Record<string, unknown> = { manual: true, board };
  if (hint) {
    const issue = values.issue;
    if (typeof issue !== 'string' || ISSUE_REF.exec(issue) === null) {
      deps.err(USAGE);
      return 2;
    }
    payload.issue = issue;
  }
  const key = handTickKey(board, deps.now(), deps.random().toString('hex'));
  const r = await deps.t3([
    'workflow',
    'start',
    TICK_WORKFLOW,
    '--input',
    JSON.stringify(payload),
    '--key',
    key,
    '--json',
  ]);
  if (r.code !== 0) {
    deps.err(redactHookUrls(`the tick could not be started: ${r.stderr.trim() || `exit ${r.code}`}`));
    return 1;
  }
  const started = startedRun(r);
  if ('error' in started) {
    deps.err(started.error);
    return 1;
  }
  return tickResult(deps, board, started.runId);
}

/** The key of a smoke start: the board, the time and a fresh nonce, so no two commands are one run. */
export function smokeKey(board: string, now: Date, nonce: string): string {
  const parsed = canonicalBoard(board);
  if (parsed === null) throw new Error(`not a GitHub Project board URL: ${board.slice(0, 100)}`);
  return `smoke/${parsed.url}/${now.toISOString()}/${nonce}`;
}

/** One check line of a smoke run: `<name>: ok`, or `<name>: failed - <detail>`, with the detail after ` - ` when there is one. */
function checkLine(check: { name: string; ok: boolean; detail: string }): string {
  const detail = check.detail === '' ? '' : ` - ${check.detail}`;
  return check.ok ? `${check.name}: ok${detail}` : `${check.name}: failed${detail}`;
}

/** The smoke result a run recorded, or null when the value is not one. */
function smokeResult(value: unknown): { ok: boolean; checks: { name: string; ok: boolean; detail: string }[] } | null {
  const checks = (value as { checks?: unknown } | null)?.checks;
  if (!Array.isArray(checks)) return null;
  const valid = checks.every(
    (c) => typeof c?.name === 'string' && typeof c.ok === 'boolean' && typeof c.detail === 'string',
  );
  return valid ? { ok: (value as { ok?: unknown }).ok === true, checks } : null;
}

/** What a smoke run's wait came to, printed through the redaction every run line passes; the exit code. */
function smokeOutcome(deps: CliDeps, runId: string, wait: RunWait): number {
  if (wait.kind === 'error') {
    deps.err(redactHookUrls(`the smoke run ${runId} cannot be read: ${wait.reason}`));
    return 1;
  }
  const result = wait.kind === 'ended' ? smokeResult(wait.value) : null;
  if (result === null) {
    const state = wait.kind === 'ended' ? `ended ${wait.status} without a readable result` : 'has not finished';
    deps.out(redactHookUrls(`smoke run ${runId} ${state}; read it with t3 workflow show ${runId}`));
    return 1;
  }
  for (const check of result.checks) deps.out(redactHookUrls(checkLine(check)));
  return result.ok ? 0 : 1;
}

const NOT_INSTALLED =
  'run cli.mjs install, and check that Workflows are switched on in T3 and the server was restarted after it';

/** `smoke`: starts the smoke workflow for the board under a fresh key, waits for it and prints one line per check. */
async function runSmoke(values: Values, deps: CliDeps): Promise<number> {
  const board = values.board;
  if (typeof board !== 'string') {
    deps.err(USAGE);
    return 2;
  }
  const key = smokeKey(board, deps.now(), deps.random().toString('hex'));
  const input = JSON.stringify({ board });
  const r = await deps.t3(['workflow', 'start', SMOKE_WORKFLOW, '--input', input, '--key', key, '--json']);
  if (r.code !== 0) {
    deps.err(
      redactHookUrls(`the smoke run could not be started: ${r.stderr.trim() || `exit ${r.code}`}; ${NOT_INSTALLED}`),
    );
    return 1;
  }
  const started = startedRun(r);
  if ('error' in started) {
    deps.err(redactHookUrls(started.error));
    return 1;
  }
  return smokeOutcome(deps, started.runId, await waitRun(deps, started.runId, SMOKE_WAIT_MINUTES));
}

/** The trigger check's lines, with the hook tokens redacted: only `register-hook`'s own output holds them. */
function printTriggerCheck(deps: CliDeps, report: Awaited<ReturnType<typeof checkTriggers>>): void {
  deps.out('trigger check:');
  for (const line of triggerText(report)) deps.out(redactHookUrls(line));
}

/** `status`: one board's runs, parked and taken-over tasks, gaps and refused deliveries. */
async function runStatus(values: Values, deps: CliDeps): Promise<number> {
  const board = values.board;
  if (typeof board !== 'string') {
    deps.err(USAGE);
    return 2;
  }
  const readOnly = values['read-only'] === true;
  if (readOnly && (values['check-triggers'] !== true || values.repair === true)) {
    deps.err(USAGE);
    return 2;
  }
  if (values['check-triggers'] === true) {
    const report = await checkTriggers(conductorDeps(deps), commandStore(deps.t3), board, {
      repair: values.repair === true,
      readOnly,
    });
    printTriggerCheck(deps, report);
    return 0;
  }
  deps.out(statusText(await readStatus(conductorDeps(deps), board)));
  return 0;
}

/** `register-hook`'s own standard output: the owner's steps when there are any, then the one line that says what came of it. */
async function runRegisterHook(values: Values, positionals: string[], deps: CliDeps): Promise<number> {
  const board = values.board;
  const repo = positionals[1] ?? '';
  const origin = typeof values.origin === 'string' ? values.origin : undefined;
  const confirmed = values.confirmed === true;
  const replace = values['replace-hook'];
  if (typeof board !== 'string' || (origin === undefined && !confirmed)) {
    deps.err(USAGE);
    return 2;
  }
  if (replace !== undefined && (typeof replace !== 'string' || !/^[1-9][0-9]*$/.test(replace))) {
    deps.err('--replace-hook needs the hook id');
    return 2;
  }
  const report = await registerHook(conductorDeps(deps), commandStore(deps.t3), board, repo, {
    origin,
    replaceHook: typeof replace === 'string' ? Number(replace) : undefined,
    confirmed,
  });
  // The full hook URL lives in these steps and nowhere else: they are the only output the redaction skips.
  for (const line of report.steps ?? []) deps.out(line);
  deps.out(hookReportText(report));
  return report.outcome === 'refused' ? 1 : 0;
}

/** The choice an `answer` names: `--take-over`, `--choice <name>`, or none for the answer itself. */
function answerChoice(values: Values): { ok: true; choice?: string } | { ok: false } {
  const chosen = values.choice;
  if (values['take-over'] === true)
    return typeof chosen === 'string' ? { ok: false } : { ok: true, choice: 'take over' };
  return typeof chosen === 'string' ? { ok: true, choice: chosen } : { ok: true };
}

/** The answer's signal value: its choice, and for the answer itself the text the owner pipes in. */
async function answerValue(deps: CliDeps, choice: string): Promise<Record<string, unknown> | null> {
  if (choice !== 'answer') return { choice };
  const text = (await deps.stdin()).trim();
  if (text === '') {
    deps.err('the answer text is read from standard input');
    return null;
  }
  return { choice, reason: text };
}

/** `answer`: the choice the run's open question offers, signalled to it; no cancel entry is written. */
async function runAnswer(values: Values, deps: CliDeps, runId: string): Promise<number> {
  const wanted = answerChoice(values);
  if (!wanted.ok) {
    deps.err(USAGE);
    return 2;
  }
  const question = await openQuestion(deps.t3, runId);
  if (question === null) {
    deps.err(`the run ${runId} has no open question`);
    return 1;
  }
  const choice = wanted.choice ?? 'answer';
  if (!question.choices.includes(choice)) {
    const offers = question.choices.length === 0 ? 'none' : question.choices.join(', ');
    deps.err(`the run ${runId} does not offer the choice ${choice}: its question offers ${offers}`);
    return 1;
  }
  if (choice === 'answer' && question.title.endsWith(CLOSE_TITLE)) {
    deps.err(
      `the question of ${runId} is a close question: answer it on the Workflows page, since only an answer there counts`,
    );
    return 1;
  }
  const value = await answerValue(deps, choice);
  if (value === null) return 1;
  const args = ['workflow', 'signal', '--run', runId, '--wait', question.name, JSON.stringify(value)];
  return commandLine(deps, args, `answered ${runId}`);
}

/**
 * `answer`, `cancel` and `resume`: each first checks that the run is an unfinished task run whose board, read fresh,
 * names this server; a refusal changes nothing.
 */
async function runControl(command: string, values: Values, positionals: string[], deps: CliDeps): Promise<number> {
  const runId = positionals[1] ?? '';
  if (runId === '') {
    deps.err(USAGE);
    return 2;
  }
  const kind = command === 'answer' ? 'answer' : command === 'cancel' ? 'cancel' : 'resume';
  const target = await controlCheck(conductorDeps(deps), runId, kind);
  if (!target.ok) {
    deps.err(target.reason);
    return 1;
  }
  if (command === 'cancel') return commandLine(deps, ['workflow', 'cancel', runId], `cancelled ${runId}`);
  if (command === 'resume') return commandLine(deps, ['workflow', 'resume', runId], `resumed ${runId}`);
  return runAnswer(values, deps, runId);
}

/** The install, the check and the remove: the commands that write or read the installed folder. */
async function dispatchFiles(command: string, values: Values, deps: CliDeps): Promise<number> {
  const dir = typeof values.dir === 'string' ? values.dir : workflowsDir(deps.env, deps.home);
  if (command === 'install') {
    return runInstall(dir, deps, typeof values.project === 'string' ? values.project : undefined);
  }
  if (command === 'check') return runCheck(dir, deps);
  const { entries } = await remove(dir, deps.t3);
  deps.out(`removed ${dir}`);
  deps.out("kept the run/ and restart/ records, which hold the owner's cancels, stops and takeovers");
  deps.out('the GitHub hooks and the webhook secret file were kept');
  if (entries.length > 0) deps.out(`deleted this server's store entries: ${entries.join(', ')}`);
  return 0;
}

async function dispatch(command: string | undefined, values: Values, positionals: string[], deps: CliDeps) {
  if (command === 'tick') return runTick(values, deps, false);
  if (command === 'start') return runTick(values, deps, true);
  if (command === 'status') return runStatus(values, deps);
  if (command === 'smoke') return runSmoke(values, deps);
  if (command === 'answer' || command === 'cancel' || command === 'resume') {
    return runControl(command, values, positionals, deps);
  }
  if (command === 'restart') return runRestart(values, positionals, deps);
  if (command === 'register-hook') return runRegisterHook(values, positionals, deps);
  if (command === 'secret') return runSecret(values, deps);
  if (command !== 'install' && command !== 'check' && command !== 'remove') {
    deps.err(USAGE);
    return 2;
  }
  return dispatchFiles(command, values, deps);
}

const OPTIONS = {
  dir: { type: 'string' },
  board: { type: 'string' },
  issue: { type: 'string' },
  project: { type: 'string' },
  stdin: { type: 'boolean' },
  replace: { type: 'boolean' },
  choice: { type: 'string' },
  'take-over': { type: 'boolean' },
  origin: { type: 'string' },
  'replace-hook': { type: 'string' },
  confirmed: { type: 'boolean' },
  'check-triggers': { type: 'boolean' },
  repair: { type: 'boolean' },
  'read-only': { type: 'boolean' },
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
    deps.err(redactHookUrls(e instanceof Error ? e.message : String(e)));
    return 1;
  }
}

/** The whole of standard input, read to its end; the terminal does not echo a secret the owner pipes in. */
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

// Resolved from the built cli.mjs in <skill>/assets/conductor/: dist/skills/project-conductor/ in a
// checkout after the build, the plugin's folder when installed from a release.
function realCliDeps(): CliDeps {
  return {
    gh: commandCaller('gh', GH_TIMEOUT_MS),
    t3: commandCaller('t3', T3_TIMEOUT_MS),
    env: process.env,
    home: homedir(),
    cwd: process.cwd(),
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
