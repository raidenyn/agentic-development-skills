import { agentLogin, readBoardHead, readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  BoardResult,
  Caller,
  Deps,
  Settings,
  StatusRead,
  StatusRefusal,
  StatusRun,
  ThreadRead,
} from './conductor.types.mts';
import { TRIGGERS_PREFIX } from './hooks.mts';
import { assignedTo, inProgress, issueName, launchKeyOf, runThreadOf, threadGone } from './items.mts';
import { preflight } from './preflight.mts';
import { projectGapMessage, readProjectEntry, repositoriesOf } from './projects.mts';
import { canonicalBoard } from './run-key.mts';
import { isHeld, parseSettings } from './settings.mts';
import { readThread, SWITCH_WORKFLOW, TASK_WORKFLOW, WORKFLOWS } from './server.mts';
import { commandRuns, commandStore } from './store.mts';
import { isIdle } from './thread-table.mts';
import { REFUSED_PREFIX } from './webhook.mts';

/** The statuses of a run before its end. */
const UNFINISHED = ['running', 'waiting', 'paused'];
/** What a status says when the run list cannot be read: Workflows are off or the server is unreachable. */
export const NO_RUN_LIST = 'the server gave no run list';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The unfinished runs of the conductor: the board's by its tag, a tick's and a smoke run's whatever the board. */
async function openRuns(t3: Caller, board: string): Promise<StatusRun[] | null> {
  const tagged = [TASK_WORKFLOW, SWITCH_WORKFLOW];
  try {
    const lists = await Promise.all(
      WORKFLOWS.map((workflow) =>
        commandRuns(t3)({ workflow, statuses: UNFINISHED, ...(tagged.includes(workflow) ? { tag: board } : {}) }),
      ),
    );
    return lists.flat().map((run) => ({ id: run.id, state: run.status, name: run.title || run.key }));
  } catch {
    return null;
  }
}

/** What the thread of an item does, in the owner's words. */
function threadState(item: BoardItem, read: ThreadRead | null): string {
  if (read === null || threadGone(item, read)) return 'missing';
  if (read.kind !== 'live') return 'unknown';
  const { thread } = read;
  if (thread.pendingRequestCount > 0) return 'waits for you';
  if (!isIdle(thread)) return 'works';
  return thread.newestTurn === 'failed' ? 'failed' : 'idle';
}

async function itemLine(deps: Deps, item: BoardItem, agent: string): Promise<string> {
  if (!assignedTo(item, agent)) return `${issueName(item)}: the owner's (not assigned to the agent)`;
  const id = runThreadOf(item);
  const state = threadState(item, id === '' ? null : await readThread(deps.t3, id));
  const phase = item.runPhase?.name ?? 'no Run phase';
  return `${launchKeyOf(item)} ${phase}: ${state} (thread ${id === '' ? 'none' : id})`;
}

/** One line per item in progress: what its thread does, or that it is the owner's. */
export function itemLines(deps: Deps, read: BoardRead, agent: string): Promise<string[]> {
  const working = read.items.filter((item) => inProgress(item) && item.content.state === 'OPEN' && !item.isArchived);
  return Promise.all(working.map((item) => itemLine(deps, item, agent)));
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

/** One board's status read: the preflight, the items in progress, the open runs and the diagnosis, each failure as a value. */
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
    items: [],
    runs: [],
    gaps: [],
    notes: pre.notes,
    triggers: [],
    refused: [],
  };
  if (!pre.identity) return empty;
  const read = await readBoardItems(deps, parsed.url);
  const [runs, agent] = await Promise.all([openRuns(deps.t3, parsed.url), agentLogin(deps.gh)]);
  return {
    ...empty,
    ...(runs === null ? { noRunList: NO_RUN_LIST } : {}),
    items: await itemLines(deps, read, agent),
    runs: runs ?? [],
    gaps: [
      ...pre.boardGaps,
      ...(await statusGaps(deps, read, pre.settings)),
      ...pre.repoGaps.flatMap((gaps) => gaps.gaps),
    ],
    triggers: await triggerLines(deps, read, parsed.url),
    refused: await refusals(deps.t3),
  };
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

/** One board's status text: the items in progress, the runs, the gaps and the deliveries. */
export function statusText(read: StatusRead): string {
  const lines = [
    `board: ${read.board}`,
    `this server: ${ours(read)}`,
    ...section('in progress:', read.items),
    ...runSection(read),
    ...section('gaps:', read.gaps),
    ...section('notes:', read.notes),
    ...section('trigger check:', read.triggers),
    ...section(
      'refused deliveries:',
      read.refused.map((refusal) => `${refusal.at}: ${refusal.reason}`),
    ),
  ];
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
