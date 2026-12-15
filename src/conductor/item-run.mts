import { issueState } from './lib/advance.mts';
import { TAKEN_OVER } from './lib/claim.mts';
import { agent, step, stopRun } from './lib/ops.mts';
import { validateResult } from './lib/result.mts';
import { failReason, guardStop, guardTurn, planTurnOp, routeResult, stoppedReason, transition } from './turns.mts';
import type { AgentOutcome, Op, RunEnd, RunState, StepResult } from './lib/conductor.types.mts';

/** After an item turn's result: the routes, then the check of its `done` on a fresh issue read. */
export function* afterItemTurn(s: RunState, result: StepResult): Generator<Op, RunEnd, unknown> {
  const done = yield* routeResult(s, 'item', result);
  if ('outcome' in done) return done;
  const state = yield* step(`item-check-${s.turn}`, () => issueState(s.deps.gh, s.facts!));
  if (state !== 'CLOSED') return yield* stopRun(s.runId, 'the issue is still open', 'check-failed');
  return { outcome: 'completed', issueState: state, pullRequest: '' };
}

/** After the first item turn: a stop, the Run thread, then the failure, the invalid result or the route. */
function* afterFirstItemTurn(s: RunState, out: AgentOutcome<unknown>): Generator<Op, RunEnd, unknown> {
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
export function* itemRun(s: RunState): Generator<Op, RunEnd, unknown> {
  s.turn = 1;
  const g = yield* guardTurn(s, { brief: 'item', item: s.facts!.item! });
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterFirstItemTurn(s, out);
}
