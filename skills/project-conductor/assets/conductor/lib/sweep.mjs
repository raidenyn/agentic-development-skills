// Generated from modules/execution/src/conductor/lib/sweep.mts by scripts/build.mts. Do not edit.
import { inProgress, issueName } from './items.mjs';
import { attempt, isFailure } from './ops.mjs';
import { boardKey } from './run-key.mjs';

const ready = (item) => item.status?.name === 'Ready';

/** The entries kept for one item, and which items still need them. */
const KEPT = [
  ['project-conductor/state/', inProgress],
  ['project-conductor/notice/', (item) => inProgress(item) || ready(item)],
];

/** Deletes the entries of the items that no longer need them; an entry of an issue the board does not hold stays. */
async function deleteEntries(store, items) {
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
export function* sweepRecords(ctx) {
  yield* attempt(`sweep ${boardKey(ctx.board.ref.url)}`, (io) => deleteEntries(io.store, ctx.board.items));
}
