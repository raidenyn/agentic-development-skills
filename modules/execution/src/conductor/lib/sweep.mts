import { inProgress, issueName } from './items.mts';
import { attempt, isFailure } from './ops.mts';
import { boardKey } from './run-key.mts';
import type { BoardItem, Op, Store, TickCtx } from './conductor.types.mts';

const ready = (item: BoardItem): boolean => item.status?.name === 'Ready';

/** The entries kept for one item, and which items still need them. */
const KEPT: [prefix: string, needed: (item: BoardItem) => boolean][] = [
  ['project-conductor/state/', inProgress],
  ['project-conductor/notice/', (item) => inProgress(item) || ready(item)],
];

/** Deletes the entries of the items that no longer need them; an entry of an issue the board does not hold stays. */
async function deleteEntries(store: Store, items: BoardItem[]): Promise<{ swept: number }> {
  let swept = 0;
  for (const [prefix, needed] of KEPT) {
    const entries = await store.entries(prefix);
    if (!Array.isArray(entries)) continue;
    const done = new Set(items.filter((item) => !needed(item)).map((item) => prefix + issueName(item)));
    for (const { key } of entries) if (done.has(key) && !isFailure(await store.delete(key))) swept += 1;
  }
  return { swept };
}

/** The sweep at the end of a board's tick, decided on the tick's own board read. */
export function* sweepRecords(ctx: TickCtx): Generator<Op, void, unknown> {
  yield* attempt(`sweep ${boardKey(ctx.board.ref.url)}`, (io) => deleteEntries(io.store, ctx.board.items));
}
