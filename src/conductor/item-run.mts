import { issueState } from './lib/advance.mts';
import { step, stopRun } from './lib/ops.mts';
import { takeTold } from './lib/run-record.mts';
import type { Op, RunEnd, RunState, StepResult } from './lib/conductor.types.mts';
import { firstTurn, routeResult } from './turns.mts';

/** After an item turn's result: the routes, then the check of its `done` on a fresh issue read. */
export function* afterItemTurn(s: RunState, result: StepResult): Generator<Op, RunEnd, unknown> {
  const done = yield* routeResult(s, 'item', result);
  if ('outcome' in done) return done;
  const state = yield* step(`item-check-${s.turn}`, async (io) => {
    const checked = await issueState(s.deps.gh, s.facts!);
    await takeTold(io.store, s.runId);
    return checked;
  });
  if (state !== 'CLOSED') return yield* stopRun(s.runId, 'the issue is still open', 'check-failed');
  return { outcome: 'completed', issueState: state, pullRequest: '' };
}

/** `guard-1-1`, the first item turn `turn-1`, and what follows it. */
export function* itemRun(s: RunState): Generator<Op, RunEnd, unknown> {
  const first = yield* firstTurn(s, 'item', { brief: 'item', item: s.facts!.item! });
  if ('ended' in first) return first.ended;
  return yield* afterItemTurn(s, first.result);
}
