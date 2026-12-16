import { readAllLabels, readComments, rereadIssue } from './board.mts';
import { cancelWith } from './cancel.mts';
import { authoritative, classify, newerRecord } from './classify.mts';
import { endedRuns } from './ended.mts';
import { careChannel, holdChannel } from './claim.mts';
import { attempt, awaitEnd, signalRun } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { isPlanningItem } from './repair.mts';
import { readRecord, recordDeletable } from './run-record.mts';
import { boardKey, canonicalBoard } from './run-key.mts';
import { settleAfterCancel } from './settle.mts';
import { TASK_WORKFLOW } from './server.mts';
import type {
  BoardItem,
  Io,
  IssueComment,
  ItemRead,
  Op,
  RecordItem,
  RunInfo,
  RunRecord,
  Store,
  TickCtx,
} from './conductor.types.mts';

/** The prefixes of the store entries the sweep reads. */
const CANCEL_PREFIX = 'project-conductor/cancel/';
const RECORD_PREFIX = 'project-conductor/run/';
const NOTICE_PREFIX = 'project-conductor/notice/';
/** The statuses of a run that has ended. */
const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];
/** The label an item holds while it waits for the owner. */
const BLOCKED = 'blocked';
/** The pull request associations whose merge is the owner's, beside the agent's own. */
const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];

/** The owner's item, as the owner table reads it: the item, the agent and the run's record. */
interface RowItem {
  read: ItemRead;
  run: RunInfo;
  record: RunRecord;
}

/** The item's repository and issue, `<repo>#<n>`, as every step name reads it. */
function issueName(item: BoardItem): string {
  return `${item.content.repository.nameWithOwner}#${item.content.number}`;
}

/** The board's canonical URL, as the run list tags its runs. */
function boardTag(ctx: TickCtx): string {
  return canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
}

/** The item's subject for one phase's steps: the issue and the board, unique in one tick. */
function subject(ctx: TickCtx, read: ItemRead, phase: string): string {
  return `${phase} ${issueName(read.item)} ${boardKey(ctx.board.ref.url)}`;
}

/** Whether the item still claims: Status "In progress" and the agent assigned. */
function claims(read: ItemRead): boolean {
  const assigned = read.item.content.assignees.nodes.some((node) => node.login === read.agent);
  return read.item.status?.name === 'In progress' && assigned;
}

/** Whether the item carries `blocked`, whatever its case. */
function blocked(read: ItemRead): boolean {
  return read.item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/**
 * Whether the pull request the run waits on is the one that merged: its own branch, in this repository, by a trusted
 * account. A merge of any other pull request, a fork, or an untrusted author ends no wait.
 */
function ownMerge(read: ItemRead, branch: string, number: number | undefined): boolean {
  const repo = read.item.content.repository.nameWithOwner;
  return read.item.content.closedByPullRequestsReferences.nodes.some(
    (pr) =>
      pr.mergedAt !== null &&
      pr.number === number &&
      pr.headRefName === branch &&
      !pr.isCrossRepository &&
      pr.headRepository?.nameWithOwner === repo &&
      (pr.author?.login === read.agent || TRUSTED.includes(pr.authorAssociation)),
  );
}

/** The first lines of the agent's question and answer comments. */
const QUESTION_HEAD = 'Question from the task thread.';
const ANSWER_HEAD = 'Answer from the task thread.';

const commentHead = (comment: IssueComment): string => comment.body.split('\n', 1)[0]!.replace(/\r$/, '');

/** Whether the newest owner handshake comment of this run is an unanswered question. */
function asksOwner(read: ItemRead, run: RunInfo): boolean {
  const start = Date.parse(run.startedAt);
  const handshake = (read.comments ?? []).filter((comment) => {
    const head = commentHead(comment);
    return (
      comment.author === read.agent &&
      Date.parse(comment.createdAt) >= start &&
      (head === QUESTION_HEAD || head === ANSWER_HEAD)
    );
  });
  handshake.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id);
  return handshake[0] !== undefined && commentHead(handshake[0]) === QUESTION_HEAD;
}

/** Whether the run may be at a wait rather than queued for its pool, paused or ended. */
function canWait(run: RunInfo): boolean {
  if (run.status === 'running') return true;
  return run.status === 'waiting' && !(run.detail ?? '').startsWith('queue ');
}

/** Whether a restarted run whose proof was stored is queued for its repeated proof, so it is awake already. */
export function provingAgain(run: RunInfo, record: RunRecord): boolean {
  return (run.detail ?? '').startsWith('queue ') && record.isRestart && record.claim === 'complete';
}

/** Whether a run is working: running, in an agent turn or a restarted proof again queued in the pool. */
export function working(run: RunInfo, record: RunRecord | null): boolean {
  if (run.status === 'running') return true;
  if (run.status === 'waiting' && (run.detail ?? '').startsWith('agent ')) return true;
  return record !== null && provingAgain(run, record);
}

/** Whether the item is an item run: its facts when recorded, otherwise the board item's Phase or plan marker. */
function itemRunOf(read: ItemRead, record: RunRecord): boolean {
  if (record.facts !== undefined) return record.facts.item !== undefined;
  return isPlanningItem(read.item);
}

/**
 * Whether the run's own pull request merged while the run waits on its checks, its merge or its care: that wait ends
 * it. A paused, queued or question-asking run keeps no exemption, so an old marker cannot excuse the cancel, except a
 * restarted run proving itself again in the pool, which counts as being in the wait its record shows.
 */
function mergeEnds(read: ItemRead, record: RunRecord, run: RunInfo): boolean {
  const waiting = record.waiting;
  if (waiting === undefined || (waiting.kind !== 'checks' && waiting.kind !== 'merge' && waiting.kind !== 'care')) {
    return false;
  }
  if (!(canWait(run) || provingAgain(run, record)) || asksOwner(read, run)) return false;
  const branch = record.facts?.branch ?? '';
  return branch !== '' && ownMerge(read, branch, waiting.pr);
}

/** What the owner table's first matching row asks for an open run: a cancel, a hold or care signal, or nothing. */
export type RowAction = 'settled' | 'released' | 'hold' | 'care' | 'none';

/** Whether the run's record shows the care wait and the run can be woken from it. */
function careWait(record: RunRecord, run: RunInfo): boolean {
  return record.waiting?.kind === 'care' && canWait(run);
}

/** The first matching row of the owner table for the item's open run, on this read. */
function rowAction(read: ItemRead, record: RunRecord, run: RunInfo): RowAction {
  if (read.item.content.state !== 'OPEN') {
    if (itemRunOf(read, record) && working(run, record)) return 'none';
    if (!mergeEnds(read, record, run)) return 'settled';
    return careWait(record, run) ? 'care' : 'none';
  }
  if (!claims(read)) return 'released';
  if (careWait(record, run)) return 'care';
  if (blocked(read)) return 'none';
  // A paused or queued run is not waiting on its hold channel, whatever an old marker says.
  if (!canWait(run) || record.waiting?.kind !== 'hold') return 'none';
  return 'hold';
}

/** Whether the record speaks for the item's current Attempt, as the table requires. */
function currentAttempt(record: RunRecord, item: BoardItem): boolean {
  const attempt = item.attempt?.number ?? null;
  // A claim stopped between its writes has no Attempt yet and is attempt 1 while the agent is still assigned.
  return attempt === null ? record.attempt === 1 : record.attempt === attempt;
}

/** Whether the table applies to the run: its attempt is the item's and its claim is established. */
function byTable(record: RunRecord | null, item: BoardItem): record is RunRecord {
  return record !== null && (record.claim === 'complete' || record.isRestart) && currentAttempt(record, item);
}

/** The run of the item's current attempt whose record the table reads, or null. */
function openWithRecord(read: ItemRead): RowItem | null {
  // Only the classifier's row 2 reaches the table: a takeover record, an unfinished restart and an ended run decide
  // elsewhere, and a claim with no run is Repair's.
  const row = classify(read);
  if (row.row !== 2 || row.runId === undefined) return null;
  const run = read.runs.find((candidate) => candidate.id === row.runId);
  const record = read.records.find((candidate) => candidate.runId === row.runId)?.record ?? null;
  if (run === undefined || !byTable(record, read.item)) return null;
  return { read, run, record };
}

/** The item, its record and the labels read fresh: whether the row still holds for the run. */
async function rowHolds(ctx: TickCtx, io: Io, row: RowItem, action: RowAction): Promise<boolean> {
  const { read, run } = row;
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
  const { items } = await rereadIssue(
    ctx.deps.gh,
    read.item.content.repository.nameWithOwner,
    read.item.content.number,
    ctx.board.ref.id,
  );
  const fresh = items.length === 1 ? items[0] : undefined;
  const record = await readRecord(io.store, run.id);
  if (fresh === undefined || !byTable(record, fresh)) return false;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, tag: boardTag(ctx), statuses: [] });
  const current = runs.find((candidate) => candidate.id === run.id);
  if (current === undefined) return false;
  const comments =
    action === 'settled'
      ? await readComments(ctx.deps, fresh.content.repository.nameWithOwner, fresh.content.number)
      : read.comments;
  return rowAction({ ...read, item: fresh, comments }, record, current) === action;
}

/** The label and the hold marker read fresh: the run still waits on its hold channel on a board that is ours. */
async function holdHolds(ctx: TickCtx, io: Io, read: ItemRead, run: RunInfo): Promise<boolean> {
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, tag: boardTag(ctx), statuses: [] });
  const current = runs.find((candidate) => candidate.id === run.id);
  if (current === undefined || !canWait(current)) return false;
  const record = await readRecord(io.store, run.id);
  if (record?.waiting?.kind !== 'hold') return false;
  const labels = await readAllLabels(ctx.deps.gh, read.item.content.repository.nameWithOwner, read.item.content.number);
  return labels !== null && !labels.some((label) => label.toLowerCase() === BLOCKED);
}

/** A plain read whose throw becomes false: a failed check authorizes nothing. */
function* holds(name: string, check: (io: Io) => Promise<boolean>): Generator<Op, boolean, unknown> {
  const value = yield* attempt(name, check);
  return value === true;
}

/** Row 1's or row 2's cancel: the guarded entry, the cancel with its own recheck, then the wait for the run to end. */
function* cancelOpen(ctx: TickCtx, row: RowItem): Generator<Op, void, unknown> {
  const { read, run } = row;
  const action = rowAction(read, row.record, row.run) as 'settled' | 'released';
  const name = subject(ctx, read, `cancel-${action}`);
  if (!(yield* holds(`${name} check`, (io) => rowHolds(ctx, io, row, action)))) return;
  const cancelled = yield* cancelWith(name, run.id, action, ctx.deps.nonce, (io) => rowHolds(ctx, io, row, action));
  if (!cancelled) return;
  if (!(yield* awaitEnd(`${name} wait`, { runId: run.id, minutes: 1 }))) return;
  // Row 1's other half: the item is settled after its run ended, from a fresh read of the issue.
  if (action === 'settled') yield* settleAfterCancel(ctx, read, run.id);
}

/** Row 4's hold signal: the label read fresh, then `<run id>/hold`. */
function* holdSignal(ctx: TickCtx, read: ItemRead, run: RunInfo): Generator<Op, void, unknown> {
  if (!(yield* holds(subject(ctx, read, 'hold-check'), (io) => holdHolds(ctx, io, read, run)))) return;
  yield* signalRun(subject(ctx, read, 'hold-signal'), {
    workflow: TASK_WORKFLOW,
    channel: holdChannel(run.id),
    value: null,
  });
}

/** The run's state and record read fresh for the care signal: still wakeable on `<run id>/care`. */
async function careHolds(ctx: TickCtx, io: Io, run: RunInfo): Promise<boolean> {
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, tag: boardTag(ctx), statuses: [] });
  const current = runs.find((candidate) => candidate.id === run.id);
  if (current === undefined || !canWait(current)) return false;
  const record = await readRecord(io.store, run.id);
  return record?.waiting?.kind === 'care';
}

/** The care signal: the run still wakeable on the fresh read, then `<run id>/care`; a failure is a note. */
export function* careSignal(ctx: TickCtx, read: ItemRead, run: RunInfo): Generator<Op, void, unknown> {
  if (!(yield* holds(subject(ctx, read, 'care-check'), (io) => careHolds(ctx, io, run)))) return;
  const result = yield* signalRun(subject(ctx, read, 'care-signal'), {
    workflow: TASK_WORKFLOW,
    channel: careChannel(run.id),
    value: null,
  });
  if (result !== null) ctx.notes?.push(`care signal for ${run.id} failed: ${result.failed}`);
}

/** The owner table over the board's open runs: row 1's or row 2's cancel, row 4's hold or care signal, or nothing. */
export function* ownerRows(ctx: TickCtx): Generator<Op, void, unknown> {
  for (const read of ctx.items) {
    const row = openWithRecord(read);
    if (row === null) continue;
    const action = rowAction(read, row.record, row.run);
    if (action === 'settled' || action === 'released') yield* cancelOpen(ctx, row);
    else if (action === 'hold') yield* holdSignal(ctx, read, row.run);
    else if (action === 'care') yield* careSignal(ctx, read, row.run);
  }
}

/**
 * Reconcile: the owner table over the board's open runs, then every ended and paused run of an item's current claim,
 * whose notices, releases and restart gates "Ended and paused runs" decides.
 */
export function* reconcile(ctx: TickCtx): Generator<Op, void, unknown> {
  yield* ownerRows(ctx);
  yield* endedRuns(ctx);
}

/** The store's failure value, when a call answered it. */
function failed(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { failed?: unknown }).failed === 'string';
}

/** Deletes a cancel entry whose run has ended; a failed read of the entries or the runs decides nothing. */
async function deleteCancels(ctx: TickCtx, io: Io): Promise<{ swept: number }> {
  const entries = await io.store.entries(CANCEL_PREFIX);
  if (!Array.isArray(entries)) return { swept: 0 };
  const tag = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, tag, statuses: [] });
  const ended = new Set(runs.filter((run) => ENDED.includes(run.status)).map((run) => run.id));
  let swept = 0;
  for (const entry of entries) {
    if (!ended.has(entry.key.slice(CANCEL_PREFIX.length))) continue;
    if (failed(await io.store.delete(entry.key))) continue;
    swept += 1;
  }
  return { swept };
}

/** What `recordDeletable` reads of the item's record on this read. */
function recordItem(read: ItemRead): RecordItem {
  const item = read.item;
  const thread = read.thread;
  const settled = typeof thread === 'object' && thread !== null && (thread.settled || thread.archived);
  return {
    closed: item.content.state !== 'OPEN',
    assigned: item.content.assignees.nodes.some((node) => node.login === read.agent),
    runThread: item.runThread?.text ?? null,
    readyStamp: item.status?.name === 'Ready' ? item.status.updatedAt : null,
    settled: settled || thread === 'archived',
  };
}

/** Whether the item's authoritative record is a newer one, which superseded this record and its claim. */
function superseded(read: ItemRead, record: RunRecord): boolean {
  const newest = authoritative(read.records);
  return newest !== null && newerRecord(newest.record, record);
}

/** The notice entry first, then the record: a notice that cannot go leaves the record to retry the pair. */
async function deletePair(store: Store, runId: string): Promise<boolean> {
  if (failed(await store.delete(`${NOTICE_PREFIX}${runId}`))) return false;
  return !failed(await store.delete(`${RECORD_PREFIX}${runId}`));
}

/** Deletes the records and notice entries of the item that `recordDeletable` lets go; a store failure keeps them. */
async function deleteRecords(ctx: TickCtx, io: Io): Promise<{ swept: number }> {
  let swept = 0;
  for (const read of ctx.items) {
    const item = recordItem(read);
    for (const { runId, record } of read.records) {
      if (!recordDeletable(record, item, superseded(read, record))) continue;
      if (await deletePair(io.store, runId)) swept += 1;
    }
  }
  return { swept };
}

/**
 * The sweep at the end of a board's tick: a cancel entry whose run has ended goes, and so does a run record with its
 * notice entry once the item no longer holds it. Both are decided on the tick's own fresh reads, and a failed read
 * deletes nothing.
 */
export function* sweepRecords(ctx: TickCtx): Generator<Op, void, unknown> {
  const board = boardKey(ctx.board.ref.url);
  yield* attempt(`sweep-cancels ${board}`, (io) => deleteCancels(ctx, io));
  yield* attempt(`sweep-records ${board}`, (io) => deleteRecords(ctx, io));
}
