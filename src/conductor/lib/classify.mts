import { agentLogin, readComments, readLabelEvents } from './board.mts';
import type {
  BoardItem,
  BoardRead,
  Deps,
  IssueComment,
  ItemRead,
  RunInfo,
  RunRecord,
  RunsReader,
  Store,
  Takeover,
} from './conductor.types.mts';
import { readTakeovers } from './owner.mts';
import { canonicalBoard } from './run-key.mts';
import { threadShow } from './server.mts';

/** The task run's workflow, whose runs the board lists for the classifier. */
const TASK_WORKFLOW = 'project-conductor-task';
/** A run's statuses before its end. */
const UNFINISHED = ['running', 'waiting', 'paused'];
/** The store prefix of the task runs' records. */
const RECORD = 'project-conductor/run/';
/** The launch key a run's key or title begins with: `<repo>#<n> attempt <n>`, then its Ready stamp or restart. */
const LAUNCH_KEY = /^(\S+)#(\d+) attempt (\d+)(?:\s|$)/;
/** The first line of the agent's restart comment and of its completion comment. */
const RESTART_HEAD = 'Run restarted by the conductor.';
const RESTART_DONE = 'Run restart complete.';
const BLOCKED = 'blocked';

/** Whether a record shows the run held a claim: a claim intent, a restart proof's claim, or a verified restart. */
function holdsClaim(rec: RunRecord): boolean {
  if (rec.claim !== 'none') return true;
  return rec.isRestart && (rec.ownerCancel === true || rec.takeover === true);
}

/** Whether `a` is the newer record: a later attempt, then the later Ready stamp or restart comment. */
function newer(a: RunRecord, b: RunRecord): boolean {
  if (a.attempt !== b.attempt) return a.attempt > b.attempt;
  if (a.restart !== undefined || b.restart !== undefined) {
    if (a.restart === undefined) return false;
    if (b.restart === undefined) return true;
    return a.restart > b.restart;
  }
  return (a.ready ?? '') > (b.ready ?? '');
}

/**
 * The authoritative run record of an item: the newest of its runs that recorded a claim intent, passed a restart
 * proof, or is a restart run whose cleanup posted the takeover record. An older record is superseded by the first
 * claim intent of a newer run, and never authorizes a write again.
 */
export function authoritative(
  records: { runId: string; record: RunRecord }[],
): { runId: string; record: RunRecord } | null {
  let best: { runId: string; record: RunRecord } | null = null;
  for (const candidate of records) {
    if (!holdsClaim(candidate.record)) continue;
    if (best === null || newer(candidate.record, best.record)) best = candidate;
  }
  return best;
}

/**
 * Whether the authoritative record speaks for the board's current claim: no other run of the item is unfinished, and
 * its attempt is the board's Attempt, or the board's Attempt is empty and the record is of attempt 1 (a claim stopped
 * or cancelled between its writes, whether or not the agent is still assigned).
 */
export function forCurrentClaim(rec: RunRecord, item: BoardItem, otherUnfinished: boolean): boolean {
  if (otherUnfinished) return false;
  const attempt = item.attempt?.number ?? null;
  return attempt === null ? rec.attempt === 1 : rec.attempt === attempt;
}

/** The attempt a run's key or title names; null for a run whose key and title name none. */
function launchOf(run: RunInfo): { repo: string; issue: number; attempt: number } | null {
  for (const text of [run.key, run.title]) {
    const m = LAUNCH_KEY.exec(text);
    if (m !== null) return { repo: m[1]!, issue: Number(m[2]), attempt: Number(m[3]) };
  }
  return null;
}

/** Whether the run belongs to the item. */
function namesIssue(run: RunInfo, repo: string, issue: number): boolean {
  const launch = launchOf(run);
  return launch !== null && launch.repo === repo && launch.issue === issue;
}

/** Whether the run is still running, waiting or paused. */
function unfinished(run: RunInfo): boolean {
  return UNFINISHED.includes(run.status);
}

/** The board's current Attempt, or 1 when it is empty, as Repair's launch key reads it. */
function attemptOf(item: BoardItem): number {
  return item.attempt?.number ?? 1;
}

/** Whether a run of the item other than `except` is unfinished; no record of the current claim may ignore one. */
function otherUnfinished(read: ItemRead, except: string): boolean {
  return read.runs.some((run) => unfinished(run) && run.id !== except);
}

/** Whether the record is the item's authoritative one and speaks for the board's current claim. */
function recordForClaim(read: ItemRead, candidate: { runId: string; record: RunRecord }): boolean {
  const auth = authoritative(read.records);
  if (auth === null || auth.runId !== candidate.runId) return false;
  return forCurrentClaim(candidate.record, read.item, otherUnfinished(read, candidate.runId));
}

/** Whether a takeover comment's attempt names the board's attempt, when the item has no run record to check. */
function attemptOnly(t: Takeover, item: BoardItem): boolean {
  const attempt = item.attempt?.number ?? null;
  return attempt === null ? t.attempt === 1 : t.attempt === attempt;
}

/**
 * Row 1's takeover comment: with a run record it protects only when its `Run:` line names the run whose record is for
 * the current claim; with no run record at all the attempt alone decides. A comment naming an earlier claim of the
 * item protects nothing.
 */
function takeoverProtection(
  read: ItemRead,
): { protects: false } | { protects: true; runId?: string; record?: RunRecord } {
  if (read.comments === null) return { protects: false };
  for (const t of readTakeovers(read.comments)) {
    if (read.records.length === 0) {
      if (attemptOnly(t, read.item)) return { protects: true };
      continue;
    }
    const named = read.records.find((r) => r.runId === t.runId);
    if (named !== undefined && recordForClaim(read, named)) {
      return { protects: true, runId: named.runId, record: named.record };
    }
  }
  return { protects: false };
}

/** Row 1's other half: the authoritative record says the owner cancelled a run holding a claim or took it over. */
function markedProtection(read: ItemRead): { runId: string; record: RunRecord } | null {
  const auth = authoritative(read.records);
  if (auth === null) return null;
  const marked = auth.record.ownerCancel === true || auth.record.takeover === true;
  return marked && recordForClaim(read, auth) ? auth : null;
}

/** Row 2: an unfinished run of the current attempt, or an unfinished restart run of the one after it. */
function openRun(read: ItemRead): RunInfo | null {
  const current = attemptOf(read.item);
  for (const candidate of read.runs) {
    if (!unfinished(candidate)) continue;
    const attempt = launchOf(candidate)?.attempt;
    if (attempt === current || attempt === current + 1) return candidate;
  }
  return null;
}

/** Whether the agent's comment with this first line and `Attempt: <attempt>` second line is on the issue. */
function commentFor(comments: IssueComment[], head: string, attempt: number): boolean {
  return comments.some((c) => {
    const lines = c.body.replace(/\r\n/g, '\n').split('\n');
    return (lines[0] ?? '').replace(/\r$/, '') === head && (lines[1] ?? '').trim() === `Attempt: ${attempt}`;
  });
}

/** Whether the item carries the `blocked` label, as its one-page item read shows it. */
function blocked(item: BoardItem): boolean {
  return item.content.labels.nodes.some((label) => label.name === BLOCKED);
}

/** Whether the restart run of `attempt` recorded its step-14 decision on `blocked`. */
function decided(read: ItemRead, attempt: number): boolean {
  return read.records.some(
    (r) => r.record.isRestart && r.record.attempt === attempt && r.record.labelDecision !== undefined,
  );
}

/**
 * Row 3: an unfinished restart of the board's Attempt or the one after it, with no unfinished run. Its restart
 * comment is there and it has no completion comment, or its completion comment while `blocked` is still set and no
 * step-14 decision is recorded.
 */
function unfinishedRestart(read: ItemRead): boolean {
  if (read.comments === null) return false;
  const current = attemptOf(read.item);
  for (const attempt of [current, current + 1]) {
    if (!commentFor(read.comments, RESTART_HEAD, attempt)) continue;
    if (!commentFor(read.comments, RESTART_DONE, attempt)) return true;
    if (blocked(read.item) && !decided(read, attempt)) return true;
  }
  return false;
}

/** Row 4: an ended run of the current claim, known by the authoritative record. */
function endedProtection(read: ItemRead): { runId: string; record: RunRecord } | null {
  const auth = authoritative(read.records);
  return auth !== null && recordForClaim(read, auth) ? auth : null;
}

/**
 * Which of "Protections come before Repair, Stuck and restarts" holds for the item's current attempt; the first that
 * holds decides. 1: a takeover record or the owner's mark on the authoritative record — explained; 2: an unfinished run
 * of the current attempt or the next — left to the run; 3: an unfinished restart with no unfinished run — Restart
 * alone decides; 4: an ended run of the current claim — the ended-run rules decide; 5: no run of the current attempt.
 */
export function classify(read: ItemRead): { row: 1 | 2 | 3 | 4 | 5; runId?: string; record?: RunRecord } {
  const takeover = takeoverProtection(read);
  if (takeover.protects) {
    return takeover.runId === undefined ? { row: 1 } : { row: 1, runId: takeover.runId, record: takeover.record };
  }
  const marked = markedProtection(read);
  if (marked !== null) return { row: 1, runId: marked.runId, record: marked.record };
  const open = openRun(read);
  if (open !== null) {
    const record = read.records.find((r) => r.runId === open.id)?.record;
    return record === undefined ? { row: 2, runId: open.id } : { row: 2, runId: open.id, record };
  }
  if (unfinishedRestart(read)) return { row: 3 };
  const ended = endedProtection(read);
  return ended === null ? { row: 5 } : { row: 4, runId: ended.runId, record: ended.record };
}

/** `t3 thread show` reduced to the item's thread: null without a thread, `archived`, `missing` or `unknown`. */
async function readThread(deps: Deps, id: string | undefined): Promise<ItemRead['thread']> {
  if (id === undefined || id === '') return null;
  try {
    const show = await threadShow(deps.t3, id);
    return show.archived ? 'archived' : show;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return /not found|thread_not_found|no such thread/i.test(text) ? 'missing' : 'unknown';
  }
}

/** A stored value that is a run record; the store's failure value is no record. */
function isRecordValue(value: unknown): value is RunRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !('failed' in value);
}

/** Whether the record was written for the board. */
function onBoard(rec: RunRecord, board: string): boolean {
  return (canonicalBoard(rec.board)?.url ?? rec.board) === board;
}

/**
 * Every run record of the board, once. A failed store read throws, so the phase that called `readItems` reports it
 * instead of judging an item from a partial read.
 */
async function readRecords(store: Store, board: string): Promise<{ runId: string; record: RunRecord }[]> {
  const entries = await store.entries(RECORD);
  if (!Array.isArray(entries)) throw new Error(entries.failed);
  const found: { runId: string; record: RunRecord }[] = [];
  for (const entry of entries) {
    if (!isRecordValue(entry.value) || !onBoard(entry.value, board)) continue;
    found.push({ runId: entry.key.slice(RECORD.length), record: entry.value });
  }
  return found;
}

/** The board's task runs, every status: the run list the classifier reads the unfinished and ended runs from. */
function readTaskRuns(io: { runs: RunsReader }, board: string): Promise<RunInfo[]> {
  return io.runs({ workflow: TASK_WORKFLOW, tag: board, statuses: [] });
}

/**
 * Whether the item is claimed: its Status is "In progress", it holds a claim field, the agent is assigned, or a run or
 * run record of the board names its issue. A claim the owner moved off "In progress" or unassigned still counts.
 */
function claimed(
  item: BoardItem,
  agent: string,
  runs: RunInfo[],
  records: { runId: string; record: RunRecord }[],
): boolean {
  if (item.status?.name === 'In progress') return true;
  if (item.attempt !== null || item.runPhase !== null) return true;
  if ((item.runThread?.text ?? '') !== '') return true;
  if (item.content.assignees.nodes.some((node) => node.login === agent)) return true;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  return (
    runs.some((run) => namesIssue(run, repo, issue)) ||
    records.some((r) => r.record.repo === repo && r.record.issue === issue)
  );
}

/** What one claimed item's reads give: its comments filtered to the agent's own, its label events, its runs and its records. */
async function readOne(
  deps: Deps,
  item: BoardItem,
  agent: string,
  runs: RunInfo[],
  records: { runId: string; record: RunRecord }[],
): Promise<ItemRead> {
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const [comments, labelEvents, thread] = await Promise.all([
    readComments(deps, repo, issue),
    readLabelEvents(deps, repo, issue),
    readThread(deps, item.runThread?.text),
  ]);
  return {
    item,
    comments: comments === null ? null : comments.filter((c) => c.author === agent),
    labelEvents,
    runs: runs.filter((run) => namesIssue(run, repo, issue)),
    records: records.filter((r) => r.record.repo === repo && r.record.issue === issue),
    thread,
  };
}

/**
 * One `ItemRead` per claimed item of the board, and the agent's own comments. A failed comment or label event read is
 * null, a failed thread read `unknown`, and a failed run list or run record read throws, so the phase reports it.
 */
export async function readItems(
  deps: Deps,
  io: { store: Store; runs: RunsReader },
  board: BoardRead,
): Promise<ItemRead[]> {
  const boardUrl = canonicalBoard(board.ref.url)?.url ?? board.ref.url;
  const [agent, runs, records] = await Promise.all([
    agentLogin(deps.gh),
    readTaskRuns(io, boardUrl),
    readRecords(io.store, boardUrl),
  ]);
  const items = board.items.filter((item) => claimed(item, agent, runs, records));
  return Promise.all(items.map((item) => readOne(deps, item, agent, runs, records)));
}
