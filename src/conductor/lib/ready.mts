import { agentLogin, launchKeyThreads, readBoardItems } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  Deps,
  InUseRead,
  Io,
  Op,
  OrdinaryInput,
  RepoGaps,
  RunInfo,
  RunLeaveOut,
  RunRecord,
  Settings,
  StartReport,
  StartResult,
  Store,
  StoreFailure,
  ThreadState,
  TickCtx,
} from './conductor.types.mts';
import { attempt, isFailure, startRun } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { readProjectEntry } from './projects.mts';
import { boardKey, canonicalBoard, launchKey, runKey } from './run-key.mts';
import { gapMessage, parseSettings } from './settings.mts';
import { TASK_WORKFLOW, threadShow } from './server.mts';

const TASK_KEY = /^<!-- task: [a-z0-9-]+\/[a-z0-9-]+\/[0-9]+ -->$/;
const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const TRUSTED_ASSOCIATIONS = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const OVERFLOW_LISTS = [
  'assignees',
  'labels',
  'blockedBy',
  'linkedBranches',
  'closedByPullRequestsReferences',
] as const;
const RECORD_PREFIX = 'project-conductor/run/';
/** The reason a Ready task waits while the board is full. */
const NO_SLOT = 'no free slot';
/** The reason a Ready task is not started again under the same Ready stamp. */
const OWNER_HELD = 'the owner cancelled or stopped it';

const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];
const LAUNCH_KEY = /^(\S+)#(\d+)(?:\s|$)/;

/** Whether the run has ended; a queued, running or paused one has not. */
function finished(run: RunInfo): boolean {
  return ENDED.includes(run.status);
}

/** The repository and issue a run names, from its key or, when it has no key, its title. */
function issueOf(run: RunInfo): { repo: string; issue: number } | null {
  for (const text of [run.key, run.title]) {
    const m = LAUNCH_KEY.exec(text);
    if (m !== null) return { repo: m[1]!, issue: Number(m[2]) };
  }
  return null;
}

/** Whether the item is assigned to the agent; an assignment list cut by its page may hide the agent. */
function assignedTo(item: BoardItem, agent: string | undefined): boolean {
  const { totalCount, nodes } = item.content.assignees;
  if (agent === undefined) return totalCount > 0 || nodes.length > 0;
  return nodes.some((n) => n.login === agent) || totalCount > nodes.length;
}

/** Whether the thread the item names is settled or archived; a thread the read lacked is unknown and counts. */
function threadTaken(item: BoardItem, threads: Map<string, ThreadState>): boolean {
  const id = item.runThread?.text ?? '';
  if (id === '') return false;
  const state = threads.get(id) ?? 'unknown';
  return state === 'settled' || state === 'archived';
}

/** The item holds a slot by itself: an open issue assigned to the agent or naming a live thread. */
function holdsByItem(item: BoardItem, read: InUseRead): boolean {
  if (item.content.state !== 'OPEN' || item.isArchived) return false;
  if (threadTaken(item, read.threads)) return false;
  return assignedTo(item, read.agent) || (item.runThread?.text ?? '') !== '';
}

/** The item of the board an issue belongs to; a run and the item are told apart by the repository and the number. */
function itemOfIssue(read: InUseRead, at: { repo: string; issue: number }): BoardItem | undefined {
  return read.items.find(
    (item) => item.content.repository.nameWithOwner === at.repo && item.content.number === at.issue,
  );
}

/**
 * The key an unfinished run adds to the count: its board item, the issue it names when the board read no longer holds
 * it, or the run itself when it names nothing; null for the item a recount leaves out.
 */
function countedKeyOf(read: InUseRead, run: RunInfo, leaveOut: RunLeaveOut | undefined): string | null {
  const at = issueOf(run);
  if (at === null) return `run:${run.id}`;
  const item = itemOfIssue(read, at);
  if (item === undefined) return `issue:${at.repo}#${at.issue}`;
  return item.id === leaveOut?.item ? null : item.id;
}

/**
 * The distinct items in use: each open, unarchived item assigned to the agent (or, without an agent, assigned at all)
 * or naming a thread that is not settled or archived, and every item an unfinished run names, queued and paused runs
 * included. An item the board no longer holds still counts through its unfinished run; `leaveOut` drops the run and
 * the item of a recount.
 */
export function inUse(read: InUseRead, leaveOut?: RunLeaveOut): number {
  const counted = new Set<string>();
  for (const item of read.items) {
    if (item.id !== leaveOut?.item && holdsByItem(item, read)) counted.add(item.id);
  }
  for (const run of read.runs) {
    if (finished(run) || run.id === leaveOut?.runId) continue;
    const key = countedKeyOf(read, run, leaveOut);
    if (key !== null) counted.add(key);
  }
  return counted.size;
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

/** The board's runs by tag and under every Ready item's run key, each once. */
export async function readRuns(io: Io, board: string, items: BoardItem[], readyKeys: string[]): Promise<RunInfo[]> {
  const tag = canonicalBoard(board)?.url ?? board;
  const keys = new Set(readyKeys);
  for (const item of items) {
    const key = readyKey(item);
    if (key !== null) keys.add(key);
  }
  const pages = await Promise.all([
    io.runs({ workflow: TASK_WORKFLOW, tag, statuses: [] }),
    ...[...keys].map((keyPrefix) => io.runs({ workflow: TASK_WORKFLOW, keyPrefix, statuses: [] })),
  ]);
  const byId = new Map<string, RunInfo>();
  for (const page of pages) for (const run of page) byId.set(run.id, run);
  return [...byId.values()];
}

/** The state of every thread the items name; a thread that cannot be read is `unknown`. */
export async function readThreads(deps: Deps, items: BoardItem[]): Promise<Map<string, ThreadState>> {
  const ids = [...new Set(items.map((item) => item.runThread?.text ?? '').filter((id) => id !== ''))];
  const states = await Promise.all(
    ids.map(async (id): Promise<[string, ThreadState]> => {
      try {
        const show = await threadShow(deps.t3, id);
        return [id, show.archived ? 'archived' : show.settled ? 'settled' : 'live'];
      } catch {
        return [id, 'unknown'];
      }
    }),
  );
  return new Map(states);
}

/** A fresh slot read: the board's items, the states of their threads, the runs that may hold a slot, and the agent. */
interface SlotRead {
  items: BoardItem[];
  threads: Map<string, ThreadState>;
  runs: RunInfo[];
  agent: string;
}

/** The board's slots in use, read fresh: the whole board, its threads and its runs by tag and under its Ready keys. */
async function readSlots(deps: Deps, io: Io, board: string, readyKeys: string[]): Promise<SlotRead> {
  const [read, agent] = await Promise.all([readBoardItems(deps, board), agentLogin(deps.gh)]);
  const [threads, runs] = await Promise.all([
    readThreads(deps, read.items),
    readRuns(io, board, read.items, readyKeys),
  ]);
  return { items: read.items, threads, runs, agent };
}

/**
 * The board's slots in use, read fresh: the whole board, the state of its threads and its unfinished runs by tag and
 * under the Ready items' run keys. A caller that is itself a run leaves out its run and its item.
 */
export async function readInUse(
  deps: Deps,
  io: Io,
  board: string,
  readyKeys: string[],
  leaveOut?: RunLeaveOut,
): Promise<number> {
  return inUse(await readSlots(deps, io, board, readyKeys), leaveOut);
}

/** The first line of an issue body, with one carriage return at its end removed: where a task key or plan marker sits. */
function firstLine(body: string): string {
  return (body.split('\n')[0] ?? '').replace(/\r$/, '');
}

/** Whether the issue is a task in the monitored project: its first line is a task key or a plan marker. */
function keyed(item: BoardItem): boolean {
  const line = firstLine(item.content.body);
  return TASK_KEY.test(line) || PLAN_KEY.test(line);
}

/** Whether the issue is a plan item, which needs no attempt of its own. */
function planMarked(item: BoardItem): boolean {
  return PLAN_KEY.test(firstLine(item.content.body));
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
  if (item.phase?.name === 'Outline') return 'outline';
  const blockers = item.content.blockedBy.nodes.filter((blocker) => blocker.state === 'OPEN');
  if (blockers.length > 0) return `blocker-open:${blockers.map((blocker) => `#${blocker.number}`).join(',')}`;
  if (item.status?.name === 'Ready') return null;
  if (item.status?.name === 'Backlog' && hasStartCondition(item.content.body)) return 'waiting-for-ready';
  return 'not-ready';
}

/** The nested lists the board read cut at a page, so their facts are missing and the item cannot be started. */
function overflowOf(item: BoardItem): string[] {
  return OVERFLOW_LISTS.filter((name) => item.content[name].totalCount > item.content[name].nodes.length);
}

/** The facts that make an item taken; a fork pull request by an account without write access is not one. */
function takenOf(item: BoardItem): string[] {
  const content = item.content;
  const set = (value: { name?: string; text?: string; number?: number } | null): boolean =>
    value !== null && String(value.name ?? value.text ?? value.number ?? '') !== '';
  const closing = content.closedByPullRequestsReferences.nodes.some(
    (pr) => !pr.isCrossRepository || TRUSTED_ASSOCIATIONS.includes(pr.authorAssociation),
  );
  const facts: string[] = [];
  if (content.assignees.totalCount > 0) facts.push('assignee');
  if (set(item.runThread)) facts.push('run-thread');
  if (set(item.attempt)) facts.push('attempt');
  if (set(item.runPhase)) facts.push('run-phase');
  if (content.linkedBranches.totalCount > 0) {
    const names = branchNames(item);
    facts.push(names.length > 0 ? `branch:${names.join(',')}` : 'branch');
  }
  if (closing) facts.push('pr');
  return facts;
}

/** The names of the item's linked branches; a branch the read could not name is dropped. */
function branchNames(item: BoardItem): string[] {
  return item.content.linkedBranches.nodes.flatMap((node) =>
    typeof node.ref?.name === 'string' && node.ref.name !== '' ? [node.ref.name] : [],
  );
}

/** Whether the item is one the tick cannot run yet: a planning item or a plan item, both skipped while Ready. */
function itemRun(item: BoardItem): boolean {
  return item.phase?.name === 'Planning' || planMarked(item);
}

/** The reason a Ready item is not started by this filter, or null when it is a start candidate. */
function startReason(item: BoardItem): string | null {
  const notReady = notReadyReason(item);
  if (notReady !== null) return notReady;
  if (itemRun(item)) return 'skipped:item-run';
  const overflow = overflowOf(item);
  if (overflow.length > 0) return `overflow:${overflow.join(',')}`;
  const taken = takenOf(item);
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

/** Whether a run record says the owner cancelled or stopped the run, so its key starts only on a new Ready stamp. */
function ownerHeld(record: RunRecord | undefined): boolean {
  return record?.ownerCancel === true || record?.ownerStop === true || record?.stopCode === 'owner-stop';
}

/** Whether a run ended before its first claim write, or its leftover release found the claim completely gone. */
function retryable(record: RunRecord | undefined): boolean {
  return record === undefined || record.claim === 'none' || record.release?.done === 'released';
}

/** What the item's run key answers: the try to start, or the reason no try is available. */
type TryRead = { kind: 'try'; value: number } | { kind: 'held'; reason: string };

/**
 * The try the item's run key starts with, or why none: the owner cancelled or stopped it, a run is still unfinished, or
 * a claim it made is not released.
 */
function tryRead(runs: RunInfo[], records: Map<string, RunRecord>, item: BoardItem): TryRead {
  const base = readyKey(item);
  if (base === null) return { kind: 'held', reason: 'not Ready' };
  const prefix = `${base} try `;
  let tries = 0;
  for (const run of runs) {
    if (run.key !== base && !run.key.startsWith(prefix)) continue;
    const record = records.get(run.id);
    if (ownerHeld(record)) return { kind: 'held', reason: OWNER_HELD };
    if (!finished(run)) return { kind: 'held', reason: 'a run under the key is unfinished' };
    if (!retryable(record)) return { kind: 'held', reason: 'the claim is not released' };
    tries += 1;
  }
  return { kind: 'try', value: tries + 1 };
}

/**
 * The try the item's run key starts with: 1 for the plain key, one more than every try that ended before its first
 * claim write or was released, and null when a run under the key is unfinished or the owner cancelled or stopped it.
 */
export function nextTry(runs: RunInfo[], records: Map<string, RunRecord>, item: BoardItem): number | null {
  const read = tryRead(runs, records, item);
  return read.kind === 'try' ? read.value : null;
}

/** Whether a stored value is a run record; the store's failure value is none. */
function isRunRecord(value: unknown): value is RunRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !('failed' in value);
}

/** Every run record of the store by run id; a failed read throws, so Start reports it instead of starting. */
async function readRecords(store: Store): Promise<[string, RunRecord][]> {
  const entries = await store.entries(RECORD_PREFIX);
  if (!Array.isArray(entries)) throw new Error(entries.failed);
  const found: [string, RunRecord][] = [];
  for (const entry of entries) {
    if (isRunRecord(entry.value)) found.push([entry.key.slice(RECORD_PREFIX.length), entry.value]);
  }
  return found;
}

/** A fresh Start read as a step journals it: JSON, so the maps are lists. */
interface StartSources {
  items: BoardItem[];
  threads: [string, ThreadState][];
  runs: RunInfo[];
  records: [string, RunRecord][];
  agent: string;
}

/** The fresh reads Start decides on: the board, its slots, its runs and their records, and the agent's login. */
async function readStartSources(deps: Deps, io: Io, board: string): Promise<StartSources> {
  const slots = await readSlots(deps, io, board, []);
  return {
    items: slots.items,
    threads: [...slots.threads],
    runs: slots.runs,
    records: await readRecords(io.store),
    agent: slots.agent,
  };
}

/** The whole-board gap that skips Start: a board field, or a settings block this read finds incomplete. */
function wholeBoardGap(board: BoardRead): string | null {
  if ('gap' in board.fields) return board.fields.gap;
  const gaps = parseSettings(board.readme).gaps;
  return gaps.length === 0 ? null : gapMessage(gaps[0]!);
}

/** Whether the issue's author and every editor are the agent or the owner of its repository; an incomplete read fails. */
function trustedBy(item: BoardItem, agent: string): boolean {
  const content = item.content;
  const edits = content.userContentEdits;
  if (edits.totalCount !== edits.nodes.length) return false;
  if (edits.nodes.some((edit) => edit.deletedAt !== null)) return false;
  const owner = content.repository.owner.login;
  const logins = [content.author?.login ?? null, ...edits.nodes.map((edit) => edit.editor?.login ?? null)];
  return logins.every((login) => login !== null && (login === agent || login === owner));
}

/** The name a report gives an item: its repository and number. */
function itemName(item: BoardItem): string {
  return `${item.content.repository.nameWithOwner}#${item.content.number}`;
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

/** Starts one Ready item under its next try; the caller counts and reports it. */
function* startOne(
  ctx: TickCtx,
  item: BoardItem,
  project: string,
  runs: RunInfo[],
  records: Map<string, RunRecord>,
): Generator<Op, ItemStart | StoreFailure, unknown> {
  const attemptNumber = item.attempt?.number ?? 1;
  if (attemptNumber !== 1) return { kind: 'skipped', reason: `attempt ${attemptNumber} needs a restart` };
  const repo = item.content.repository.nameWithOwner;
  const subject = `start-thread ${itemName(item)} ${boardKey(ctx.board.ref.url)}`;
  const threads = yield* attempt(subject, () =>
    launchKeyThreads(ctx.deps.t3, project, launchKey(repo, item.content.number, attemptNumber)),
  );
  if (isFailure(threads)) return threads;
  if (threads.length > 0) return { kind: 'skipped', reason: `taken:thread:${threads.join(',')}` };
  const read = tryRead(runs, records, item);
  if (read.kind === 'held') return { kind: 'skipped', reason: read.reason };
  // The start's own fresh check: a board that stopped naming this server after the preflight starts no run.
  const ours = yield* attempt(`start-ours ${itemName(item)} ${boardKey(ctx.board.ref.url)}`, () =>
    stillOurs(ctx.deps, ctx.board.ref.id),
  );
  if (isFailure(ours)) return ours;
  if (!ours) return { kind: 'skipped', reason: 'the board no longer names this server' };
  const payload = payloadOf(ctx, item, project);
  const key = runKey(payload, read.value);
  const answer = yield* startRun(`start ${itemName(item)} ${boardKey(ctx.board.ref.url)}`, {
    workflow: TASK_WORKFLOW,
    payload,
    key,
    subject: `https://github.com/${repo}/issues/${item.content.number}`,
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
  const at = report.findIndex((line) => line.issue === hint);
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
 * The Ready rule and the starts its free slots allow: the board read fresh, the project and trust guards, the in-use
 * count, and one run per Ready task in today's order while the count is below `maxParallel`. A failed run lookup
 * starts nothing, and the hand tick's hint only orders the report.
 */
export function* start(ctx: TickCtx): Generator<Op, StartResult, unknown> {
  if (ctx.boardGaps.length > 0 || wholeBoardGap(ctx.board) !== null) return { started: [], report: [] };
  const board = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  const sources = yield* attempt(`start-read ${boardKey(board)}`, (io) => readStartSources(ctx.deps, io, board));
  if (isFailure(sources)) return sources;
  const fresh: BoardRead = { ...ctx.board, items: sources.items };
  const candidates = readyItems(fresh, ctx.settings);
  const records = new Map(sources.records);
  const count = inUse({
    items: sources.items,
    threads: new Map(sources.threads),
    runs: sources.runs,
    agent: sources.agent,
  });
  const projects = yield* projectFolders(ctx, [
    ...new Set(candidates.start.map((item) => item.content.repository.nameWithOwner)),
  ]);
  if (isFailure(projects)) return projects;
  const report: StartReportItem[] = candidates.skipped.map(({ item, reason }) => ({
    issue: itemName(item),
    started: false,
    reason,
  }));
  const started: StartReport['started'] = [];
  const max = ctx.settings.maxParallel ?? 1;
  let used = count;
  for (const item of candidates.start) {
    const issue = itemName(item);
    const repo = item.content.repository.nameWithOwner;
    const repoGap = repoGapReason(repo, ctx.gapped, ctx.repoGaps);
    const reason = holdReason(item, repoGap, projects.gaps.get(repo), sources.agent, used, max);
    if (reason !== null) {
      report.push({ issue, started: false, reason });
      continue;
    }
    const outcome = yield* startOne(ctx, item, projects.folders.get(repo)!, sources.runs, records);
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
