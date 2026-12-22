import { itemKind, overflowNames, takenReasons, trustReason } from './admission.mts';
import { agentLogin, launchKeyThreads, readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  Deps,
  Io,
  Op,
  OrdinaryInput,
  RepoGaps,
  RunInfo,
  Settings,
  StartReport,
  StartResult,
  StoreFailure,
  TickCtx,
} from './conductor.types.mts';
import { inProgress, issueName, keyed } from './items.mts';
import { leftBranchReason, localBranch } from './launch.mts';
import { LEFT_BRANCH_NEED, runLineNeed, tellOwner } from './notices.mts';
import { runLine } from './run-kind.mts';
import { attempt, isFailure, startRun } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { readProjectEntry } from './projects.mts';
import { boardKey, branchName, canonicalBoard, launchKey, runKey } from './run-key.mts';
import { gapMessage, maxParallelOf, parseSettings } from './settings.mts';
import { TASK_WORKFLOW } from './server.mts';
import { startPause } from './start-pause.mts';

/** The reason a Ready task waits while the board is full. */
const NO_SLOT = 'no free slot';
/** The reason a Ready task is not started again under the same Ready stamp. */
const OWNER_HELD = 'the owner cancelled it';

const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];
/** Whether the run has ended; a queued, running or paused one has not. */
function finished(run: RunInfo): boolean {
  return ENDED.includes(run.status);
}

/** The slots in use: the open, unarchived issues whose Status is "In progress", whoever works on them. */
export function countInProgress(items: readonly BoardItem[]): number {
  return items.filter((item) => inProgress(item) && item.content.state === 'OPEN' && !item.isArchived).length;
}

/** The run key of a Ready item, or null when its Status is not Ready or has no stamp. */
function readyKey(item: BoardItem): string | null {
  const status = item.status;
  if (status === null || status.name !== 'Ready') return null;
  return runKey({
    repo: item.content.repository.nameWithOwner,
    issue: item.content.number,
    attempt: item.attempt?.number ?? 1,
    ready: status.updatedAt,
  });
}

/** What the keys of all start runs of the item begin with, whatever Ready stamp they were started under. */
const startsOf = (item: BoardItem): string =>
  `${launchKey(item.content.repository.nameWithOwner, item.content.number, 1)} ready `;

/** The board's runs by tag and every start run of its Ready items, each once. */
async function readRuns(io: Io, board: string, items: BoardItem[]): Promise<RunInfo[]> {
  const tag = canonicalBoard(board)?.url ?? board;
  const keys = new Set<string>();
  for (const item of items) {
    if (readyKey(item) !== null) keys.add(startsOf(item));
  }
  const pages = await Promise.all([
    io.runs({ workflow: TASK_WORKFLOW, tag, statuses: [] }),
    ...[...keys].map((keyPrefix) => io.runs({ workflow: TASK_WORKFLOW, keyPrefix, statuses: [] })),
  ]);
  const byId = new Map<string, RunInfo>();
  for (const page of pages) for (const run of page) byId.set(run.id, run);
  return [...byId.values()];
}

/** Whether the body names a "Ready to start when" condition a person must confirm: today's start-condition pattern. */
function hasStartCondition(body: string): boolean {
  const match = /\*\*Ready to start when:\*\*([^\n]*(?:\n(?!\n)[^\n]*)*)/.exec(body);
  if (match === null) return false;
  const text = (match[1] as string)
    .trim()
    .toLowerCase()
    .replace(/[.\s]+$/, '');
  return !(text === '' || text === 'no conditions' || text === 'none');
}

/** Whether the item is Ready, and when it is not, the report's reason; the Ready rule's three conditions, in order. */
function notReadyReason(item: BoardItem): string | null {
  if (item.isArchived) return 'not-task';
  if (item.content.state !== 'OPEN') return 'closed';
  if (!keyed(item)) return 'not-task';
  const blockers = item.content.blockedBy.nodes.filter((blocker) => blocker.state === 'OPEN');
  if (blockers.length > 0) return `blocker-open:${blockers.map((blocker) => `#${blocker.number}`).join(',')}`;
  if (item.status?.name === 'Ready') return null;
  if (item.status?.name === 'Backlog' && hasStartCondition(item.content.body)) return 'waiting-for-ready';
  return 'not-ready';
}

/** The reason a Ready item is not started by this filter, or null when it is a start candidate. */
function startReason(item: BoardItem): string | null {
  const notReady = notReadyReason(item);
  if (notReady !== null) return notReady;
  const overflow = overflowNames(item);
  if (overflow.length > 0) return `overflow:${overflow.join(',')}`;
  const taken = takenReasons(item, true);
  return taken.length > 0 ? `taken:${taken.join(',')}` : null;
}

/** Today's start order: repository `nameWithOwner` without case, then issue number. */
function byStartOrder(a: BoardItem, b: BoardItem): number {
  const left = a.content.repository.nameWithOwner.toLowerCase();
  const right = b.content.repository.nameWithOwner.toLowerCase();
  if (left !== right) return left < right ? -1 : 1;
  return a.content.number - b.content.number;
}

/**
 * The Ready rule and the start guards, in today's order: the board's start candidates and every other item with the
 * reason it is not one. Trust and the repository's T3 project need the agent and a fresh read, so Start applies them;
 * `settings` is part of the interface and no rule here reads it.
 */
export function readyItems(
  board: BoardRead,
  _settings: Settings,
): { start: BoardItem[]; skipped: { item: BoardItem; reason: string }[] } {
  const start: BoardItem[] = [];
  const skipped: { item: BoardItem; reason: string }[] = [];
  for (const item of board.items) {
    const reason = startReason(item);
    if (reason === null) start.push(item);
    else skipped.push({ item, reason });
  }
  start.sort(byStartOrder);
  return { start, skipped };
}

/** What the item's run key answers: the try to start, or the reason no try is available. */
type TryRead = { kind: 'try'; value: number } | { kind: 'held'; reason: string };

/** The try the item's run key starts with, or why none: a run under it is unfinished or a person cancelled one. */
function tryRead(runs: RunInfo[], item: BoardItem): TryRead {
  const base = readyKey(item);
  if (base === null) return { kind: 'held', reason: 'not Ready' };
  const mine = runs.filter((run) => run.key === base || run.key.startsWith(`${base} try `));
  if (mine.some((run) => run.status === 'cancelled')) return { kind: 'held', reason: OWNER_HELD };
  if (!mine.every(finished)) return { kind: 'held', reason: 'a run under the key is unfinished' };
  return { kind: 'try', value: mine.length + 1 };
}

/** The fresh reads Start decides on: the board's items, the runs under its Ready keys, and the agent's login. */
interface StartSources {
  items: BoardItem[];
  runs: RunInfo[];
  agent: string;
  /** When they were read. */
  now: string;
}

async function readStartSources(deps: Deps, io: Io, board: string): Promise<StartSources> {
  const [{ items }, agent] = await Promise.all([readBoardItems(deps, board), agentLogin(deps.gh)]);
  return { items, runs: await readRuns(io, board, items), agent, now: deps.now().toISOString() };
}

/** The whole-board gap that skips Start: a board field, or a settings block this read finds incomplete. */
function wholeBoardGap(board: BoardRead): string | null {
  if ('gap' in board.fields) return board.fields.gap;
  const gaps = parseSettings(board.readme).gaps;
  return gaps.length === 0 ? null : gapMessage(gaps[0]!);
}

/** Whether the issue's author and every editor are the agent or the owner of its repository; an incomplete read fails. */
function trustedBy(item: BoardItem, agent: string): boolean {
  return trustReason(item, agent) === null;
}

/** The ordinary start payload of one Ready item. */
function payloadOf(ctx: TickCtx, item: BoardItem, project: string): OrdinaryInput {
  return {
    board: canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url,
    repo: item.content.repository.nameWithOwner,
    issue: item.content.number,
    attempt: 1,
    ready: item.status!.updatedAt,
    project,
    admittedBy: ctx.runId,
  };
}

/** The start of one Ready item: the key and run id, the reason it did not start, or the failure that ended the part. */
type ItemStart = { kind: 'started'; key: string; runId: string } | { kind: 'skipped'; reason: string };

/** The branch the start run would claim for the item. */
function branchOf(item: BoardItem): string {
  const { number, title, body } = item.content;
  return branchName({ number, title, body, phase: item.phase?.name ?? null });
}

/** Why the item cannot start on this machine: its branch is left here, or git cannot say; null when it can. */
function* localReason(ctx: TickCtx, item: BoardItem, project: string): Generator<Op, string | null, unknown> {
  const branch = branchOf(item);
  const found = yield* attempt(`local ${issueName(item)} ${boardKey(ctx.board.ref.url)}`, () =>
    localBranch(ctx.deps, project, branch),
  );
  if (isFailure(found)) return found.failed;
  const reason = leftBranchReason(branch, found);
  if (reason === null) return null;
  yield* tellOwner(ctx, 'left', item, {
    attempt: 1,
    thread: null,
    key: `left branch ${branch}`,
    reason: 'the task could not be started',
    need: LEFT_BRANCH_NEED,
    text: reason,
  });
  return reason;
}

/** The report's reason of an item run whose item names no skill. */
export const NO_RUN_LINE = 'no-run-line';

/** Holds an item run without a run line, which takes no slot, and tells the owner which line to add. */
function* unnamedReason(ctx: TickCtx, item: BoardItem): Generator<Op, string | null, unknown> {
  const kind = itemKind(item);
  if (kind === null || runLine(item.content.body) !== null) return null;
  yield* tellOwner(ctx, 'run-line', item, {
    attempt: 1,
    thread: null,
    key: NO_RUN_LINE,
    reason: 'the item names no skill to run',
    need: runLineNeed(kind),
    text: 'no run line on the second line',
  });
  return NO_RUN_LINE;
}

/** Whether the owner named this very item in the command that started the tick. */
const hinted = (ctx: TickCtx, item: BoardItem): boolean =>
  ctx.input.trigger === 'hand' && ctx.input.issue?.toLowerCase() === issueName(item).toLowerCase();

/** Starts one Ready item under its next try; the caller counts and reports it. */
function* startOne(
  ctx: TickCtx,
  item: BoardItem,
  project: string,
  { runs, now }: StartSources,
): Generator<Op, ItemStart | StoreFailure, unknown> {
  const attemptNumber = item.attempt?.number ?? 1;
  if (attemptNumber !== 1) return { kind: 'skipped', reason: `attempt ${attemptNumber} needs a restart` };
  const repo = item.content.repository.nameWithOwner;
  const subject = `start-thread ${issueName(item)} ${boardKey(ctx.board.ref.url)}`;
  const threads = yield* attempt(subject, () =>
    launchKeyThreads(ctx.deps.t3, project, launchKey(repo, item.content.number, attemptNumber)),
  );
  if (isFailure(threads)) return threads;
  if (threads.length > 0) return { kind: 'skipped', reason: `taken:thread:${threads.join(',')}` };
  const read = tryRead(runs, item);
  if (read.kind === 'held') return { kind: 'skipped', reason: read.reason };
  const pause = hinted(ctx, item)
    ? null
    : startPause(
        runs.filter((run) => run.key.startsWith(startsOf(item))),
        now,
      );
  if (pause !== null) return { kind: 'skipped', reason: pause };
  const held = (yield* unnamedReason(ctx, item)) ?? (yield* localReason(ctx, item, project));
  if (held !== null) return { kind: 'skipped', reason: held };
  return yield* startNow(ctx, item, project, read.value);
}

/** Starts the run, after a last look that the board still names this server. */
function* startNow(
  ctx: TickCtx,
  item: BoardItem,
  project: string,
  tryNumber: number,
): Generator<Op, ItemStart | StoreFailure, unknown> {
  // The start's own fresh check: a board that stopped naming this server after the preflight starts no run.
  const ours = yield* attempt(`start-ours ${issueName(item)} ${boardKey(ctx.board.ref.url)}`, () =>
    stillOurs(ctx.deps, ctx.board.ref.id),
  );
  if (isFailure(ours)) return ours;
  if (!ours) return { kind: 'skipped', reason: 'the board no longer names this server' };
  const payload = payloadOf(ctx, item, project);
  const key = runKey(payload, tryNumber);
  const answer = yield* startRun(`start ${issueName(item)} ${boardKey(ctx.board.ref.url)}`, {
    workflow: TASK_WORKFLOW,
    payload,
    key,
    subject: `https://github.com/${payload.repo}/issues/${payload.issue}`,
  });
  return isFailure(answer) ? answer : { kind: 'started', key, runId: answer.runId };
}

/** The T3 project folder of every repository of the candidates, or the gap reason that skips its items. */
function* projectFolders(
  ctx: TickCtx,
  repos: string[],
): Generator<Op, { folders: Map<string, string>; gaps: Map<string, string> } | StoreFailure, unknown> {
  const folders = new Map<string, string>();
  const gaps = new Map<string, string>();
  for (const repo of repos) {
    const subject = `start-project ${repo} ${boardKey(ctx.board.ref.url)}`;
    const folder = yield* attempt(subject, (io) => readProjectEntry(ctx.deps, io.store, repo));
    if (isFailure(folder)) return folder;
    if (folder === null) gaps.set(repo, `no-project:${repo}`);
    else folders.set(repo, folder);
  }
  return { folders, gaps };
}

/** The hand tick's hint first in the report, or its own line when the board holds no such issue. */
function withHint(ctx: TickCtx, report: StartReportItem[]): StartReportItem[] {
  if (ctx.input.trigger !== 'hand' || ctx.input.issue === undefined) return report;
  const hint = ctx.input.issue;
  const at = report.findIndex((line) => line.issue.toLowerCase() === hint.toLowerCase());
  if (at < 0) return [{ issue: hint, started: false, reason: 'not on the board' }, ...report];
  return [report[at]!, ...report.slice(0, at), ...report.slice(at + 1)];
}

/** One line of Start's report. */
type StartReportItem = StartReport['report'][number];

/** The preflight's first gap message of a repository it refused, or `gap:<repo>` when the read gave none. */
function repoGapReason(repo: string, gapped: string[], repoGaps: RepoGaps[]): string | undefined {
  if (!gapped.includes(repo)) return undefined;
  return repoGaps.find((gaps) => gaps.repo === repo)?.gaps[0] ?? `gap:${repo}`;
}

/** Why a Ready candidate is held back before a start is tried: its repository or project gap, its trust, a full board. */
function holdReason(
  item: BoardItem,
  repoGap: string | undefined,
  projectGap: string | undefined,
  agent: string,
  used: number,
  max: number,
): string | null {
  if (repoGap !== undefined) return repoGap;
  if (projectGap !== undefined) return projectGap;
  if (!trustedBy(item, agent)) return 'untrusted';
  return used >= max ? NO_SLOT : null;
}

/**
 * The Ready rule and the starts its free slots allow: the board read fresh, the project and trust guards, the
 * items in progress, and one run per Ready task in today's order while the count is below `maxParallel`. A failed run lookup
 * starts nothing, and the hand tick's hint only orders the report.
 */
export function* start(ctx: TickCtx): Generator<Op, StartResult, unknown> {
  if (ctx.boardGaps.length > 0 || wholeBoardGap(ctx.board) !== null) return { started: [], report: [] };
  const board = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  const sources = yield* attempt(`start-read ${boardKey(board)}`, (io) => readStartSources(ctx.deps, io, board));
  if (isFailure(sources)) return sources;
  const fresh: BoardRead = { ...ctx.board, items: sources.items };
  const candidates = readyItems(fresh, ctx.settings);
  const projects = yield* projectFolders(ctx, [
    ...new Set(candidates.start.map((item) => item.content.repository.nameWithOwner)),
  ]);
  if (isFailure(projects)) return projects;
  const report: StartReportItem[] = candidates.skipped.map(({ item, reason }) => ({
    issue: issueName(item),
    started: false,
    reason,
  }));
  const started: StartReport['started'] = [];
  const max = maxParallelOf(ctx.settings);
  let used = countInProgress(sources.items);
  for (const item of candidates.start) {
    const issue = issueName(item);
    const repo = item.content.repository.nameWithOwner;
    const repoGap = repoGapReason(repo, ctx.gapped, ctx.repoGaps);
    const reason = holdReason(item, repoGap, projects.gaps.get(repo), sources.agent, used, max);
    if (reason !== null) {
      report.push({ issue, started: false, reason });
      continue;
    }
    const outcome = yield* startOne(ctx, item, projects.folders.get(repo)!, sources);
    if (isFailure(outcome)) return outcome;
    if (outcome.kind === 'skipped') {
      report.push({ issue, started: false, reason: outcome.reason });
      continue;
    }
    used += 1;
    started.push({ issue, key: outcome.key, runId: outcome.runId });
    report.push({ issue, started: true });
  }
  return { started, report: withHint(ctx, report) };
}
