import { checkPlanDone, issueState, mergedIdentity, VIEW_FIELDS, viewPullRequest } from './lib/advance.mts';
import { factsOp, judgeLook, ownedOp, readLook, turnGuard } from './lib/claim.mts';
import { agent, ask, named, owned, prWait, step, stopRun, wait } from './lib/ops.mts';
import { findPullRequest } from './lib/pr.mts';
import { validateResult } from './lib/result.mts';
import { runNaming } from './lib/run-key.mts';
import type {
  AgentOutcome,
  BriefBase,
  Deps,
  Op,
  Phase,
  PrRef,
  Routed,
  RunEnd,
  RunInput,
  RunState,
  Settled,
  StepResult,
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
const CHECKS_TIMEOUT = '2 hours';
const CHANNEL_TIMEOUT = '24 hours';
const GO_ON = 'go on waiting';
const NO_REASON = 'no reason given';

type DoneResult = Extract<StepResult, { kind: 'done' }>;
type Waiting = Extract<StepResult, { kind: 'waiting' }>;
type Question = Extract<StepResult, { kind: 'question' }>;

const isEnd = (r: Routed): r is RunEnd => 'outcome' in r;
const turnEnded = (o: AgentOutcome<unknown> | RunEnd): o is RunEnd =>
  o.outcome === 'completed' || o.outcome === 'stopped';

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
  return g.kind === 'fail' ? g.reason : `the turn guard answered ${g.kind}`;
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

/** `settled-<t>`: the merged pull request's identity, then the issue's state; the run ends. */
function* settle(s: RunState, url: string, number: number, head: string | null): Generator<Op, RunEnd, unknown> {
  const { deps } = s;
  const facts = s.facts!;
  const r = yield* step(`settled-${s.turn}`, async (): Promise<Settled> => {
    const view = await viewPullRequest(deps.gh, url, VIEW_FIELDS);
    const reason = mergedIdentity(view, facts, head, number);
    return reason === null ? { ok: true, issueState: await issueState(deps.gh, facts) } : { ok: false, reason };
  });
  if (!r.ok) return yield* stopRun(r.reason);
  return { outcome: 'completed', issueState: r.issueState, pullRequest: url };
}

/** A later turn's outcome as a result: a stop, a failure or an invalid value ends the run. */
function* turnResult(s: RunState, phase: Phase, out: AgentOutcome<unknown>): Generator<Op, Routed, unknown> {
  const stopped = stoppedReason(out);
  if (stopped !== null) return { kind: 'stopped', reason: stopped };
  const at = ` (thread ${s.threadId})`;
  if (out.outcome === 'failed') return yield* stopRun(`the ${phase} turn failed: ${out.reason ?? NO_REASON}${at}`);
  const result = validateResult(out.value, phase);
  return result.ok ? result.value : yield* stopRun(`${result.reason}${at}`);
}

/** `guard-<t>-<g>`, then turn `t` in the run's thread: its raw outcome, or the guard's end (merged settles). */
function* guardedTurn(s: RunState, spec: TurnSpec): Generator<Op, AgentOutcome<unknown> | RunEnd, unknown> {
  s.turn += 1;
  const g = yield* guardTurn(s, spec);
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind !== 'turn') return yield* stopRun(guardStop(g));
  return yield* agent({
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    thread: s.thread,
    timeout: TURN_TIMEOUT,
  });
}

/** The next turn and its validated result, or the end of the run. */
function* nextTurn(s: RunState, phase: Phase, spec: TurnSpec): Generator<Op, Routed, unknown> {
  const out = yield* guardedTurn(s, spec);
  return turnEnded(out) ? out : yield* turnResult(s, phase, out);
}

/** `ask-<q>`: the owner's answer gives an answer turn; a takeover one record-only turn, then the stop. */
function* questionRoute(s: RunState, phase: Phase, q: Question): Generator<Op, Routed, unknown> {
  const a = yield* ask({
    name: `ask-${++s.ask}`,
    title: `Question from ${s.facts!.launchKey}`,
    choices: [{ value: 'answer', requireReason: true }, 'take over'],
    data: { question: q.text, parked: q.parked ?? null },
  });
  if (a === null || (a.choice !== 'answer' && a.choice !== 'take over')) return yield* stopRun('question not answered');
  const takeover = a.choice === 'take over';
  const answer = { question: q.text, answer: a.reason ?? '', answeredBy: a.answeredBy ?? '', takeover };
  const spec: TurnSpec = { brief: 'answer', phase, ...answer };
  if (!takeover) return yield* nextTurn(s, phase, spec);
  const out = yield* guardedTurn(s, spec);
  return turnEnded(out) ? out : yield* stopRun('taken over by the owner');
}

/** `ask-<q>` after a wait timed out: true when the owner chose to go on waiting. */
function* goOnWaiting(s: RunState, w: Waiting): Generator<Op, boolean, unknown> {
  const a = yield* ask({
    name: `ask-${++s.ask}`,
    title: `The wait of ${s.facts!.launchKey} timed out`,
    choices: [GO_ON, 'stop'],
    data: { waitingFor: w.for, turn: s.turn },
  });
  return a?.choice === GO_ON;
}

const notRenewed = (w: Waiting): string => `the wait for ${w.for} timed out and was not renewed`;

/** `wait-<t>-<r>` on the turn's channel, renewed only by the owner; a signal gives a continue turn. */
function* waitRoute(s: RunState, phase: Phase, w: Waiting): Generator<Op, Routed, unknown> {
  const t = s.turn;
  for (let r = 1; ; r++) {
    const signal = yield* wait(`wait-${t}-${r}`, `${s.runId}/turn-${t}`, CHANNEL_TIMEOUT);
    if (signal !== null) return yield* nextTurn(s, phase, { brief: 'continue', phase, waitedFor: w.for });
    if (!(yield* goOnWaiting(s, w))) return yield* stopRun(notRenewed(w));
  }
}

/** `pr-find-<t>-<r>`: the one open pull request of the task, or the end of the run. */
function* findOpenPr(s: RunState, r: number): Generator<Op, PrRef | RunEnd, unknown> {
  const facts = s.facts!;
  const gh = s.deps.gh;
  const found = yield* step(`pr-find-${s.turn}-${r}`, () => findPullRequest(gh, facts));
  if (found.kind === 'none') return yield* stopRun(`no pull request of ${facts.branch} closes issue ${facts.issue}`);
  if (found.kind === 'many') {
    return yield* stopRun(`${found.count} pull requests of ${facts.branch} close issue ${facts.issue}`);
  }
  if (found.pr.state === 'MERGED') return yield* settle(s, found.pr.url, found.pr.number, null);
  if (found.pr.state === 'CLOSED') return yield* stopRun('the pull request was closed without merging');
  return found.pr;
}

/** The lookup and `turn-checks-<t>-<r>`, renewed only by the owner; settled checks give a continue turn. */
function* checksRoute(s: RunState, phase: Phase, w: Waiting): Generator<Op, Routed, unknown> {
  for (let r = 1; ; r++) {
    const pr = yield* findOpenPr(s, r);
    if ('outcome' in pr) return pr;
    const standing = yield* prWait({
      name: `turn-checks-${s.turn}-${r}`,
      project: s.facts!.project,
      url: pr.url,
      until: 'checks',
      timeout: CHECKS_TIMEOUT,
    });
    if (standing?.state === 'merged') return yield* settle(s, pr.url, pr.number, null);
    if (standing?.state === 'closed') return yield* stopRun('the pull request was closed without merging');
    if (standing !== null) return yield* nextTurn(s, phase, { brief: 'continue', phase, waitedFor: w.for });
    if (!(yield* goOnWaiting(s, w))) return yield* stopRun(notRenewed(w));
  }
}

/** Routes results until a `done` comes back or the run ends. */
function* routeResult(s: RunState, phase: Phase, result: StepResult): Generator<Op, DoneResult | RunEnd, unknown> {
  let current: StepResult = result;
  for (;;) {
    if (current.kind === 'done') return current;
    if (current.kind === 'stopped') return yield* stopRun(`${current.reason} (thread ${s.threadId})`);
    let next: Routed;
    if (current.kind === 'question') next = yield* questionRoute(s, phase, current);
    else if (current.for === 'checks') next = yield* checksRoute(s, phase, current);
    else next = yield* waitRoute(s, phase, current);
    if (isEnd(next)) return next;
    current = next;
  }
}

/** The plan turn's routes, then `check-<t>` on its `done`. */
function* planRoutes(s: RunState, result: StepResult): Generator<Op, RunEnd, unknown> {
  const done = yield* routeResult(s, 'plan', result);
  if ('outcome' in done) return done;
  const { deps } = s;
  const facts = s.facts!;
  const threadId = s.threadId!;
  const transitions = [...s.done];
  const head = done.head!;
  const check = yield* step(`check-${s.turn}`, () => checkPlanDone(deps, facts, transitions, threadId, head));
  if (!check.ok) return yield* stopRun(check.reason);
  return yield* stopRun('not yet built: switch and apply');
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
  return yield* planRoutes(s, result.value);
}

/** `guard-1-1`, the plan turn `turn-1`, and what follows it. */
function* planTurn(s: RunState): Generator<Op, RunEnd, unknown> {
  s.turn = 1;
  const g = yield* guardTurn(s, { brief: 'start' });
  if (g.kind !== 'turn') return yield* stopRun(guardStop(g));
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterPlanTurn(s, out);
}

/** The task run: look, claim, the plan turn, the Run thread and the routes of its results. */
export function* taskRun(input: RunInput, runId: string, deps: Deps): Generator<Op, RunEnd, unknown> {
  const s = newState(input, runId, deps);
  const claimed = yield* lookAndClaim(s);
  if (claimed !== true) return claimed;
  return yield* planTurn(s);
}
