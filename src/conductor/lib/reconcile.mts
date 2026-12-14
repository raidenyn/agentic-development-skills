import { readAllLabels, rereadIssue } from './board.mts';
import { cancelWith } from './cancel.mts';
import { authoritative, classify } from './classify.mts';
import { endedRuns } from './ended.mts';
import { holdChannel } from './claim.mts';
import { attempt, awaitEnd, signalRun } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { recordDeletable } from './run-record.mts';
import { boardKey, canonicalBoard } from './run-key.mts';
import { TASK_WORKFLOW } from './server.mts';
import type { BoardItem, Io, ItemRead, Op, RecordItem, RunInfo, RunRecord, TickCtx } from './conductor.types.mts';

/** The prefixes of the store entries the sweep reads. */
const CANCEL_PREFIX = 'project-conductor/cancel/';
const RECORD_PREFIX = 'project-conductor/run/';
const NOTICE_PREFIX = 'project-conductor/notice/';
/** The statuses of a run that has ended. */
const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];
/** The label an item holds while it waits for the owner. */
const BLOCKED = 'blocked';

/** The item's repository and issue, `<repo>#<n>`, as every step name reads it. */
function issueName(item: BoardItem): string {
  return `${item.content.repository.nameWithOwner}#${item.content.number}`;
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

/** Whether the run's own pull request merged while the item is in care: the owner's merge ends that run by itself. */
function mergeEnds(read: ItemRead, record: RunRecord): boolean {
  if (read.item.runPhase?.name !== 'care') return false;
  const branch = record.facts?.branch ?? '';
  return read.item.content.closedByPullRequestsReferences.nodes.some(
    (pr) => pr.mergedAt !== null && branch !== '' && pr.headRefName === branch,
  );
}

/** Whether the item's label events show a `blocked` removed since the run started: the run may be holding. */
function heldBefore(read: ItemRead, run: RunInfo): boolean {
  if (read.labelEvents === null) return false;
  return read.labelEvents.some(
    (event) =>
      event.label.toLowerCase() === BLOCKED && event.action === 'unlabeled' && event.createdAt >= run.startedAt,
  );
}

/** What the owner table's first matching row asks for an open run: a cancel, a hold signal, or nothing. */
type RowAction = 'settled' | 'released' | 'hold' | 'none';

/** The first matching row of the owner table for the item's open run, on this read. */
function rowAction(read: ItemRead, run: RunInfo, record: RunRecord): RowAction {
  if (read.item.content.state !== 'OPEN') return mergeEnds(read, record) ? 'none' : 'settled';
  if (!claims(read)) return 'released';
  if (blocked(read)) return 'none';
  return heldBefore(read, run) ? 'hold' : 'none';
}

/** Whether the table applies to the run: its attempt is the item's and its claim is established. */
function byTable(record: RunRecord | null): record is RunRecord {
  return record !== null && (record.claim === 'complete' || record.isRestart);
}

/** The run of the item's current attempt whose record the table reads, or null. */
function openWithRecord(read: ItemRead): { run: RunInfo; record: RunRecord | null } | null {
  // Only the classifier's row 2 reaches the table: a takeover record, an unfinished restart and an ended run decide
  // elsewhere, and a claim with no run is Repair's.
  const row = classify(read);
  if (row.row !== 2 || row.runId === undefined) return null;
  const run = read.runs.find((candidate) => candidate.id === row.runId);
  if (run === undefined) return null;
  return { run, record: read.records.find((candidate) => candidate.runId === run.id)?.record ?? null };
}

/**
 * The row's own check, in the step of its cancel: the board still names this server and the fresh item still matches
 * the same row with the same purpose. A changed fact counts as unknown and cancels nothing.
 */
function* stillRow(
  ctx: TickCtx,
  read: ItemRead,
  run: RunInfo,
  record: RunRecord,
  action: RowAction,
): Generator<Op, boolean, unknown> {
  const checked = yield* attempt(`${subject(ctx, read, 'row-check')}`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
    const { items } = await rereadIssue(
      ctx.deps.gh,
      read.item.content.repository.nameWithOwner,
      read.item.content.number,
      ctx.board.ref.id,
    );
    const fresh = items.length === 1 ? items[0] : undefined;
    return fresh !== undefined && rowAction({ ...read, item: fresh }, run, record) === action;
  });
  return checked === true;
}

/** Row 1's or row 2's cancel: the guarded entry and cancel, then the wait for the run to end. */
function* cancelOpen(
  ctx: TickCtx,
  read: ItemRead,
  run: RunInfo,
  record: RunRecord,
  purpose: 'settled' | 'released',
): Generator<Op, void, unknown> {
  const name = subject(ctx, read, `cancel-${purpose}`);
  if (!(yield* stillRow(ctx, read, run, record, purpose))) return;
  const cancelled = yield* cancelWith(name, run.id, purpose, ctx.deps.nonce());
  if (cancelled) yield* awaitEnd(`${name} wait`, { runId: run.id, minutes: 1 });
}

/** Row 4's hold signal: the label read fresh, then `<run id>/hold`. */
function* holdSignal(ctx: TickCtx, read: ItemRead, run: RunInfo): Generator<Op, void, unknown> {
  const checked = yield* attempt(`${subject(ctx, read, 'hold-check')}`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
    const labels = await readAllLabels(
      ctx.deps.gh,
      read.item.content.repository.nameWithOwner,
      read.item.content.number,
    );
    return labels !== null && !labels.some((label) => label.toLowerCase() === BLOCKED);
  });
  if (checked !== true) return;
  yield* signalRun(subject(ctx, read, 'hold-signal'), {
    workflow: TASK_WORKFLOW,
    channel: holdChannel(run.id),
    value: null,
  });
}

/** The owner table over the board's open runs: row 1's or row 2's cancel, row 4's signal, or nothing. */
export function* ownerRows(ctx: TickCtx): Generator<Op, void, unknown> {
  for (const read of ctx.items) {
    const open = openWithRecord(read);
    if (open === null || !byTable(open.record)) continue;
    const action = rowAction(read, open.run, open.record);
    if (action === 'settled' || action === 'released') yield* cancelOpen(ctx, read, open.run, open.record, action);
    else if (action === 'hold') yield* holdSignal(ctx, read, open.run);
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

/** Deletes the records and notice entries of the item that `recordDeletable` lets go; a store failure keeps them. */
async function deleteRecords(ctx: TickCtx, io: Io): Promise<{ swept: number }> {
  let swept = 0;
  for (const read of ctx.items) {
    const item = recordItem(read);
    const newest = authoritative(read.records)?.runId;
    for (const { runId, record } of read.records) {
      if (!recordDeletable(record, item, newest !== undefined && newest !== runId)) continue;
      if (failed(await io.store.delete(`${RECORD_PREFIX}${runId}`))) continue;
      await io.store.delete(`${NOTICE_PREFIX}${runId}`);
      swept += 1;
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
