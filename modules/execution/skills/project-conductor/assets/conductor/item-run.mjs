// Generated from modules/execution/src/conductor/item-run.mts by scripts/build.mts. Do not edit.
import { issueState } from './lib/advance.mjs';
import { step, stopRun } from './lib/ops.mjs';
import { takeTold } from './lib/run-record.mjs';
import { firstTurn, routeResult } from './turns.mjs';

/** After an item turn's result: the routes, then the check of its `done` on a fresh issue read. */
export function* afterItemTurn(s, result) {
  const done = yield* routeResult(s, 'item', result);
  if ('outcome' in done) return done;
  const state = yield* step(`item-check-${s.turn}`, async (io) => {
    const checked = await issueState(s.deps.gh, s.facts);
    await takeTold(io.store, s.runId);
    return checked;
  });
  if (state !== 'CLOSED') return yield* stopRun(s.runId, 'the issue is still open', 'check-failed');
  return { outcome: 'completed', issueState: state, pullRequest: '' };
}

/** `guard-1-1`, the first item turn `turn-1`, and what follows it. */
export function* itemRun(s) {
  const first = yield* firstTurn(s, 'item', { brief: 'item', item: s.facts.item });
  if ('ended' in first) return first.ended;
  return yield* afterItemTurn(s, first.result);
}
