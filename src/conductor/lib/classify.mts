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
/** The restart key's form after the launch key: ` restart <restart comment id> try <k>`. */
const RESTART_KEY = / attempt [1-9][0-9]* restart [1-9][0-9]* try [1-9][0-9]*$/;
/** The store prefix of the tick's own step-14 decisions, keyed by restart comment id. */
const RESTART_STORE = 'project-conductor/restart/';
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
export function newerRecord(a: RunRecord, b: RunRecord): boolean {
  return newer(a, b);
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
export function launchOf(run: RunInfo): { repo: string; issue: number; attempt: number } | null {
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

/** Row 1's other half: the authoritative record says the owner cancelled a run holding a claim or took it over. */
function markedProtection(read: ItemRead): { runId: string; record: RunRecord } | null {
  const auth = authoritative(read.records);
  if (auth === null) return null;
  const marked = auth.record.ownerCancel === true || auth.record.takeover === true;
  return marked && recordForClaim(read, auth) ? auth : null;
}

/** Whether the run is a restart: its key carries the restart form, or its record says so. */
function restartRun(read: ItemRead, run: RunInfo): boolean {
  if (RESTART_KEY.test(run.key)) return true;
  return read.records.some((r) => r.runId === run.id && r.record.isRestart);
}

/** Row 2: an unfinished run of the current attempt, or an unfinished restart run of the one after it. */
export function openRun(read: ItemRead): RunInfo | null {
  const current = attemptOf(read.item);
  for (const candidate of read.runs) {
    if (!unfinished(candidate)) continue;
    const attempt = launchOf(candidate)?.attempt;
    if (attempt === current) return candidate;
    if (attempt === current + 1 && restartRun(read, candidate)) return candidate;
  }
  return null;
}

/** Whether the item still assigns the agent. */
function assigned(item: BoardItem, agent: string): boolean {
  return item.content.assignees.nodes.some((node) => node.login === agent);
}

/**
 * Row 1's comment rule: its `Attempt:` line equals the board's Attempt, or the board's Attempt is empty, it says 1 and
 * the agent is still assigned (a claim cancelled between its writes). This is the comment's rule; a run record's
 * empty-Attempt exception needs no assignment.
 */
function commentCurrent(t: Takeover, read: ItemRead): boolean {
  const attempt = read.item.attempt?.number ?? null;
  if (attempt === null) return t.attempt === 1 && assigned(read.item, read.agent);
  return t.attempt === attempt;
}

/**
 * Row 1's takeover comment: its attempt must be the current one, and with a run record its `Run:` line must name the
 * run whose record is for the current claim; with no run record at all the attempt alone decides. A comment naming an
 * earlier claim of the item protects nothing.
 */
function takeoverProtection(
  read: ItemRead,
): { protects: false } | { protects: true; runId?: string; record?: RunRecord } {
  // A failed comment read is unknown, so it protects the claim rather than releasing or stopping it.
  if (read.comments === null) return { protects: true };
  for (const t of readTakeovers(read.comments)) {
    if (!commentCurrent(t, read)) continue;
    if (read.records.length === 0) return { protects: true };
    const named = read.records.find((r) => r.runId === t.runId);
    if (named !== undefined && recordForClaim(read, named)) {
      return { protects: true, runId: named.runId, record: named.record };
    }
  }
  return { protects: false };
}

/** Whether the item carries the `blocked` label, as its one-page item read shows it. */
function blocked(item: BoardItem): boolean {
  return item.content.labels.nodes.some((label) => label.name === BLOCKED);
}

/** The id of the agent's comment with this first line and `Attempt: <attempt>` second line, or null. */
function restartCommentId(comments: IssueComment[], head: string, attempt: number): number | null {
  const found = comments.find((c) => {
    const lines = c.body.replace(/\r\n/g, '\n').split('\n');
    return (lines[0] ?? '').replace(/\r$/, '') === head && (lines[1] ?? '').trim() === `Attempt: ${attempt}`;
  });
  return found === undefined ? null : found.id;
}

/**
 * Whether the restart's step-14 decision is recorded: by the restart run's own record, or by the tick's entry in
 * `restart/<restart comment id>` for a restart the tick finished itself.
 */
function decided(read: ItemRead, comment: number, attempt: number): boolean {
  const byRun = read.records.some(
    (r) => r.record.isRestart && r.record.attempt === attempt && r.record.labelDecision !== undefined,
  );
  return byRun || read.restartDecisions.some((d) => d.comment === comment);
}

/**
 * Row 3: an unfinished restart of the board's Attempt or the one after it, with no unfinished run. Its restart
 * comment is there and it has no completion comment, or its completion comment while `blocked` is still set and no
 * step-14 decision is recorded.
 */
function unfinishedRestart(read: ItemRead): boolean {
  if (read.comments === null) return true;
  const current = attemptOf(read.item);
  for (const attempt of [current, current + 1]) {
    const restart = restartCommentId(read.comments, RESTART_HEAD, attempt);
    if (restart === null) continue;
    if (restartCommentId(read.comments, RESTART_DONE, attempt) === null) return true;
    if (blocked(read.item) && !decided(read, restart, attempt)) return true;
  }
  return false;
}

/**
 * The item's authoritative record, when it speaks for the board's current claim: the run whose thread and attempt
 * are the item's. A record of an earlier attempt, or one beside another unfinished run, speaks for no claim.
 */
export function currentClaim(read: ItemRead): { runId: string; record: RunRecord } | null {
  const auth = authoritative(read.records);
  return auth !== null && recordForClaim(read, auth) ? auth : null;
}

/** Row 4: an ended run of the current claim, known by the authoritative record. */
function endedProtection(read: ItemRead): { runId: string; record: RunRecord } | null {
  return currentClaim(read);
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

/** The literal, unescaped text of a regular expression. */
function escapePattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whether the error is T3's own confirmation that this very thread is gone: `thread_not_found`, `thread <id> not
 * found` or `no such thread <id>`. The id must be the complete identifier, not a prefix or a substring of a longer one,
 * so `no such thread thread-10` confirms nothing about `thread-1`. Any other failure, such as a missing
 * configuration file, is an unknown read.
 */
export function threadMissing(text: string, id: string): boolean {
  if (/(?<![A-Za-z0-9_])thread_not_found(?![A-Za-z0-9_])/i.test(text)) return true;
  // The id's own characters delimit it on both sides: no other letter, digit, `_` or `-` may touch it.
  const name = `(?<![A-Za-z0-9_-])${escapePattern(id)}(?![A-Za-z0-9_-])`;
  return new RegExp(`thread ${name}(?: (?:was )?not found|: not found)|no such thread ${name}`, 'i').test(text);
}

/** `t3 thread show` reduced to the item's thread: null without a thread, `archived`, `missing` or `unknown`. */
async function readThread(deps: Deps, id: string | undefined): Promise<ItemRead['thread']> {
  if (id === undefined || id === '') return null;
  try {
    const show = await threadShow(deps.t3, id);
    return show.archived ? 'archived' : show;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return threadMissing(text, id) ? 'missing' : 'unknown';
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

/** Whether the board's task runs are read by the canonical tag; the classifier reads every status. */
function readTaskRuns(io: { runs: RunsReader }, board: string): Promise<RunInfo[]> {
  return io.runs({ workflow: TASK_WORKFLOW, tag: board, statuses: [] });
}

/** One step-14 decision as the tick stored it: `removed` or `kept`, bare or under `decision`. */
function decisionOf(value: unknown): 'removed' | 'kept' | null {
  if (value === 'removed' || value === 'kept') return value;
  const decision = typeof value === 'object' && value !== null ? (value as { decision?: unknown }).decision : undefined;
  return decision === 'removed' || decision === 'kept' ? decision : null;
}

/**
 * The tick's own step-14 decisions, by restart comment id. A failed store read throws, as the run records' does, so the
 * phase reports it instead of treating a recorded decision as absent.
 */
async function readRestartDecisions(store: Store): Promise<{ comment: number; decision: 'removed' | 'kept' }[]> {
  const entries = await store.entries(RESTART_STORE);
  if (!Array.isArray(entries)) throw new Error(entries.failed);
  const found: { comment: number; decision: 'removed' | 'kept' }[] = [];
  for (const entry of entries) {
    const comment = Number(entry.key.slice(RESTART_STORE.length));
    const decision = decisionOf(entry.value);
    if (Number.isInteger(comment) && comment > 0 && decision !== null) found.push({ comment, decision });
  }
  return found;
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

/** What one claimed item's reads give: its own comments, label events, runs, records and the tick's restart decisions. */
async function readOne(
  deps: Deps,
  item: BoardItem,
  agent: string,
  runs: RunInfo[],
  records: { runId: string; record: RunRecord }[],
  restartDecisions: { comment: number; decision: 'removed' | 'kept' }[],
): Promise<ItemRead> {
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const [comments, labelEvents, thread] = await Promise.all([
    readComments(deps, repo, issue),
    readLabelEvents(deps, repo, issue),
    readThread(deps, item.runThread?.text),
  ]);
  const own = comments === null ? null : comments.filter((c) => c.author === agent);
  const ids = new Set((own ?? []).map((c) => c.id));
  return {
    item,
    comments: own,
    labelEvents,
    runs: runs.filter((run) => namesIssue(run, repo, issue)),
    records: records.filter((r) => r.record.repo === repo && r.record.issue === issue),
    thread,
    agent,
    restartDecisions: restartDecisions.filter((d) => ids.has(d.comment)),
  };
}

/**
 * One `ItemRead` per claimed item of the board, the agent's own comments and the tick's restart decisions. A failed
 * comment or label event read is null, a failed thread read `unknown`, and a failed run list, run record list or
 * restart decision read throws, so the phase reports it.
 */
export async function readItems(
  deps: Deps,
  io: { store: Store; runs: RunsReader },
  board: BoardRead,
): Promise<ItemRead[]> {
  const boardUrl = canonicalBoard(board.ref.url)?.url ?? board.ref.url;
  const [agent, runs, records, restartDecisions] = await Promise.all([
    agentLogin(deps.gh),
    readTaskRuns(io, boardUrl),
    readRecords(io.store, boardUrl),
    readRestartDecisions(io.store),
  ]);
  const items = board.items.filter((item) => claimed(item, agent, runs, records));
  return Promise.all(items.map((item) => readOne(deps, item, agent, runs, records, restartDecisions)));
}
