import { agentLogin, readAllLabels, readBoardHead, readBoardItems, readComments } from './board.mts';
import { launchOf } from './classify.mts';
import type {
  BoardItem,
  BoardRead,
  BoardResult,
  Caller,
  Deps,
  IssueComment,
  ParkedEntry,
  ParkedRead,
  RunInfo,
  Settings,
  StatusIo,
  StatusRead,
  StatusRefusal,
  StatusRun,
} from './conductor.types.mts';
import { decodeJson } from './github.mts';
import { TRIGGERS_PREFIX } from './hooks.mts';
import { readTakeovers } from './owner.mts';
import { identityHolds, preflight } from './preflight.mts';
import { projectGapMessage, readProjectEntry, repositoriesOf } from './projects.mts';
import { issueName } from './repair.mts';
import { readRecord } from './run-record.mts';
import { canonicalBoard } from './run-key.mts';
import { isHeld, parseSettings } from './settings.mts';
import { openAsk, TASK_WORKFLOW } from './server.mts';
import { commandRuns, commandStore } from './store.mts';
import { REFUSED_PREFIX } from './webhook.mts';

/** The statuses of a run before its end. */
const UNFINISHED = ['running', 'waiting', 'paused'];
const BLOCKED = 'blocked';
const QUESTION = 'Question from the task thread.';
/** The agent's comments that decide whether a blocked item is parked; any other comment is ignored. */
const PROTOCOL = [
  QUESTION,
  'Answer from the task thread.',
  'Run stopped by the conductor.',
  'Run restarted by the conductor.',
];
const RECORD_NOT_READ = 'the store could not be read';
/** What a status says when the run list cannot be read: Workflows are off or the server is unreachable. */
export const NO_RUN_LIST = 'the server gave no run list';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The text of a run's `key` or `title` item, `<repo>#<n> attempt <n>`, or its title when it names none. */
function runName(run: RunInfo): string {
  const launch = launchOf(run);
  if (launch !== null) return `${launch.repo}#${launch.issue} attempt ${launch.attempt}`;
  return run.title !== '' ? run.title : run.key !== '' ? run.key : run.id;
}

/** The open runs of one board: its unfinished task runs, by the board's tag; null when the run list cannot be read. */
async function openRuns(t3: Caller, board: string): Promise<StatusRun[] | null> {
  try {
    const runs = await commandRuns(t3)({ workflow: TASK_WORKFLOW, tag: board, statuses: UNFINISHED });
    return runs.map((run) => ({ id: run.id, state: run.status, name: runName(run) }));
  } catch {
    return null;
  }
}

/** The refusals of the secret or the signature the store counted, newest last; an unreadable store lists none. */
async function refusals(t3: Caller): Promise<StatusRefusal[]> {
  try {
    const entries = await commandStore(t3).entries(REFUSED_PREFIX);
    if (!Array.isArray(entries)) return [];
    return entries.map(({ key, value }) => ({
      at: isObject(value) && typeof value.at === 'string' ? value.at : key.slice(REFUSED_PREFIX.length),
      reason: isObject(value) && typeof value.reason === 'string' ? value.reason : '',
    }));
  } catch {
    return [];
  }
}

/** One repository's line of the trigger diagnosis: its last check, its hook's owner step, and its first conduct. */
function triggerLine(repo: string, value: unknown): string {
  const entry = isObject(value) ? value : {};
  const checked = typeof entry.lastCheck === 'string' ? `last check ${entry.lastCheck}` : 'never checked';
  const owner = entry.ownerStep === true ? '; the hook is an outstanding owner step' : '';
  const confirmed = entry.confirmed === true ? '; the hook is confirmed by the owner and not verified' : '';
  const first = typeof entry.firstConducted === 'string' ? `; first conducted ${entry.firstConducted}` : '';
  return `${repo}: ${checked}${owner}${confirmed}${first}`;
}

/**
 * The trigger diagnosis of a plain status: the stored record of each repository of the board, read and never written,
 * and the command that gives the full check. A store that cannot be read says so.
 */
async function triggerLines(deps: Deps, read: BoardRead, board: string): Promise<string[]> {
  const hint = `run \`cli.mjs status --board ${board} --check-triggers\` for the full diagnosis`;
  try {
    const rows = await commandStore(deps.t3).entries(TRIGGERS_PREFIX);
    if (!Array.isArray(rows)) return [`the trigger records could not be read: ${rows.failed}`, hint];
    const entries = new Map(rows.map(({ key, value }) => [key.slice(TRIGGERS_PREFIX.length), value]));
    return [...repositoriesOf(read.items).map((repo) => triggerLine(repo, entries.get(repo))), hint];
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return [`the trigger records could not be read: ${why}`, hint];
  }
}

/** The status line of whether the board names this server: a held board is no, and says it is held. */
function ours(read: StatusRead): string {
  if (read.ours) return 'yes';
  return read.held ? 'no (held)' : 'no';
}

/** The board and repository gaps a status read can see without a helper turn or any write. */
async function statusGaps(deps: Deps, read: BoardRead, settings: Settings | null): Promise<string[]> {
  const gaps = [...(settings?.boardThread === null ? [BOARD_THREAD_GAP] : [])];
  const store = commandStore(deps.t3);
  for (const repo of repositoriesOf(read.items)) {
    try {
      if ((await readProjectEntry(deps, store, repo)) === null)
        gaps.push(projectGapMessage(repo, { gap: 'no project' }));
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      gaps.push(`The T3 project of ${repo} could not be checked: ${why}`);
    }
  }
  return gaps;
}

/** The gap of a board whose settings block names no notice thread, with the remedy. */
const BOARD_THREAD_GAP =
  'The board has no `boardThread`: set `boardThread` in the board readme block so the conductor has a thread for notices.';

/** One board's status read: the preflight, the board, the open runs and the parked tasks, each failure as a value. */
export async function readStatus(deps: Deps, board: string): Promise<StatusRead> {
  const parsed = canonicalBoard(board);
  if (parsed === null) throw new Error(`not a GitHub Project board URL: ${board.slice(0, 100)}`);
  const head = await readBoardHead(deps.gh, parsed.url);
  const ref = { url: parsed.url, id: head.projectId, owner: parsed.login, number: parsed.number };
  const pre = await preflight(deps, ref);
  const empty: StatusRead = {
    board: parsed.url,
    ours: pre.identity,
    held: isHeld(parseSettings(head.readme).settings),
    runs: [],
    parked: [],
    gaps: [],
    triggers: [],
    refused: [],
  };
  if (!pre.identity) return empty;
  const read = await readBoardItems(deps, parsed.url);
  const runs = await openRuns(deps.t3, parsed.url);
  const io: StatusIo | null = runs === null ? null : { store: commandStore(deps.t3), runs: commandRuns(deps.t3) };
  const parked = await parkedItems(deps, read, io);
  return {
    ...empty,
    ...(runs === null ? { noRunList: NO_RUN_LIST } : {}),
    ...(parked.noRecords === null ? {} : { noRecords: runs === null ? NO_RUN_LIST : parked.noRecords }),
    runs: runs ?? [],
    parked: parked.parked,
    gaps: [
      ...pre.boardGaps,
      ...(await statusGaps(deps, read, pre.settings)),
      ...pre.repoGaps.flatMap((gaps) => gaps.gaps),
      ...parked.unreadable.map((issue) => `${issue}: its labels or comments could not be read, so it may be parked`),
    ],
    triggers: await triggerLines(deps, read, parsed.url),
    refused: await refusals(deps.t3),
  };
}

/** Whether the board's settings block, read fresh, names this server; a failed read is no. */
export async function boardNamesServer(deps: Deps, board: string): Promise<boolean> {
  const parsed = canonicalBoard(board);
  if (parsed === null) return false;
  try {
    const { readme } = await readBoardHead(deps.gh, parsed.url);
    return await identityHolds(deps, readme);
  } catch {
    return false;
  }
}

/** What a control found of the run it names: the board to check, or why it refuses to act. */
export type ControlCheck = { ok: true; board: string } | { ok: false; reason: string };

/** The run as the commands read it: its record, its view and the ask step it waits on. */
async function runOf(t3: Caller, runId: string) {
  try {
    const record = await readRecord(commandStore(t3), runId);
    const view = decodeJson('t3 workflow show', await t3(['workflow', 'show', runId, '--json'])) as any;
    const run = view?.run ?? view;
    return {
      record,
      status: typeof run?.status === 'string' ? run.status : '',
      steps: Array.isArray(view?.steps) ? view.steps : [],
    };
  } catch {
    return null;
  }
}

/**
 * The check each of `answer`, `cancel` and `resume` makes first: an unfinished run of `project-conductor-task` whose
 * board, read fresh, names this server. Nothing is written when it refuses.
 */
export async function controlCheck(
  deps: Deps,
  runId: string,
  kind: 'answer' | 'cancel' | 'resume',
): Promise<ControlCheck> {
  const run = await runOf(deps.t3, runId);
  if (run === null) return { ok: false, reason: `the run ${runId} cannot be read` };
  if (run.record === null) {
    return { ok: false, reason: `the run ${runId} is not a project-conductor-task run: it has no run record` };
  }
  if (!UNFINISHED.includes(run.status)) return { ok: false, reason: `the run ${runId} has finished (${run.status})` };
  const board = run.record.board;
  if (!(await boardNamesServer(deps, board))) {
    return { ok: false, reason: `the board ${board} does not name this server` };
  }
  const asking = openAsk(run.steps);
  if (kind === 'answer' && !asking) return { ok: false, reason: `the run ${runId} asks nothing` };
  if (kind === 'resume' && run.status !== 'paused') {
    return { ok: false, reason: `the run ${runId} is not paused (${run.status})` };
  }
  return { ok: true, board };
}

/** One of a question's choices as its name: a text choice, or the value of a `{ value }` choice. */
function choiceName(choice: unknown): string | null {
  if (typeof choice === 'string') return choice;
  const value = isObject(choice) ? choice.value : undefined;
  return typeof value === 'string' ? value : null;
}

/** A question as the commands read it: the wait's name, its title and the choices it offers. */
export interface OpenQuestion {
  name: string;
  /** The ask's title, which ends with `CLOSE_TITLE` for a close run's consent question; empty when absent. */
  title: string;
  choices: string[];
}

/** The run's open question, with the choices it offers; null when it has none. A failed call throws. */
export async function openQuestion(t3: Caller, runId: string): Promise<OpenQuestion | null> {
  const name = 't3 workflow questions';
  const body = decodeJson(name, await t3(['workflow', 'questions', '--json']));
  if (!Array.isArray(body)) throw new Error(`${name}: the answer is not a list`);
  const found = body.find((row: any) => row?.runId === runId);
  if (found === undefined || typeof found.name !== 'string' || found.name === '') return null;
  const raw: unknown[] = Array.isArray(found.request?.choices) ? found.request.choices : [];
  const choices = raw.map(choiceName).filter((choice): choice is string => choice !== null);
  const title = typeof found.request?.title === 'string' ? found.request.title : '';
  return { name: found.name, title, choices };
}

/** The line a parked task or a taken-over one makes in the status text. */
function entryLine(entry: ParkedEntry): string {
  if (entry.takenOver) return `${entry.issue} attempt ${entry.attempt}: the owner took it over`;
  return `${entry.issue} attempt ${entry.attempt}: ${entry.reason ?? ''}; resumes in ${entry.phase ?? 'plan'}`;
}

/** A heading and its lines, or `none` when it holds none. */
function section(head: string, lines: string[]): string[] {
  return [head, ...(lines.length === 0 ? ['- none'] : lines.map((line) => `- ${line}`))];
}

/** The open runs' section, which says so when the run list could not be read. */
function runSection(read: StatusRead): string[] {
  if (read.noRunList !== undefined) return ['open runs:', `- ${read.noRunList}`];
  return section(
    'open runs:',
    read.runs.map((run) => `${run.id} ${run.state} ${run.name}`.trimEnd()),
  );
}

/** The taken-over section: its entries, or why the run records could not be read. */
function takenSection(read: StatusRead): string[] {
  const reason = read.noRunList ?? read.noRecords;
  if (reason !== undefined) return ['taken over:', `- not read: ${reason}`];
  return section('taken over:', read.parked.filter((entry) => entry.takenOver).map(entryLine));
}

/** One board's status text: the runs, the parked and taken-over tasks, the gaps and the deliveries. */
export function statusText(read: StatusRead): string {
  const lines = [
    `board: ${read.board}`,
    `this server: ${ours(read)}`,
    ...runSection(read),
    ...section('parked:', read.parked.filter((entry) => !entry.takenOver).map(entryLine)),
    ...takenSection(read),
    ...section('gaps:', read.gaps),
    ...section('trigger check:', read.triggers),
    ...section(
      'refused deliveries:',
      read.refused.map((refusal) => `${refusal.at}: ${refusal.reason}`),
    ),
  ];
  const reason = read.noRunList ?? read.noRecords;
  if (reason !== undefined) {
    lines.push(`the run records could not be read: ${reason}; this status shows only the board and its issues`);
  }
  return redactHookUrls(lines.join('\n'));
}

/** The token of every workflow hook URL redacted, since the path holds the hook's secret; the path itself stays. */
export function redactHookUrls(text: string): string {
  return text.replace(/(\/api\/hooks\/[^\s/'"]+\/)[^\s'"]+/g, '$1[redacted]');
}

/** A tick's board results: the `results` of its `RunEnd`, or an array a caller already holds. */
export function tickResults(result: unknown): BoardResult[] | null {
  if (Array.isArray(result)) return result as BoardResult[];
  const results = isObject(result) ? result.results : undefined;
  return Array.isArray(results) ? (results as BoardResult[]) : null;
}

/** The text of a tick's result: each board with its gaps, notes and starts, or why the run ended without one. */
export function tickText(result: unknown): string {
  const results = tickResults(result);
  if (results !== null) return redactHookUrls(results.flatMap(boardLines).join('\n'));
  if (isObject(result) && typeof result.outcome === 'string') {
    const reason = typeof result.reason === 'string' ? `: ${result.reason}` : '';
    return redactHookUrls(`tick ended ${result.outcome}${reason}`);
  }
  return 'the tick ended without a result';
}

/** One board's lines of a tick's result. */
function boardLines(value: unknown): string[] {
  const board = isObject(value) ? value : {};
  const failed = typeof board.failed === 'string' ? `: failed: ${board.failed}` : '';
  const lines = [`board ${typeof board.board === 'string' ? board.board : ''}${failed}`];
  for (const gap of textList(board.gaps)) lines.push(`gap: ${gap}`);
  for (const note of textList(board.notes)) lines.push(note);
  for (const row of startRows(board.start)) {
    lines.push(row.started ? `started ${row.issue}` : `not started ${row.issue}: ${row.reason}`);
  }
  return lines;
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

/** Start's report rows of a board result, as the text names them. */
function startRows(value: unknown): { issue: string; started: boolean; reason: string }[] {
  const report = isObject(value) ? value.report : undefined;
  if (!Array.isArray(report)) return [];
  return report.flatMap((row) =>
    isObject(row) && typeof row.issue === 'string'
      ? [{ issue: row.issue, started: row.started === true, reason: typeof row.reason === 'string' ? row.reason : '' }]
      : [],
  );
}

/** The item's labels, read whole when its one-page board read cut the list; null when they cannot be read. */
async function labelsOf(deps: Deps, item: BoardItem): Promise<string[] | null> {
  const labels = item.content.labels;
  if (labels.totalCount <= labels.nodes.length) return labels.nodes.map((label) => label.name);
  // A failed page leaves this one item unlisted, as unreadable comments do; it never fails the whole read.
  return readAllLabels(deps.gh, item.content.repository.nameWithOwner, item.content.number).catch(() => null);
}

const headOf = (comment: IssueComment): string => (comment.body.split('\n', 1)[0] ?? '').replace(/\r$/, '');

/** The agent's newest question, answer, stop or started restart, or undefined when it posted none. */
function newestProtocol(comments: IssueComment[], agent: string): IssueComment | undefined {
  return comments
    .filter((comment) => comment.author === agent && PROTOCOL.includes(headOf(comment)))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id - b.id))
    .at(-1);
}

/** The reason a parked question's fourth line names, or null when the line holds none. */
export function parkedReason(body: string): string | null {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const match = /^Parked:(.*)$/.exec(lines[3] ?? '');
  if (match === null) return null;
  const reason = match[1]!.trim().replace(/[.\s]+$/, '');
  return reason === '' ? null : reason;
}

/** The runs of one item, by the launch key in their key or title. */
function runsOf(runs: RunInfo[], item: BoardItem): RunInfo[] {
  const repo = item.content.repository.nameWithOwner.toLowerCase();
  return runs.filter((run) => {
    const launch = launchOf(run);
    return launch !== null && launch.repo.toLowerCase() === repo && launch.issue === item.content.number;
  });
}

/** Whether an owner mark in one of the item's run records speaks for its current attempt. */
function markedByRecord(records: (unknown | null)[], attempt: number): boolean {
  return records.some(
    (record) =>
      isObject(record) && record.attempt === attempt && (record.takeover === true || record.ownerCancel === true),
  );
}

/** The run records of one item, or null when a read failed: a board-alone status has none. */
async function recordsOf(io: StatusIo | null, runs: RunInfo[], item: BoardItem): Promise<(unknown | null)[] | null> {
  if (io === null) return null;
  try {
    return await Promise.all(runsOf(runs, item).map((run) => readRecord(io.store, run.id)));
  } catch {
    return null;
  }
}

/** Whether this item's current attempt holds a takeover record on the issue or an owner mark in its run records. */
function takenOver(
  comments: IssueComment[],
  agent: string,
  records: (unknown | null)[] | null,
  attempt: number,
): boolean {
  const record = readTakeovers(comments.filter((comment) => comment.author === agent)).some(
    (entry) => entry.attempt === attempt,
  );
  return record || (records !== null && markedByRecord(records, attempt));
}

/** The phase the item resumes in: its "Run phase" when plan, implement or care, else `plan`. */
const phaseOf = (item: BoardItem): 'plan' | 'implement' | 'care' => {
  const name = item.runPhase?.name;
  return name === 'implement' || name === 'care' ? name : 'plan';
};

/** One blocked item's parked or taken-over entry, or null when it is neither. */
async function entryOf(
  deps: Deps,
  item: BoardItem,
  agent: string,
  runs: RunInfo[],
  io: StatusIo | null,
  state: { noRecords: string | null },
): Promise<ParkedEntry | 'unreadable' | null> {
  const labels = await labelsOf(deps, item);
  if (labels === null) return 'unreadable';
  if (!labels.some((label) => label.toLowerCase() === BLOCKED)) return null;
  const comments = await readComments(deps, item.content.repository.nameWithOwner, item.content.number);
  if (comments === null) return 'unreadable';
  const newest = newestProtocol(comments, agent);
  if (newest === undefined || headOf(newest) !== QUESTION) return null;
  const reason = parkedReason(newest.body);
  if (reason === null) return null;
  const attempt = item.attempt?.number ?? 1;
  const records = await recordsOf(io, runs, item);
  if (records === null && io !== null && state.noRecords === null) state.noRecords = RECORD_NOT_READ;
  const issue = issueName(item);
  return takenOver(comments, agent, records, attempt)
    ? { issue, attempt, takenOver: true }
    : { issue, attempt, reason, phase: phaseOf(item), takenOver: false };
}

/**
 * The board's parked tasks and the ones the owner took over: an open, unarchived, `blocked` item whose agent's newest
 * question, answer, stop or started restart is a question with a parked reason as its fourth line. A takeover record
 * for the current attempt, on the issue or in its run record, makes it taken over instead. `io` null reads the board
 * and the issues alone.
 */
export async function parkedItems(deps: Deps, read: BoardRead, io: StatusIo | null): Promise<ParkedRead> {
  const agent = await agentLogin(deps.gh);
  const board = canonicalBoard(read.ref.url)?.url ?? read.ref.url;
  const runs = await runsOfBoard(io, board);
  const state = { noRecords: io === null ? RECORD_NOT_READ : runs === null ? RECORD_NOT_READ : null };
  const parked: ParkedEntry[] = [];
  const unreadable: string[] = [];
  for (const item of read.items) {
    if (item.content.state !== 'OPEN' || item.isArchived) continue;
    const entry = await entryOf(deps, item, agent, runs ?? [], io, state);
    if (entry === 'unreadable') unreadable.push(issueName(item));
    else if (entry !== null) parked.push(entry);
  }
  return { parked, unreadable, noRecords: state.noRecords };
}

/** The board's task runs, by its tag; null when the run list cannot be read. */
async function runsOfBoard(io: StatusIo | null, board: string): Promise<RunInfo[] | null> {
  if (io === null) return null;
  try {
    return await io.runs({ workflow: TASK_WORKFLOW, tag: board, statuses: [] });
  } catch {
    return null;
  }
}
