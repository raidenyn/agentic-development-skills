// Generated from src/conductor/item-run.mts by scripts/build.mts. Do not edit.
import { issueState } from './lib/advance.mjs';
import { TAKEN_OVER } from './lib/claim.mjs';
import { agent, step, stopRun } from './lib/ops.mjs';
import { validateResult } from './lib/result.mjs';
import { failReason, guardStop, guardTurn, planTurnOp, routeResult, stoppedReason, transition } from './turns.mjs';

/** After an item turn's result: the routes, then the check of its `done` on a fresh issue read. */
export function* afterItemTurn(s, result) {
  const done = yield* routeResult(s, 'item', result);
  if ('outcome' in done) return done;
  const state = yield* step(`item-check-${s.turn}`, () => issueState(s.deps.gh, s.facts));
  if (state !== 'CLOSED') return yield* stopRun(s.runId, 'the issue is still open', 'check-failed');
  return { outcome: 'completed', issueState: state, pullRequest: '' };
}

/** After the first item turn: a stop, the Run thread, then the failure, the invalid result or the route. */
function* afterFirstItemTurn(s, out) {
  const id = out.threadId;
  const failure = `the item turn failed: ${failReason(out)}`;
  const stopped = stoppedReason(out);
  if (stopped !== null) return yield* stopRun(s.runId, `${stopped} (thread ${id ?? 'unknown'})`, 'thread-stopped');
  if (id === undefined) {
    return yield* stopRun(
      s.runId,
      out.outcome === 'failed' ? failure : 'the item turn returned no thread',
      'turn-failed',
    );
  }
  s.thread = out.thread;
  s.threadId = id;
  const ended = yield* transition(s, 'run-thread', 'run-thread', id);
  if (ended !== null) return ended;
  if (out.outcome === 'failed') return yield* stopRun(s.runId, `${failure} (thread ${id})`, 'turn-failed');
  const result = validateResult(out.value, 'item');
  if (!result.ok) return yield* stopRun(s.runId, `${result.reason} (thread ${id})`, 'turn-failed');
  return yield* afterItemTurn(s, result.value);
}

/** `guard-1-1`, the first item turn `turn-1`, and what follows it. */
export function* itemRun(s) {
  s.turn = 1;
  const g = yield* guardTurn(s, { brief: 'item', item: s.facts.item });
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterFirstItemTurn(s, out);
}
