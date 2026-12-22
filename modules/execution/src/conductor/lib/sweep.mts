import { authoritative, newerRecord } from './classify.mts';
import { attempt } from './ops.mts';
import { recordDeletable } from './run-record.mts';
import { boardKey, canonicalBoard } from './run-key.mts';
import { TASK_WORKFLOW } from './server.mts';
import type { Io, ItemRead, Op, RecordItem, RunRecord, Store, TickCtx } from './conductor.types.mts';

/** The prefixes of the store entries the sweep reads. */
const CANCEL_PREFIX = 'project-conductor/cancel/';
const RECORD_PREFIX = 'project-conductor/run/';
const NOTICE_PREFIX = 'project-conductor/notice/';
/** The statuses of a run that has ended. */
const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];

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
