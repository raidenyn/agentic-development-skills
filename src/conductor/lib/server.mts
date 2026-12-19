import { CommandError, decodeJson } from './github.mts';
import type { Caller, PauseInfo, RunView, ThreadPullRequest, ThreadShow } from './conductor.types.mts';

/** The task run's workflow: one run per task, admitted inside its board's lock. */
export const TASK_WORKFLOW = 'project-conductor-task';
/** The tick's workflow: one run per timer, webhook delivery or hand start. */
export const TICK_WORKFLOW = 'project-conductor-tick';
/** The smoke workflow: one run per `cli.mjs smoke`, proving the server can start a turn and message it again. */
export const SMOKE_WORKFLOW = 'project-conductor-smoke';
/** The workflows this server installs, and the ones an install must find no unfinished run of. */
export const WORKFLOWS: readonly string[] = [TASK_WORKFLOW, TICK_WORKFLOW, SMOKE_WORKFLOW];
const CLAIM_PREFIX = 'project-conductor/claim/';
const UNFINISHED = ['running', 'waiting', 'paused'];
const ENDED_STEP = new Set(['completed', 'failed', 'cancelled', 'skipped', 'stopped']);

/** Whether the steps hold an ask step that has not ended; T3 reports an open ask as `running` or `waiting`. */
export function openAsk(steps: unknown): boolean {
  return (
    Array.isArray(steps) &&
    steps.some((step: any) => step?.kind === 'ask' && typeof step.status === 'string' && !ENDED_STEP.has(step.status))
  );
}

export function t3Home(env: NodeJS.ProcessEnv, home: string): string {
  return env.T3CODE_HOME || `${home}/.t3`;
}

/** The trimmed `userdata/environment-id`; a read error throws without the file's path, which names the home folder. */
export async function environmentId(readFile: (path: string) => Promise<string>, home: string): Promise<string> {
  let text: string;
  try {
    text = await readFile(`${home}/userdata/environment-id`);
  } catch {
    throw new Error('the environment id file cannot be read');
  }
  const id = text.trim();
  if (id === '') throw new Error('the environment id file is empty');
  return id;
}

/** The thread's own pull request list, each entry's number and URL when it has them; anything else names none. */
function toThreadPullRequests(raw: unknown): ThreadPullRequest[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry: any) => {
    const number = typeof entry?.number === 'number' && Number.isInteger(entry.number) ? entry.number : null;
    const url = typeof entry?.url === 'string' && entry.url !== '' ? entry.url : null;
    return number === null && url === null ? [] : [{ number, url }];
  });
}

function rows(name: string, value: unknown): Record<string, any>[] {
  if (!Array.isArray(value)) throw new CommandError(`${name}: the answer is not a list`);
  return value;
}

/** A timestamp the answer reports, or null when the value is not one. */
function timeOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' && Number.isFinite(Date.parse(value)) ? value : null;
}

/** The newest of some values' timestamps, or null when none is a time. */
function newestOf(values: unknown[]): string | null {
  let newest: string | null = null;
  for (const value of values) {
    const at = timeOf(value);
    if (at !== null && (newest === null || at > newest)) newest = at;
  }
  return newest;
}

/** A list the answer holds, or an empty one; the evidenced shape is the answer's own `items` and `recentRuns`. */
function listOf(...candidates: unknown[]): any[] {
  for (const candidate of candidates) if (Array.isArray(candidate)) return candidate;
  return [];
}

/** The newest run of the answer's `recentRuns`: by its `requestedAt`, and the last one when no time orders them. */
function newestRun(runs: any[]): any | null {
  let newest: any = null;
  for (const run of runs) {
    if (newest === null || (timeOf(run?.requestedAt) ?? '') >= (timeOf(newest?.requestedAt) ?? '')) newest = run;
  }
  return newest;
}

/**
 * The thread's newest activity and its newest turn, as the `t3_thread_read` answer reports them: the thread's own
 * `createdAt`, every activity item's `updatedAt`, and every recent run's `requestedAt`, `startedAt` and `completedAt`;
 * the newest turn is the run whose `requestedAt` is newest. The thread's own `updatedAt` is never read.
 */
export function activityOf(body: any): { lastActivityAt: string | null; newestTurn: ThreadShow['newestTurn'] } {
  const thread = body?.thread;
  const activity = listOf(body?.items, thread?.activity, thread?.activityItems);
  const runs = listOf(body?.recentRuns, thread?.turns, thread?.runs);
  const times: unknown[] = [thread?.createdAt];
  for (const item of activity) times.push(item?.updatedAt, item?.createdAt, item?.at);
  for (const run of runs) times.push(run?.requestedAt, run?.startedAt, run?.completedAt, run?.endedAt, run?.finishedAt);
  return { lastActivityAt: newestOf(times), newestTurn: turnState(newestRun(runs)?.status) };
}

/** The state of the newest turn: failed, running, stopped as T3 reports them; every other state is a finished turn. */
function turnState(status: unknown): ThreadShow['newestTurn'] {
  if (status === 'failed' || status === 'running' || status === 'stopped') return status;
  return status === undefined || status === null ? null : 'done';
}

/** Decodes `t3 thread show --json`; throws when the call fails, the id or messages are missing, or `archived` is not a boolean. */
export async function threadShow(t3: Caller, id: string, messages = 4): Promise<ThreadShow> {
  const name = 't3 thread show';
  const body = decodeJson(name, await t3(['thread', 'show', id, '--json', '--messages', String(messages)])) as any;
  const t = body?.thread;
  if (typeof t?.threadId !== 'string' || typeof t.archived !== 'boolean' || !Array.isArray(body.messages)) {
    throw new CommandError(`${name}: unexpected answer`);
  }
  const activity = activityOf(body);
  return {
    id: t.threadId,
    title: String(t.title),
    branch: typeof t.branch === 'string' ? t.branch : null,
    archived: t.archived,
    settled: t.settled === true,
    status: typeof t.status === 'string' ? t.status : '',
    worktreePath: typeof t.worktreePath === 'string' ? t.worktreePath : null,
    projectId: typeof t.projectId === 'string' ? t.projectId : '',
    providerInstanceId: String(t.providerInstanceId),
    model: String(t.model),
    activeRunId: typeof t.activeRunId === 'string' ? t.activeRunId : null,
    lastActivityAt: activity.lastActivityAt,
    newestTurn: activity.newestTurn,
    pendingBackgroundTasks: Array.isArray(t.pendingBackgroundTasks) ? t.pendingBackgroundTasks.length : 0,
    pendingRequestCount: Number(t.pendingRequestCount ?? 0),
    pullRequests: toThreadPullRequests(t.pullRequests),
    messages: body.messages.map((m: any) => ({ role: m.role, text: String(m.text) })),
  };
}

/**
 * One run as `t3 workflow show --json` reports it: its status and the result it recorded, when the answer holds one.
 * A failed answer throws, so a caller reports the failed read rather than guessing a status.
 */
export async function runView(t3: Caller, runId: string): Promise<RunView> {
  const name = 't3 workflow show';
  const body = decodeJson(name, await t3(['workflow', 'show', runId, '--json'])) as any;
  const run = body?.run ?? body;
  if (typeof run?.status !== 'string') throw new CommandError(`${name}: exit 0: no status`);
  const asking = run.status === 'waiting' && openAsk(body.steps);
  return {
    status: run.status,
    asking,
    result: run.result ?? null,
  };
}

/** Whether the value is a timestamp, as the engine prints one; an unparsable stamp decides nothing. */
function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && Number.isFinite(Date.parse(value));
}

/** A failed-step pause names the step and error, unlike a pause from turning Workflows off. */
export function failedStepDetail(detail: unknown): boolean {
  return typeof detail === 'string' && /^[^\s:]+: \S/.test(detail);
}

/** Retries are exhausted and at least 60 minutes have elapsed since the last failure. */
export function pauseOver(pause: PauseInfo | null | undefined, now: Date): boolean {
  return pause?.resumesAt === null && pause.pauses >= 3 && now.getTime() - Date.parse(pause.failedAt) >= 60 * 60 * 1000;
}

/**
 * The pause facts of one paused run, as `t3 workflow show --json` reports them; null when the answer lacks them or
 * `resumesAt` is neither an explicit null nor a timestamp, since unknown retry information must decide nothing.
 */
export async function pauseOf(t3: Caller, runId: string): Promise<PauseInfo | null> {
  const name = 't3 workflow show';
  const body = decodeJson(name, await t3(['workflow', 'show', runId, '--json'])) as any;
  const run = body?.run ?? body;
  const pauses = typeof run?.pauses === 'number' && Number.isInteger(run.pauses) ? run.pauses : null;
  if (pauses === null || !isTimestamp(run?.updatedAt)) return null;
  if (run?.resumesAt === null) return { pauses, resumesAt: null, failedAt: run.updatedAt };
  if (!isTimestamp(run?.resumesAt)) return null;
  return { pauses, resumesAt: run.resumesAt, failedAt: run.updatedAt };
}

/** The ids of the active threads of the project folder whose title is exactly `title`. */
export async function threadsTitled(t3: Caller, folder: string, title: string): Promise<string[]> {
  const name = 't3 thread list';
  const list = rows(name, decodeJson(name, await t3(['thread', 'list', '--project', folder, '--json'])));
  return list.filter((t) => t.title === title).map((t) => String(t.threadId));
}

/**
 * Ids of the unfinished runs of `workflow` (or of any of them, for an install), running, waiting or paused; three
 * calls, since the unfiltered list is cut at 500.
 */
export async function unfinishedRuns(t3: Caller, workflow: string | readonly string[]): Promise<string[]> {
  const name = 't3 workflow list';
  const wanted = typeof workflow === 'string' ? [workflow] : [...workflow];
  const answers = await Promise.all(UNFINISHED.map((s) => t3(['workflow', 'list', '--status', s, '--json'])));
  const ids = answers
    .flatMap((r) => rows(name, decodeJson(name, r)))
    .filter((run) => wanted.includes(String(run.workflow)))
    .map((run) => String(run.runId));
  return [...new Set(ids)];
}

/** The keys of the claim ledgers in the workflow store. */
export async function claimEntries(t3: Caller): Promise<string[]> {
  const name = 't3 workflow store list';
  const list = rows(name, decodeJson(name, await t3(['workflow', 'store', 'list', CLAIM_PREFIX, '--json'])));
  return list.map((e) => String(e.key));
}
