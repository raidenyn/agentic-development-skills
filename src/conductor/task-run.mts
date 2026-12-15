import { checkImplementDone, checkPlanDone } from './lib/advance.mts';
import { rereadIssue } from './lib/board.mts';
import { factsOp, holdChannel, judgeLook, NO_SLOT, ownedOp, readLook, TAKEN_OVER } from './lib/claim.mts';
import { readLedger } from './lib/ledger.mts';
import { agent, ask, named, owned, prWait, skip, step, stopRun, wait, within } from './lib/ops.mts';
import { readBlocked } from './lib/owner.mts';
import { readRound, unacknowledged } from './lib/pr.mts';
import { readInUse } from './lib/ready.mts';
import { clip, isRestart, validateResult } from './lib/result.mts';
import { newRecord, patchRecordRequired, readRecordRequired, recordKey } from './lib/run-record.mts';
import { boardPool, runKey, runNaming } from './lib/run-key.mts';
import { threadShow } from './lib/server.mts';
import { finishRestart, ownThread, proveRestart } from './lib/restart-run.mts';
import {
  afterSwitcher,
  confirmSwitch,
  implementModelOf,
  launchModelChanged,
  switchGuard,
  switchId,
} from './lib/switch.mts';
import { transitionSpec, withEstablished } from './lib/snapshot.mts';
import {
  answerOf,
  CHECKS_TIMEOUT,
  CLOSED_UNMERGED,
  failReason,
  GO_ON,
  guardOnce,
  guardStop,
  guardTurn,
  HOLD_TIMEOUT,
  idleWait,
  isDone,
  isEnd,
  MODEL_CHANGED,
  newState,
  pauseCode,
  pauseNotice,
  pullNumber,
  restartModelHeld,
  routeResult,
  seenOf,
  settle,
  settled,
  stoppedReason,
  transition,
  TURN_TIMEOUT,
  turnEnded,
  turnResult,
} from './turns.mts';
import type {
  AgentOutcome,
  CareCase,
  ClaimFacts,
  Confirm,
  Deps,
  DoneResult,
  Io,
  Op,
  PauseAnswer,
  Phase,
  PlanCheck,
  PrRef,
  Resolved,
  RestartCtx,
  RestartInput,
  RestartProof,
  RunEnd,
  OrdinaryInput,
  RunInput,
  RunState,
  Standing,
  StepResult,
  ThreadShow,
  SwitchAttempt,
  SwitchGuardOutcome,
  SwitchResult,
  Transition,
  TurnGuardOutcome,
  TurnGuardValue,
  TurnSpec,
  Current,
  Ledger,
  Workspace,
} from './lib/conductor.types.mts';

const CLAIM_WRITES: [string, Transition][] = [
  ['claim-assign', 'assign'],
  ['claim-status', 'status'],
  ['claim-attempt', 'attempt'],
  ['claim-phase', 'phase'],
  ['claim-branch', 'branch'],
];
const SWITCH_TIMEOUT = '45 minutes';
const MAX_SWITCHES = 3;
const MERGED_TIMEOUT = '24 hours';
const CARE_TURN = 'the pull request needs a care turn, which this run does not give';

/**
 * The run's name, the look with its admission recount, the facts and the five claim writes; true once the task is
 * claimed. It runs inside the board's pool, so a run with no free slot ends skipped before any write.
 */
function* lookAndClaim(s: RunState, input: OrdinaryInput): Generator<Op, true | RunEnd, unknown> {
  const { deps, runId } = s;
  yield* named(runNaming(input));
  const look = yield* step('look', async (io) => {
    const read = await readLook(deps, input);
    const judged = judgeLook(read, input);
    if (!judged.ok) return judged;
    const count = await readInUse(deps, io, input.board, [runKey(input)], { runId, item: judged.facts.itemId });
    return { ...judged, count, max: read.settings.settings.maxParallel ?? 1 };
  });
  if (!look.ok) return yield* stopRun(runId, look.reason, 'before-claim');
  if (look.count >= look.max) return yield* skip(NO_SLOT);
  s.facts = look.facts;
  const recorded = yield* owned(factsOp(look.facts));
  if (!isDone(recorded)) return yield* stopRun(runId, recorded.detail, 'before-claim');
  for (const [name, t] of CLAIM_WRITES) {
    const ended = yield* transition(s, name, t);
    if (ended !== null) return ended;
  }
  return true;
}

/** The worktree a launch asks for: the one a restart's proof found, or a claim's own worktree on the branch. */
function launchWorkspace(s: RunState): Workspace {
  const { branch } = s.facts!;
  return s.restartWorktree === null
    ? { type: 'worktree', baseRef: `origin/${branch}`, startFromOrigin: true, branch }
    : { type: 'existing_worktree', worktreePath: s.restartWorktree };
}

/** The plan turn: a new thread in a worktree on the task branch, with the plan model. */
function planTurnOp(s: RunState, g: TurnGuardValue): Parameters<typeof agent>[0] {
  const { project, launchKey } = s.facts!;
  return {
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    project,
    model: g.model.engine,
    workspace: launchWorkspace(s),
    title: launchKey,
    timeout: TURN_TIMEOUT,
  };
}

/** The switcher's own detail, or the agent's failure reason; null when empty. */
function switcherDetail(out: AgentOutcome<unknown>): string | null {
  const v = out.value as { detail?: unknown } | null | undefined;
  const detail = out.outcome === 'failed' ? out.reason : typeof v?.detail === 'string' ? v.detail : undefined;
  return detail === undefined || detail === '' ? null : clip(detail);
}

/** `switch-<k>`: the switcher on the switch model, in the project folder. */
function* switcher(
  s: RunState,
  k: number,
  g: Extract<SwitchGuardOutcome, { kind: 'ready' }>,
): Generator<Op, AgentOutcome<unknown>, unknown> {
  const { project, launchKey } = s.facts!;
  return yield* agent({
    name: `switch-${k}`,
    kind: 'switch',
    brief: g.brief,
    project,
    workspace: { type: 'root' },
    model: g.switcher.engine,
    title: `${launchKey} switch ${k}`,
    timeout: SWITCH_TIMEOUT,
  });
}

/** `confirm-<k>`: the switcher's result, the idle end and the thread's newest messages. */
function* confirm(
  s: RunState,
  k: number,
  r: SwitchResult,
  idleEnded: boolean,
  g: { impl: Resolved },
): Generator<Op, Confirm, unknown> {
  const { deps, runId } = s;
  const threadId = s.threadId!;
  return yield* step(`confirm-${k}`, async () =>
    confirmSwitch(r, idleEnded, await threadShow(deps.t3, threadId, 4), g.impl, switchId(runId, k)),
  );
}

/** `guard-switch-<k>`: the switch guard; a `blocked` label holds it on `<run id>/hold` until the label is gone. */
function* switchGuardHeld(
  s: RunState,
  k: number,
): Generator<Op, Exclude<SwitchGuardOutcome, { kind: 'hold' }>, unknown> {
  const { deps, runId } = s;
  const facts = s.facts!;
  const threadId = s.threadId!;
  for (let h = 0; ; h++) {
    const name = h === 0 ? `guard-switch-${k}` : `guard-switch-${k}-${h}`;
    const done = [...s.done];
    const g = yield* step(name, async (io) =>
      switchGuard(
        deps,
        facts,
        done,
        k,
        threadId,
        runId,
        { ledger: await readLedger(io.store, runId) },
        { io, runId, seen: seenOf(s) },
      ),
    );
    if (g.kind !== 'hold') return g;
    yield* wait({
      name: `hold-switch-${k}-${h}`,
      channel: holdChannel(runId),
      timeout: HOLD_TIMEOUT,
      waiting: { kind: 'hold' },
    });
  }
}

/** Switch attempt `k`: its guard, the switcher, the idle looks when its turn did not end, then the confirmation. */
function* switchAttempt(s: RunState, k: number): Generator<Op, SwitchAttempt, unknown> {
  const g = yield* switchGuardHeld(s, k);
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'ready') return yield* stopRun(s.runId, g.reason, g.kind === 'gap' ? 'switch-failed' : 'guard');
  const out = yield* switcher(s, k, g);
  const route = afterSwitcher(out as AgentOutcome<SwitchResult>);
  const failed = { failed: switcherDetail(out) };
  if (route === 'retry') return failed;
  const idleEnded = route === 'idle-check';
  if (idleEnded && !(yield* idleWait(s, k))) return failed;
  const c = yield* confirm(s, k, out.value as SwitchResult, idleEnded, g);
  if (!c.ok) return { failed: c.detail === '' ? null : c.detail };
  s.confirmed = g.impl;
  return true;
}

/** Switch attempts until one is confirmed, at most 3 over the whole run; then the stop. */
function* switchModel(s: RunState): Generator<Op, true | RunEnd, unknown> {
  while (s.switches < MAX_SWITCHES) {
    const r = yield* switchAttempt(s, ++s.switches);
    if (r === true || 'outcome' in r) return r;
    s.switchDetail = r.failed;
  }
  return yield* stopRun(s.runId, `the switch did not succeed: ${s.switchDetail ?? 'no detail'}`, 'switch-failed');
}

/** `guard-<t>-<g>` of the apply turn until it gives the turn; a reswitch switches again first. */
function* applyGuarded(
  s: RunState,
  change: string,
  head: string,
): Generator<Op, AgentOutcome<unknown> | RunEnd, unknown> {
  for (;;) {
    const first = s.guards[s.turn] === undefined;
    const g = yield* guardTurn(s, { brief: 'apply', head, change, confirmed: s.confirmed!, first });
    if ((g.kind === 'turn' || g.kind === 'reswitch') && s.cutoff === null) s.cutoff = g.cutoff;
    if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
    if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
    if (g.kind === 'fail') return yield* stopRun(s.runId, g.reason, 'guard');
    if (g.kind === 'turn') {
      return yield* agent({
        name: `turn-${s.turn}`,
        kind: 'task',
        brief: g.brief,
        thread: s.thread,
        timeout: TURN_TIMEOUT,
      });
    }
    const switched = yield* switchModel(s);
    if (switched !== true) return switched;
  }
}

/** `phase-care`: written or skipped gives true; a guard that finds `pr` merged settles; anything else stops. */
function* phaseCare(s: RunState, pr: PrRef): Generator<Op, true | RunEnd, unknown> {
  const r = yield* owned(
    ownedOp('phase-care', 'phase-care', s.facts!, [...s.done], s.deps, undefined, {
      runId: s.runId,
      seen: seenOf(s),
    }),
  );
  if (isDone(r)) {
    s.done.push({ t: 'phase-care' });
    return true;
  }
  if (r.action === 'taken-over') return yield* stopRun(s.runId, r.detail, 'takeover');
  if (r.action !== 'merged') return yield* stopRun(s.runId, r.detail, 'guard');
  if (r.detail !== String(pr.number))
    return yield* stopRun(s.runId, `the merged pull request #${r.detail} is not #${pr.number}`, 'check-failed');
  return yield* settled(s, pr.url);
}

/** `ask-<q>` on the cases not yet acknowledged: going on acknowledges them; a stop or no answer ends the run. */
function* carePause(s: RunState, pr: PrRef, cases: CareCase[]): Generator<Op, PauseAnswer, unknown> {
  const n = ++s.ask;
  yield* pauseNotice(s, `care-${n}`, 'a decision on the care cases', cases.map((c) => c.key).join('\n'));
  const a = yield* ask({
    name: `ask-${n}`,
    title: `The pull request of ${s.facts!.launchKey} needs a care turn, which this run does not give`,
    choices: [GO_ON, 'stop'],
    data: { pullRequest: pr.url, cases },
  });
  const answer = answerOf(a);
  if (answer !== 'go-on') return answer;
  s.acked.push(...cases.map((c) => c.key));
  return answer;
}

/** `pr-<n>`: merged settles, closed stops, an open pull request with new cases pauses; null goes on to the merged wait. */
function* careRound(s: RunState, n: number, pr: PrRef, head: string): Generator<Op, RunEnd | null, unknown> {
  const { deps } = s;
  const facts = s.facts!;
  const cutoff = s.cutoff!;
  const round = yield* step(`pr-${n}`, () => readRound(deps.gh, facts, pr.url, cutoff, head));
  if (round.state === 'merged') return yield* settled(s, pr.url);
  if (round.state === 'closed') return yield* stopRun(s.runId, CLOSED_UNMERGED, 'pr-closed');
  const cases = unacknowledged(round.cases, s.acked);
  if (cases.length === 0) return null;
  const answer = yield* carePause(s, pr, cases);
  if (answer === 'go-on') return null;
  return yield* stopRun(s.runId, CARE_TURN, pauseCode(answer));
}

/** Rounds `n` of `checks-<n>`, `pr-<n>` and `merged-<n>` until the pull request merges or the run stops. */
function* careRounds(s: RunState, pr: PrRef, head: string): Generator<Op, RunEnd, unknown> {
  const { project } = s.facts!;
  let standing: Standing | null = null;
  for (let n = 1; ; n++) {
    if (standing === null || standing.state === 'open') {
      yield* prWait({
        name: `checks-${n}`,
        project,
        url: pr.url,
        until: 'checks',
        timeout: CHECKS_TIMEOUT,
        waiting: { kind: 'checks', pr: pullNumber(pr.url) },
      });
    }
    const ended = yield* careRound(s, n, pr, head);
    if (ended !== null) return ended;
    standing = yield* prWait({
      name: `merged-${n}`,
      project,
      url: pr.url,
      until: 'merged',
      timeout: MERGED_TIMEOUT,
      waiting: { kind: 'merge', pr: pullNumber(pr.url) },
    });
  }
}

/** `check-<t>` of the implement `done`: merged settles, open writes `phase-care` and waits in care rounds. */
function* afterImplement(s: RunState, done: DoneResult): Generator<Op, RunEnd, unknown> {
  const { deps } = s;
  const facts = s.facts!;
  const transitions = [...s.done];
  const head = done.head!;
  const url = done.pullRequest!;
  const check = yield* step(`check-${s.turn}`, () => checkImplementDone(deps, facts, transitions, head, url));
  if (check.route === 'stop') return yield* stopRun(s.runId, check.reason, 'check-failed');
  if (check.route === 'merged') return yield* settled(s, check.pr.url);
  // A care restart's board already holds `care`, which its proof established: it writes no Run phase.
  if (!s.done.some((d) => d.t === 'phase-care')) {
    const cared = yield* phaseCare(s, check.pr);
    if (cared !== true) return cared;
  }
  return yield* careRounds(s, check.pr, head);
}

/** The switch, `phase-implement`, the apply turn and the routes of its results. */
function* applyTurn(s: RunState, check: PlanCheck & { ok: true }, head: string): Generator<Op, RunEnd, unknown> {
  const switched = yield* switchModel(s);
  if (switched !== true) return switched;
  if (!s.done.some((d) => d.t === 'phase-implement')) {
    const ended = yield* transition(s, 'phase-implement', 'phase-implement');
    if (ended !== null) return ended;
  }
  s.turn += 1;
  const out = yield* applyGuarded(s, check.change, head);
  if (turnEnded(out)) return out;
  const result = yield* turnResult(s, 'implement', out);
  if (isEnd(result)) return result;
  const done = yield* routeResult(s, 'implement', result);
  if ('outcome' in done) return done;
  return yield* afterImplement(s, done);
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
  if (!check.ok) return yield* stopRun(s.runId, check.reason, 'check-failed');
  return yield* applyTurn(s, check, head);
}

/** After the plan turn: a stop, the Run thread, then the failure, the invalid result or the route. */
function* afterPlanTurn(s: RunState, out: AgentOutcome<unknown>): Generator<Op, RunEnd, unknown> {
  const id = out.threadId;
  const failure = `the plan turn failed: ${failReason(out)}`;
  const stopped = stoppedReason(out);
  if (stopped !== null) return yield* stopRun(s.runId, `${stopped} (thread ${id ?? 'unknown'})`, 'thread-stopped');
  if (id === undefined)
    return yield* stopRun(
      s.runId,
      out.outcome === 'failed' ? failure : 'the plan turn returned no thread',
      'turn-failed',
    );
  s.thread = out.thread;
  s.threadId = id;
  const ended = yield* transition(s, 'run-thread', 'run-thread', id);
  if (ended !== null) return ended;
  if (out.outcome === 'failed') return yield* stopRun(s.runId, `${failure} (thread ${id})`, 'turn-failed');
  const result = validateResult(out.value, 'plan');
  if (!result.ok) return yield* stopRun(s.runId, `${result.reason} (thread ${id})`, 'turn-failed');
  return yield* planRoutes(s, result.value);
}

/** `guard-1-1`, the plan turn `turn-1`, and what follows it. */
function* planTurn(s: RunState): Generator<Op, RunEnd, unknown> {
  s.turn = 1;
  const g = yield* guardTurn(s, { brief: 'start' });
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterPlanTurn(s, out);
}

/** What one prelaunch pass decided: the run is past its launch, the proof refused, or the proof it found. */
type Launched = {
  kind: 'launched';
  facts: ClaimFacts;
  established: Transition[];
  /** The run's phase writes confirmed against the board, not merely intended. */
  phases: Transition[];
  threadId: string;
  /** The model the thread was launched on, and the care cut-off of that launch, kept across a recovery. */
  model: Resolved | null;
  cutoff: string | null;
};

type Prelaunch = Launched | { kind: 'refused'; reason: string } | { kind: 'proved'; proof: RestartProof };

/** The end of the prelaunch passes: the run ended, or the token its guard is named with and its own thread, if launched. */
type PrelaunchPass = { ended: RunEnd } | { token: string; threadId: string | null };

/** An owned phase intent precedes its write. Restore only phases that the board confirms have taken effect. */
async function confirmedPhases(deps: Deps, facts: ClaimFacts, ledger: Ledger): Promise<Transition[]> {
  const implement = ledger.intents.includes('phase-implement');
  const care = ledger.intents.includes('phase-care');
  if (!implement && !care) return [];
  const { items } = await rereadIssue(deps.gh, facts.repo, facts.issue, facts.projectId);
  const phase = items.length === 1 && items[0]!.id === facts.itemId ? items[0]!.runPhase?.name : undefined;
  const confirmed: Transition[] = [];
  if (implement && (phase === 'implement' || (care && phase === 'care'))) confirmed.push('phase-implement');
  if (care && phase === 'care') confirmed.push('phase-care');
  return confirmed;
}

/**
 * `restart-proof-<token>`: one prelaunch pass inside the board's pool. The token is fresh on every pass, so a run resumed
 * at any step before its first turn — a pause, a server restart or a hold — proves again instead of replaying a stale
 * proof from the journal. Once the run's record holds its thread, the launch has happened: the proof is not made again.
 */
async function launchedPass(
  io: Io,
  deps: Deps,
  runId: string,
  resume: RestartInput['resume'],
): Promise<Launched | null> {
  const record = await readRecordRequired(io.store, runId);
  const ledger = await readLedger(io.store, runId);
  const facts = ledger?.facts ?? null;
  const threadId = record?.threadId ?? (facts === null ? null : await ownThread(deps, facts, runId));
  if (threadId === null) return null;
  // A recovered thread is recorded at once, so a later pass takes the fast path.
  if (record?.threadId === undefined) await patchRecordRequired(io.store, runId, { threadId });
  if (ledger === null || facts === null) throw new Error('the launched restart has no readable claim facts');
  const model = record?.restartModel ?? null;
  const cutoff = record?.restartCutoff ?? null;
  if (resume !== 'plan' && (model === null || cutoff === null)) {
    throw new Error('the launched restart has no recorded implement model or care cutoff');
  }
  return {
    kind: 'launched',
    facts,
    established: ledger.established,
    phases: await confirmedPhases(deps, facts, ledger),
    threadId,
    model,
    cutoff,
  };
}

function* restartProof(s: RunState, token: string): Generator<Op, Prelaunch, unknown> {
  const input = s.restart!;
  return yield* within(boardPool(input.board), () =>
    step<Prelaunch>(`restart-proof-${token}`, async (io): Promise<Prelaunch> => {
      const launched = await launchedPass(io, s.deps, s.runId, input.resume);
      if (launched !== null) return launched;
      const proof = await proveRestart(s.deps, io, input, s.runId);
      return proof.ok ? { kind: 'proved', proof } : { kind: 'refused', reason: proof.reason };
    }),
  );
}

/**
 * The state a resumed run's skip needs: the facts and the established claim from its ledger, the transitions the run
 * itself wrote, and the model and care cut-off its launch recorded.
 */
function restoreLaunch(s: RunState, pass: Launched): void {
  s.facts = pass.facts;
  s.established = pass.established;
  s.done = withEstablished(
    pass.phases.map((t) => ({ t })),
    pass.established,
  );
  s.launchModel = pass.model;
  s.confirmed = pass.model;
  s.cutoff = pass.cutoff;
}

/** The proof's facts and reads into the run's state: its guards treat the established claim as done. */
function applyProof(s: RunState, proof: Extract<RestartProof, { ok: true }>): void {
  s.facts = proof.facts;
  s.established = proof.established;
  s.done = withEstablished([], proof.established);
  s.restartHead = proof.head;
  s.restartChange = proof.change;
  s.restartFolder = proof.folder;
  s.restartWorktree = s.restart!.worktree ?? null;
  s.confirmed = proof.model;
  s.launchModel = s.restart!.resume === 'plan' ? null : proof.model;
}

/**
 * The restart's proof loop: inside the pool, then a hold outside it while a foreign `blocked` is on the issue, and the
 * whole proof again once it is gone, so a claim or worktree changed during the hold is seen before the first turn.
 */
function* restartProofs(s: RunState): Generator<Op, PrelaunchPass, unknown> {
  const input = s.restart!;
  for (;;) {
    const token = s.deps.nonce();
    const pass = yield* restartProof(s, token);
    if (pass.kind === 'launched') {
      restoreLaunch(s, pass);
      return { token, threadId: pass.threadId };
    }
    if (pass.kind === 'refused') return { ended: yield* stopRun(s.runId, pass.reason, 'before-claim') };
    const proof = pass.proof;
    if (!proof.ok) return { ended: yield* stopRun(s.runId, proof.reason, 'before-claim') };
    applyProof(s, proof);
    if (proof.label !== 'foreign') return { token, threadId: null };
    const state = yield* step(`restart-labels-${token}`, () =>
      readBlocked(s.deps, { repo: input.repo, issue: input.issue }),
    );
    if (state === 'clear') return { token, threadId: null };
    yield* wait({
      name: `hold-restart-${token}`,
      channel: holdChannel(s.runId),
      timeout: HOLD_TIMEOUT,
      waiting: { kind: 'hold' },
    });
  }
}

/** The thread of a restart's first turn, read back; a failed read is no thread. */
async function shownThread(deps: Deps, id: string): Promise<ThreadShow | null> {
  try {
    return await threadShow(deps.t3, id);
  } catch {
    return null;
  }
}

/** Why the first turn's thread is not the restart's: another title, another branch, or archived; null when it is. */
function restartThreadReason(show: ThreadShow | null, facts: ClaimFacts): string | null {
  if (show === null) return "the first turn's thread cannot be read";
  if (show.title !== facts.launchKey) return `the thread ${show.id} is titled ${show.title}, not ${facts.launchKey}`;
  if (show.branch !== facts.branch)
    return `the thread ${show.id} is on branch ${String(show.branch)}, not ${facts.branch}`;
  return show.archived ? `the thread ${show.id} is archived` : null;
}

/** Steps 12 to 14 of the restart's first thread, then the result's routes: a stop or an invalid value ends it stopped. */
function* afterRestartTurn(s: RunState, out: AgentOutcome<unknown>): Generator<Op, RunEnd, unknown> {
  const input = s.restart!;
  const phase: Phase = input.resume === 'plan' ? 'plan' : 'implement';
  const id = out.threadId;
  if (id === undefined) {
    const noThread =
      out.outcome === 'failed' ? `the ${phase} turn failed: ${failReason(out)}` : 'the first turn returned no thread';
    return yield* stopRun(s.runId, noThread, 'turn-failed');
  }
  s.thread = out.thread;
  s.threadId = id;
  // The record names the launched thread at once, so a resume after the launch never mistakes its own thread for a
  // competing launch: the prelaunch pass reads this and skips the proof.
  yield* step('restart-launched', async (io) => {
    await patchRecordRequired(io.store, s.runId, { threadId: id });
    return { threadId: id };
  });
  const show = yield* step(`restart-thread-${s.turn}`, () => shownThread(s.deps, id));
  const mismatch = restartThreadReason(show, s.facts!);
  if (mismatch !== null) return yield* stopRun(s.runId, mismatch, 'check-failed');
  const ctx: RestartCtx = {
    deps: s.deps,
    runId: s.runId,
    board: s.input.board,
    facts: s.facts!,
    restart: input,
    established: s.established,
  };
  yield* finishRestart(ctx, id);
  s.done.push({ t: 'run-thread', value: id });
  const moved = yield* modelAfterTurn(s);
  if (moved !== null) return moved;
  return yield* restartedResult(s, out, phase);
}

/** A fresh read of the implement model after the first turn: a change since the launch ends the run, as before it. */
function* modelAfterTurn(s: RunState): Generator<Op, RunEnd | null, unknown> {
  if (s.launchModel === null) return null;
  const model = yield* step(`restart-model-${s.turn}`, () => implementModelOf(s.deps, s.facts!));
  if (!model.ok) return yield* stopRun(s.runId, `implement model: ${model.gap}`, 'switch-failed');
  return launchModelChanged(s.launchModel, model.value)
    ? yield* stopRun(s.runId, MODEL_CHANGED, 'switch-failed')
    : null;
}

/** The restart's first result after steps 12 to 14: a stop, a failure or an invalid value ends the run stopped. */
function* restartedResult(s: RunState, out: AgentOutcome<unknown>, phase: Phase): Generator<Op, RunEnd, unknown> {
  const at = ` (thread ${s.threadId})`;
  const stopped = stoppedReason(out);
  if (stopped !== null) return yield* stopRun(s.runId, `${stopped}${at}`, 'thread-stopped');
  if (out.outcome === 'failed') {
    return yield* stopRun(s.runId, `the ${phase} turn failed: ${failReason(out)}${at}`, 'turn-failed');
  }
  const result = validateResult(out.value, phase);
  if (!result.ok) return yield* stopRun(s.runId, `${result.reason}${at}`, 'turn-failed');
  if (phase === 'plan') return yield* planRoutes(s, result.value);
  const done = yield* routeResult(s, 'implement', result.value);
  return 'outcome' in done ? done : yield* afterImplement(s, done);
}

/**
 * The restart's first guard: the proof, then the guard, and after a hold both again — a hold is one of the
 * interruptions after which the whole proof is made again, inside the pool, before the first agent step.
 */
function* restartFirstGuard(s: RunState, specOf: () => TurnSpec): Generator<Op, TurnGuardOutcome | RunEnd, unknown> {
  for (;;) {
    const pass = yield* restartProofs(s);
    if ('ended' in pass) return pass.ended;
    // A resumed launch may be before or after step 12: "Run thread" is the launched thread or still empty.
    const current: Current | null =
      pass.threadId === null
        ? null
        : { spec: transitionSpec('run-thread', s.facts!, pass.threadId), intentRecorded: true };
    const g = yield* guardOnce(s, specOf(), pass.token, current);
    if (g.kind !== 'hold') return g;
    yield* wait({
      name: `hold-${s.turn}-${s.guards[s.turn]}`,
      channel: holdChannel(s.runId),
      timeout: HOLD_TIMEOUT,
      waiting: { kind: 'hold' },
    });
  }
}

const endedGuard = (g: TurnGuardOutcome | RunEnd): g is RunEnd => 'outcome' in g;

/** `guard-1-1` of a plan restart, the plan turn on the plan model, then the restart's end and its routes. */
function* restartPlanTurn(s: RunState): Generator<Op, RunEnd, unknown> {
  s.turn = 1;
  const g = yield* restartFirstGuard(s, () => ({ brief: 'start' }));
  if (endedGuard(g)) return g;
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterRestartTurn(s, out);
}

/** The apply spec of a restart's first guard, built from the proof's reads. */
function restartApplySpec(s: RunState): TurnSpec {
  return {
    brief: 'apply',
    head: s.restartHead ?? '',
    change: s.restartChange ?? '',
    ...(s.restartFolder === null ? {} : { folder: s.restartFolder }),
    confirmed: s.confirmed,
    first: s.cutoff === null,
  };
}

/** The apply instruction of a restart in implement or care: a new thread on the implement model, no switch at all. */
function* restartApplyTurn(s: RunState): Generator<Op, RunEnd, unknown> {
  s.turn = 1;
  const g = yield* restartFirstGuard(s, () => restartApplySpec(s));
  if (endedGuard(g)) return g;
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind === 'reswitch') return yield* stopRun(s.runId, MODEL_CHANGED, 'switch-failed');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const held = yield* restartModelHeld(s, g);
  if (held !== null) return held;
  if (s.cutoff === null) s.cutoff = g.cutoff;
  s.launchModel = g.model;
  const facts = s.facts!;
  const out = yield* agent({
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    project: facts.project,
    model: g.model.engine,
    workspace: launchWorkspace(s),
    title: facts.launchKey,
    timeout: TURN_TIMEOUT,
  });
  return yield* afterRestartTurn(s, out);
}

/** A restart run: its first guard proves the restart inside the pool, then its first turn and the restart's end. */
function* restartRun(input: RestartInput, runId: string, deps: Deps): Generator<Op, RunEnd, unknown> {
  const s = newState(input, runId, deps);
  s.restart = input;
  yield* named(runNaming(input));
  return yield* input.resume === 'plan' ? restartPlanTurn(s) : restartApplyTurn(s);
}

/** `record`: the run's own record, created in its first step. */
function* recordStart(runId: string, input: RunInput): Generator<Op, void, unknown> {
  yield* step('record', async (io) => {
    const record = newRecord(input);
    await io.store.put(recordKey(runId), record);
    return record;
  });
}

/**
 * The task run: its record, then the look and the claim inside the board's pool, then the plan turn, the Run thread
 * and the routes of its results.
 */
export function* taskRun(input: RunInput, runId: string, deps: Deps): Generator<Op, RunEnd, unknown> {
  yield* recordStart(runId, input);
  if (isRestart(input)) return yield* restartRun(input, runId, deps);
  const s = newState(input, runId, deps);
  const claimed = yield* within(boardPool(input.board), () => lookAndClaim(s, input));
  if (claimed !== true) return claimed;
  return yield* planTurn(s);
}
