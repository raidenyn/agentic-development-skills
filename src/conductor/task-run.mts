import { factsOp, judgeLook, ownedOp, readLook, turnGuard } from './lib/claim.mts';
import { agent, named, owned, step, stopRun } from './lib/ops.mts';
import { validateResult } from './lib/result.mts';
import { runNaming } from './lib/run-key.mts';
import type {
  AgentOutcome,
  BriefBase,
  Deps,
  Op,
  RunEnd,
  RunInput,
  RunState,
  Transition,
  TurnGuardOutcome,
  TurnGuardValue,
  TurnSpec,
} from './lib/conductor.types.mts';

const CLAIM_WRITES: [string, Transition][] = [
  ['claim-assign', 'assign'],
  ['claim-status', 'status'],
  ['claim-attempt', 'attempt'],
  ['claim-phase', 'phase'],
  ['claim-branch', 'branch'],
];
const TURN_TIMEOUT = '12 hours';
const NO_REASON = 'no reason given';

function newState(input: RunInput, runId: string, deps: Deps): RunState {
  return {
    input,
    runId,
    deps,
    facts: null,
    done: [],
    turn: 0,
    guards: {},
    ask: 0,
    switches: 0,
    thread: null,
    threadId: null,
    confirmed: null,
    cutoff: null,
    acked: [],
  };
}

/** One owned transition: a write or a skip makes it done; anything else stops the run. */
function* transition(s: RunState, name: string, t: Transition, value?: string): Generator<Op, RunEnd | null, unknown> {
  const r = yield* owned(ownedOp(name, t, s.facts!, [...s.done], s.deps, value, s.input));
  if (r.action !== 'write' && r.action !== 'skip') return yield* stopRun(r.detail);
  s.done.push(value === undefined ? { t } : { t, value });
  return null;
}

/** The run's name, the look, the facts and the five claim writes; true once the task is claimed. */
function* lookAndClaim(s: RunState): Generator<Op, true | RunEnd, unknown> {
  const { input, deps } = s;
  yield* named(runNaming(input));
  const look = yield* step('look', async () => judgeLook(await readLook(deps, input), input));
  if (!look.ok) return yield* stopRun(look.reason);
  s.facts = look.facts;
  const recorded = yield* owned(factsOp(look.facts));
  if (recorded.action !== 'write' && recorded.action !== 'skip') return yield* stopRun(recorded.detail);
  for (const [name, t] of CLAIM_WRITES) {
    const ended = yield* transition(s, name, t);
    if (ended !== null) return ended;
  }
  return true;
}

function briefBase(s: RunState): BriefBase {
  const f = s.facts!;
  return {
    repo: f.repo,
    issue: f.issue,
    attempt: f.attempt,
    branch: f.branch,
    boardUrl: s.input.board,
    runId: s.runId,
    turn: s.turn,
  };
}

/** `guard-<t>-<g>`: the turn's guard, model and brief from one read. */
function* guardTurn(s: RunState, spec: TurnSpec): Generator<Op, TurnGuardOutcome, unknown> {
  const t = s.turn;
  const g = (s.guards[t] ?? 0) + 1;
  s.guards[t] = g;
  const base = briefBase(s);
  const facts = s.facts!;
  const done = [...s.done];
  return yield* step(`guard-${t}-${g}`, () => turnGuard(s.deps, facts, done, base, spec));
}

function guardStop(g: Exclude<TurnGuardOutcome, TurnGuardValue>): string {
  return g.kind === 'fail' ? g.reason : `the plan turn guard answered ${g.kind}`;
}

/** The plan turn: a new thread in a worktree on the task branch, with the plan model. */
function planTurnOp(s: RunState, g: TurnGuardValue): Parameters<typeof agent>[0] {
  const { branch, project, launchKey } = s.facts!;
  return {
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    project,
    model: g.model.engine,
    workspace: { type: 'worktree', baseRef: `origin/${branch}`, startFromOrigin: true, branch },
    title: launchKey,
    timeout: TURN_TIMEOUT,
  };
}

/** The reason of a `stopped` result, decided before validation, so an empty reason still stops. */
function stoppedReason(out: AgentOutcome<unknown>): string | null {
  const v = out.value as { kind?: unknown; reason?: unknown } | null | undefined;
  if (out.outcome !== 'done' || typeof v !== 'object' || v === null || v.kind !== 'stopped') return null;
  return typeof v.reason === 'string' && v.reason !== '' ? v.reason : NO_REASON;
}

/** After the plan turn: a stop, the Run thread, then the failure, the invalid result or the route. */
function* afterPlanTurn(s: RunState, out: AgentOutcome<unknown>): Generator<Op, RunEnd, unknown> {
  const id = out.threadId;
  const failure = `the plan turn failed: ${out.reason ?? NO_REASON}`;
  const stopped = stoppedReason(out);
  if (stopped !== null) return yield* stopRun(`${stopped} (thread ${id ?? 'unknown'})`);
  if (id === undefined) return yield* stopRun(failure);
  s.thread = out.thread;
  s.threadId = id;
  const ended = yield* transition(s, 'run-thread', 'run-thread', id);
  if (ended !== null) return ended;
  if (out.outcome === 'failed') return yield* stopRun(`${failure} (thread ${id})`);
  const result = validateResult(out.value, 'plan');
  if (!result.ok) return yield* stopRun(`${result.reason} (thread ${id})`);
  return yield* stopRun('not yet built: result routes');
}

/** `guard-1-1`, the plan turn `turn-1`, and what follows it. */
function* planTurn(s: RunState): Generator<Op, RunEnd, unknown> {
  s.turn = 1;
  const g = yield* guardTurn(s, { brief: 'start' });
  if (g.kind !== 'turn') return yield* stopRun(guardStop(g));
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterPlanTurn(s, out);
}

/** The task run: look, claim, the plan turn and the Run thread. */
export function* taskRun(input: RunInput, runId: string, deps: Deps): Generator<Op, RunEnd, unknown> {
  const s = newState(input, runId, deps);
  const claimed = yield* lookAndClaim(s);
  if (claimed !== true) return claimed;
  return yield* planTurn(s);
}
