import {
  checkImplementDone,
  checkPlanDone,
  issueState,
  mergedIdentity,
  VIEW_FIELDS,
  viewPullRequest,
} from './lib/advance.mts';
import { rereadIssue } from './lib/board.mts';
import { assignOp, factsOp, holdChannel, judgeLook, NO_SLOT, ownedOp, readLook, turnGuard } from './lib/claim.mts';
import { emptyLedger, patchQuestion, readLedger, readQuestion, recordQuestion } from './lib/ledger.mts';
import { agent, ask, named, owned, prWait, skip, sleep, step, stopRun, wait, within } from './lib/ops.mts';
import {
  addBlockedLabel,
  boardOurs,
  claimHolds,
  decideAnswerLabel,
  LABEL_NOTE,
  LOST_OWNERSHIP,
  LOST_RELEASE,
  notify,
  parkedText,
  postAnswer,
  postQuestion,
  postTakeover,
  questionNeed,
  readBlocked,
  replayBlocked,
  type QuestionLabelWrite,
  type QuestionPost,
  type QuestionTarget,
} from './lib/owner.mts';
import { findPullRequest, readRound, unacknowledged } from './lib/pr.mts';
import { readInUse } from './lib/ready.mts';
import { clip, isRestart, validateResult } from './lib/result.mts';
import { newRecord, patchRecord, patchRecordRequired, readRecordRequired, recordKey } from './lib/run-record.mts';
import { boardPool, runKey, runNaming } from './lib/run-key.mts';
import { threadShow } from './lib/server.mts';
import { finishRestart, guardLedger, ownThread, proveRestart } from './lib/restart-run.mts';
import {
  afterSwitcher,
  confirmSwitch,
  implementModelOf,
  isIdle,
  launchModelChanged,
  switchGuard,
  switchId,
} from './lib/switch.mts';
import { transitionSpec, withEstablished } from './lib/snapshot.mts';
import type {
  AgentOutcome,
  AskAnswer,
  BriefBase,
  CareCase,
  ClaimFacts,
  Confirm,
  Deps,
  DoneResult,
  Io,
  Op,
  OwnedResult,
  Phase,
  PlanCheck,
  PrRef,
  QuestionRecord,
  QuestionResult,
  Resolved,
  RestartCtx,
  RestartInput,
  RestartProof,
  Routed,
  RunEnd,
  OrdinaryInput,
  RunInput,
  RunState,
  Settled,
  Standing,
  StepResult,
  StopCode,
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
  WaitingResult,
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
const HOLD_TIMEOUT = '24 hours';
const GO_ON = 'go on waiting';
const NO_REASON = 'no reason given';
const SWITCH_TIMEOUT = '45 minutes';
const MAX_SWITCHES = 3;
const IDLE_LOOKS = 30;
const MERGED_TIMEOUT = '24 hours';
const CARE_TURN = 'the pull request needs a care turn, which this run does not give';
const CLOSED_UNMERGED = 'the pull request was closed without merging';

const isEnd = (r: Routed): r is RunEnd => 'outcome' in r;

/** The ordinary payload a claim write needs; a restart makes none, and a call that asks for one is a mistake. */
function ordinaryOf(input: RunInput): OrdinaryInput {
  if (!isRestart(input)) return input;
  throw new Error('a restart makes no claim write');
}
const turnEnded = (o: AgentOutcome<unknown> | RunEnd): o is RunEnd =>
  o.outcome === 'completed' || o.outcome === 'stopped';

function newState(input: RunInput, runId: string, deps: Deps): RunState {
  return {
    input,
    restart: null,
    established: [],
    launchModel: null,
    restartHead: null,
    restartChange: null,
    restartFolder: null,
    restartWorktree: null,
    runId,
    deps,
    facts: null,
    done: [],
    turn: 0,
    guards: {},
    ask: 0,
    switches: 0,
    switchDetail: null,
    thread: null,
    threadId: null,
    confirmed: null,
    cutoff: null,
    acked: [],
  };
}

const isDone = (r: OwnedResult): boolean => r.action === 'write' || r.action === 'skip';

/** One owned transition: a write or a skip makes it done; anything else stops the run. */
function* transition(s: RunState, name: string, t: Transition, value?: string): Generator<Op, RunEnd | null, unknown> {
  const done = [...s.done];
  const op =
    t === 'assign'
      ? assignOp(name, s.facts!, done, s.deps, ordinaryOf(s.input))
      : ownedOp(name, t, s.facts!, done, s.deps, value);
  if (t === 'run-thread' && value !== undefined) op.runRecord = { threadId: value };
  const r = yield* owned(op);
  if (!isDone(r)) return r.detail === NO_SLOT ? yield* skip(r.detail) : yield* stopRun(s.runId, r.detail, 'guard');
  s.done.push(value === undefined ? { t } : { t, value });
  return null;
}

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

/** The ledger a guard judges on: a restart's guard reads the label events while its `blocked` is its own. */
async function guardLedgerOf(s: RunState, io: Io): Promise<Ledger | null> {
  return s.restart === null
    ? readLedger(io.store, s.runId)
    : guardLedger(s.deps, s.facts!, s.restart, io.store, s.runId);
}

/**
 * `guard-<t>-<g>` once: the turn's guard, model and brief from one read, which may answer `hold`. A restart's first
 * guard is named with its proof's token, so a fresh proof never replays an old brief.
 */
function* guardOnce(
  s: RunState,
  spec: TurnSpec,
  token?: string,
  current: Current | null = null,
): Generator<Op, TurnGuardOutcome, unknown> {
  const t = s.turn;
  const g = (s.guards[t] ?? 0) + 1;
  s.guards[t] = g;
  const base = briefBase(s);
  const facts = s.facts!;
  const done = [...s.done];
  const name = token === undefined ? `guard-${t}-${g}` : `guard-${t}-${g}-${token}`;
  return yield* step(name, async (io) => {
    const outcome = await turnGuard(s.deps, facts, done, base, spec, { ledger: await guardLedgerOf(s, io) }, current);
    // The fresh first guard has the exact model and cutoff of the pending launch. Persist them before yielding the
    // agent op; a replay with no launch can prove again, but a replay with a thread must not replace either value.
    if (token !== undefined && current === null && outcome.kind === 'turn' && outcome.cutoff !== null) {
      await patchRecordRequired(io.store, s.runId, { restartModel: outcome.model, restartCutoff: outcome.cutoff });
    }
    return outcome;
  });
}

/** The number of a pull request URL, as a wait's marker records it; undefined for a URL that names none. */
function pullNumber(url: string): number | undefined {
  const m = /\/pull\/(\d+)/.exec(url);
  return m === null ? undefined : Number(m[1]);
}

/** `guard-<t>-<g>`: the turn's guard, model and brief from one read; a `blocked` label holds it on `<run id>/hold`. */
function* guardTurn(s: RunState, spec: TurnSpec): Generator<Op, TurnGuardOutcome, unknown> {
  for (;;) {
    const outcome = yield* guardOnce(s, spec);
    if (outcome.kind !== 'hold') return outcome;
    yield* wait({
      name: `hold-${s.turn}-${s.guards[s.turn]}`,
      channel: holdChannel(s.runId),
      timeout: HOLD_TIMEOUT,
      waiting: { kind: 'hold' },
    });
  }
}

function guardStop(g: Exclude<TurnGuardOutcome, TurnGuardValue>): string {
  return g.kind === 'fail' ? g.reason : `the turn guard answered ${g.kind}`;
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

/** The engine's failure reason, cut to 500 characters. */
function failReason(out: AgentOutcome<unknown>): string {
  return out.reason === undefined ? NO_REASON : clip(out.reason);
}

/** The reason of a `stopped` result, decided before validation, so an empty reason still stops. */
function stoppedReason(out: AgentOutcome<unknown>): string | null {
  const v = out.value as { kind?: unknown; reason?: unknown } | null | undefined;
  if (out.outcome !== 'done' || typeof v !== 'object' || v === null || v.kind !== 'stopped') return null;
  return typeof v.reason === 'string' && v.reason !== '' ? clip(v.reason) : NO_REASON;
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
  if (!r.ok) return yield* stopRun(s.runId, r.reason, 'check-failed');
  return { outcome: 'completed', issueState: r.issueState, pullRequest: url };
}

/** A later turn's outcome as a result: a stop, a failure or an invalid value ends the run. */
function* turnResult(s: RunState, phase: Phase, out: AgentOutcome<unknown>): Generator<Op, Routed, unknown> {
  const stopped = stoppedReason(out);
  if (stopped !== null) return { kind: 'stopped', reason: stopped };
  const at = ` (thread ${s.threadId})`;
  if (out.outcome === 'failed')
    return yield* stopRun(s.runId, `the ${phase} turn failed: ${failReason(out)}${at}`, 'turn-failed');
  const result = validateResult(out.value, phase);
  return result.ok ? result.value : yield* stopRun(s.runId, `${result.reason}${at}`, 'turn-failed');
}

/** `guard-<t>-<g>`, then turn `t` in the run's thread: its raw outcome, or the guard's end (merged settles). */
function* guardedTurn(
  s: RunState,
  spec: TurnSpec,
  guardCode: StopCode = 'guard',
): Generator<Op, AgentOutcome<unknown> | RunEnd, unknown> {
  s.turn += 1;
  const g = yield* guardTurn(s, spec);
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), guardCode);
  const ended = yield* restartModelHeld(s, g);
  if (ended !== null) return ended;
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

/** What the question route needs of the run: its claim, the board and the ask number its steps are named by. */
interface QuestionCtx {
  deps: Deps;
  runId: string;
  board: string;
  facts: ClaimFacts;
  phase: Phase;
  /** The number of the ask this route makes: its steps, the ask and the notice's reason share it. */
  ask: number;
}

/** The question comment's own guarded step: what was posted, and the comment's id and marker state in the ledger. */
function* questionCommentStep(
  ctx: QuestionCtx,
  target: QuestionTarget,
  q: QuestionResult,
  foreign: boolean,
): Generator<Op, QuestionPost, unknown> {
  const n = ctx.ask;
  return yield* step<QuestionPost>(`question-${n}-comment`, async (io) => {
    const post = await postQuestion(ctx.deps, target, ctx.facts, ctx.phase, q, foreign);
    const patch: Partial<QuestionRecord> = post.foreign ? { label: 'foreign' } : {};
    if (post.commentId !== undefined) patch.commentId = post.commentId;
    if (Object.keys(patch).length > 0) await patchQuestion(io.store, ctx.runId, patch);
    return post;
  });
}

/**
 * The `blocked` write's own guarded step: `adding` first, a replay by the events, then the add and its read back. The label
 * is never added without a recorded ownership intent, and a refused ownership write is reported as `lost`, so the run
 * cannot go on under a label its ledger does not own.
 */
function* questionLabelStep(
  ctx: QuestionCtx,
  target: QuestionTarget,
  post: QuestionPost,
  foreign: boolean,
  recorded: boolean,
): Generator<Op, QuestionLabelWrite, unknown> {
  const n = ctx.ask;
  return yield* step<QuestionLabelWrite>(`question-${n}-label`, async (io) => {
    if (foreign || post.foreign) return { label: 'foreign' };
    if (!post.posted) return { label: 'none' };
    if (!recorded) return { label: 'none', note: LABEL_NOTE };
    const current = await readQuestion(io.store, ctx.runId);
    return current?.label === 'adding' ? replayLabel(ctx, target, current, io) : addLabel(ctx, target, io);
  });
}

/** The label of a step 4 replay: the events decide, and a refused write is a lost ownership. */
async function replayLabel(
  ctx: QuestionCtx,
  target: QuestionTarget,
  current: QuestionRecord,
  io: Io,
): Promise<QuestionLabelWrite> {
  const replayed = await replayBlocked(ctx.deps, target, current, ctx.facts.agent);
  const saved = await patchQuestion(io.store, ctx.runId, { label: replayed.label });
  return saved === null ? { ...replayed, lost: LOST_OWNERSHIP } : replayed;
}

/** A fresh step 4: the claim guard, `adding`, the add and its read back; a refused ownership write is a lost ownership. */
async function addLabel(ctx: QuestionCtx, target: QuestionTarget, io: Io): Promise<QuestionLabelWrite> {
  if (!(await claimHolds(ctx.deps, ctx.facts))) return { label: 'none', note: LABEL_NOTE };
  const adding = await patchQuestion(io.store, ctx.runId, {
    label: 'adding',
    addingAt: ctx.deps.now().toISOString(),
  });
  if (adding === null) return { label: 'none', note: LABEL_NOTE };
  const write = await addBlockedLabel(ctx.deps, target);
  const saved = await patchQuestion(io.store, ctx.runId, { label: write.label });
  return saved === null ? { ...write, lost: LOST_OWNERSHIP } : write;
}

/** The notice's own guarded step: the board must still name this server; a failed send is not the run's failure. */
function* questionNoticeStep(
  ctx: QuestionCtx,
  q: QuestionResult,
  post: QuestionPost,
  label: QuestionLabelWrite,
): Generator<Op, void, unknown> {
  const { deps, facts, runId, board } = ctx;
  yield* step(`question-${ctx.ask}-notice`, async (io) => {
    if (!(await boardOurs(deps, facts))) return { sent: 'not ours' };
    const values = {
      repo: facts.repo,
      issue: String(facts.issue),
      attempt: String(facts.attempt),
      need: questionNeed(post, label),
      textQuoted: parkedText(q),
    };
    try {
      return { sent: await notify(deps, io.store, board, runId, `question-${ctx.ask}`, values) };
    } catch {
      return { sent: 'failed' };
    }
  });
}

/** What the handshake left behind: why the label's ownership was lost, when it was, and the label state it recorded. */
interface HandshakeResult {
  lost: string | null;
  label: QuestionLabelWrite['label'];
}

/** Steps 1 to 5: record the question, read the labels, post the comment, write `blocked`, then the notice. */
function* questionHandshake(ctx: QuestionCtx, q: QuestionResult): Generator<Op, HandshakeResult, unknown> {
  const { deps, runId } = ctx;
  const target: QuestionTarget = { repo: ctx.facts.repo, issue: ctx.facts.issue };
  const n = ctx.ask;
  const question: QuestionRecord = {
    text: clip(q.text),
    label: 'none',
    ...(q.parked === undefined ? {} : { parked: clip(q.parked) }),
  };
  const recorded = yield* step<boolean>(
    `question-${n}-record`,
    async (io) => (await recordQuestion(io.store, runId, question)) !== null,
  );
  const foreign = yield* step<boolean>(`question-${n}-labels`, async (io) => {
    const state = await readBlocked(deps, target);
    if (state === 'foreign') await patchQuestion(io.store, runId, { label: 'foreign' });
    return state === 'foreign';
  });
  const post = yield* questionCommentStep(ctx, target, q, foreign);
  const label = yield* questionLabelStep(ctx, target, post, foreign, recorded);
  // A refused ownership write does not fail the run: the notice and the ask still follow, and the answer turn is kept
  // from running on a label this run could not release.
  yield* questionNoticeStep(ctx, q, post, label);
  return { lost: label.lost ?? null, label: label.label };
}

/**
 * The answer's own steps: its comment, guarded, then the label decision, guarded, recorded in the run record. A failed
 * post keeps the label: the reference's safeguards never remove it against a comment that is not on the issue.
 */
function* answerHandshake(ctx: QuestionCtx, answer: string): Generator<Op, void, unknown> {
  const { deps, facts, runId } = ctx;
  const target: QuestionTarget = { repo: facts.repo, issue: facts.issue };
  const n = ctx.ask;
  const posted = yield* step<boolean>(`answer-${n}-comment`, () => postAnswer(deps, target, facts, answer));
  yield* step(`answer-${n}-label`, async (io) => {
    const ledger = (await readLedger(io.store, runId)) ?? emptyLedger();
    const decided = posted
      ? await decideAnswerLabel(deps, target, facts, ledger)
      : { decision: 'kept' as const, reason: 'the answer comment was not posted' };
    await patchRecord(io.store, runId, { labelDecision: decided.decision });
    return decided;
  });
}

/**
 * The six steps of "Owner question on the issue", then the answer's handshake and the label's release. A refused ownership
 * write still sends the notice and asks; when its label could not be released afterwards, the run ends stopped rather than
 * give the answer turn a label its ledger does not own.
 */
function* routeQuestion(ctx: QuestionCtx, q: QuestionResult): Generator<Op, AskAnswer | null, unknown> {
  const handshake = yield* questionHandshake(ctx, q);
  const a = yield* ask({
    name: `ask-${ctx.ask}`,
    title: `Question from ${ctx.facts.launchKey}`,
    choices: [{ value: 'answer', requireReason: true }, 'take over'],
    data: { question: clip(q.text), parked: q.parked === undefined ? null : clip(q.parked) },
  });
  if (a === null) return null;
  if (a.choice === 'answer') yield* answerHandshake(ctx, a.reason ?? '');
  const released = yield* step<boolean>(
    `question-${ctx.ask}-release`,
    async (io) => (await patchQuestion(io.store, ctx.runId, { label: 'released' })) !== null,
  );
  // A label this run may still own in its ledger is stale from here on, and the answer turn's guard must not exempt it.
  const stale = handshake.label === 'own' || handshake.lost !== null;
  if (stale && !released) {
    yield* stopRun(ctx.runId, LOST_RELEASE, 'guard');
    return null;
  }
  return a;
}

/**
 * `guard-question-<q>`: a foreign `blocked` holds the run on `<run id>/hold` until the label is gone, like every guard.
 * The question's number is in the guard's and the wait's names, so a later question never replays an earlier one's pass.
 */
function* questionGuard(
  s: RunState,
  phase: Phase,
  q: QuestionResult,
  n: number,
): Generator<Op, Exclude<TurnGuardOutcome, { kind: 'hold' }>, unknown> {
  const spec: TurnSpec = {
    brief: 'answer',
    phase,
    question: clip(q.text),
    answer: '',
    answeredBy: '',
    takeover: false,
  };
  for (let g = 1; ; g++) {
    const name = g === 1 ? `guard-question-${n}` : `guard-question-${n}-${g}`;
    const done = [...s.done];
    const outcome = yield* step(name, async (io) =>
      turnGuard(s.deps, s.facts!, done, briefBase(s), spec, { ledger: await readLedger(io.store, s.runId) }),
    );
    if (outcome.kind !== 'hold') return outcome;
    yield* wait({
      name: `hold-question-${n}-${g}`,
      channel: holdChannel(s.runId),
      timeout: HOLD_TIMEOUT,
      waiting: { kind: 'hold' },
    });
  }
}

/** The guard, the six steps of the question, then the answer turn; a takeover gives one record-only turn, then the stop. */
function* questionRoute(s: RunState, phase: Phase, q: QuestionResult): Generator<Op, Routed, unknown> {
  const n = ++s.ask;
  const g = yield* questionGuard(s, phase, q, n);
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const ctx: QuestionCtx = { deps: s.deps, runId: s.runId, board: s.input.board, facts: s.facts!, phase, ask: n };
  const a = yield* routeQuestion(ctx, q);
  if (a === null || (a.choice !== 'answer' && a.choice !== 'take over'))
    return yield* stopRun(s.runId, 'question not answered', 'question-withdrawn');
  const takeover = a.choice === 'take over';
  // The engine's label is kept, never checked: any answer resumes a parked question (design D10). `answeredBy` and
  // `answeredBySession` stay in the `ask` step's journal, which is the engine's answer as it delivered it.
  const answer = { question: q.text, answer: a.reason ?? '', answeredBy: a.answeredBy ?? '', takeover };
  const spec: TurnSpec = { brief: 'answer', phase, ...answer };
  if (!takeover) return yield* nextTurn(s, phase, spec);
  yield* acceptedTakeover(s);
  const out = yield* guardedTurn(s, spec, 'takeover');
  return turnEnded(out) ? out : yield* stopRun(s.runId, 'taken over by the owner', 'takeover');
}

/**
 * The owner's "take over": recorded in the run record before the issue's comment, so a failed post still protects.
 * The record write is required: a refused or unreadable record fails the step before any comment is posted.
 */
function* acceptedTakeover(s: RunState): Generator<Op, void, unknown> {
  yield* step('takeover-record', async (io) => patchRecordRequired(io.store, s.runId, { takeover: true }));
  const { deps } = s;
  const { repo, issue, agent, attempt } = s.facts!;
  const target = { board: s.input.board, repo, issue };
  yield* step('takeover-comment', () => postTakeover(deps, target, agent, attempt, s.runId));
}

/** The owner's answer to a pause: going on, the stop choice, or none at all. */
type PauseAnswer = 'go-on' | 'stop' | 'withdrawn';

const answerOf = (a: AskAnswer | null): PauseAnswer =>
  a === null ? 'withdrawn' : a.choice === GO_ON ? 'go-on' : 'stop';

/** The code of a pause that ends the run: the owner's stop choice, or a question left unanswered. */
const pauseCode = (answer: PauseAnswer): StopCode => (answer === 'stop' ? 'owner-stop' : 'question-withdrawn');

const notRenewed = (w: WaitingResult): string => `the wait for ${clip(w.for)} timed out and was not renewed`;

/** `notice-<reason>`: the board thread learns why the run waits for the owner; a failed send is not the run's failure. */
function* pauseNotice(s: RunState, reason: string, need: string, text: string): Generator<Op, void, unknown> {
  const { deps, runId, input } = s;
  const facts = s.facts!;
  yield* step(`notice-${reason}`, async (io) => {
    if (!(await boardOurs(deps, facts))) return { sent: 'not ours' };
    const values = {
      repo: facts.repo,
      issue: String(facts.issue),
      attempt: String(facts.attempt),
      need,
      textQuoted: text,
    };
    try {
      return { sent: await notify(deps, io.store, input.board, runId, reason, values) };
    } catch {
      return { sent: 'failed' };
    }
  });
}

/** `ask-<q>` after a wait timed out: the notice, then the owner's choice to go on waiting. */
function* goOnWaiting(s: RunState, w: WaitingResult): Generator<Op, PauseAnswer, unknown> {
  const n = ++s.ask;
  yield* pauseNotice(s, `wait-timeout-${n}`, 'an answer whether to go on waiting', clip(w.for));
  const a = yield* ask({
    name: `ask-${n}`,
    title: `The wait of ${s.facts!.launchKey} timed out`,
    choices: [GO_ON, 'stop'],
    data: { waitingFor: clip(w.for), turn: s.turn },
  });
  return answerOf(a);
}

/** `wait-<t>-<r>` on the turn's channel, renewed only by the owner; a signal gives a continue turn. */
function* waitRoute(s: RunState, phase: Phase, w: WaitingResult): Generator<Op, Routed, unknown> {
  const t = s.turn;
  for (let r = 1; ; r++) {
    const signal = yield* wait({ name: `wait-${t}-${r}`, channel: `${s.runId}/turn-${t}`, timeout: CHANNEL_TIMEOUT });
    if (signal !== null) return yield* nextTurn(s, phase, { brief: 'continue', phase, waitedFor: w.for });
    const answer = yield* goOnWaiting(s, w);
    if (answer !== 'go-on') return yield* stopRun(s.runId, notRenewed(w), pauseCode(answer));
  }
}

/** `pr-find-<t>-<r>`: the one open pull request of the task, or the end of the run. */
function* findOpenPr(s: RunState, r: number): Generator<Op, PrRef | RunEnd, unknown> {
  const facts = s.facts!;
  const gh = s.deps.gh;
  const found = yield* step(`pr-find-${s.turn}-${r}`, () => findPullRequest(gh, facts));
  if (found.kind === 'none')
    return yield* stopRun(s.runId, `no pull request of ${facts.branch} closes issue ${facts.issue}`, 'check-failed');
  if (found.kind === 'many') {
    return yield* stopRun(
      s.runId,
      `${found.count} pull requests of ${facts.branch} close issue ${facts.issue}`,
      'check-failed',
    );
  }
  if (found.pr.state === 'MERGED') return yield* settle(s, found.pr.url, found.pr.number, null);
  if (found.pr.state === 'CLOSED') return yield* stopRun(s.runId, CLOSED_UNMERGED, 'pr-closed');
  return found.pr;
}

/** The lookup and `turn-checks-<t>-<r>`, renewed only by the owner; settled checks give a continue turn. */
function* checksRoute(s: RunState, phase: Phase, w: WaitingResult): Generator<Op, Routed, unknown> {
  for (let r = 1; ; r++) {
    const pr = yield* findOpenPr(s, r);
    if ('outcome' in pr) return pr;
    const standing = yield* prWait({
      name: `turn-checks-${s.turn}-${r}`,
      project: s.facts!.project,
      url: pr.url,
      until: 'checks',
      timeout: CHECKS_TIMEOUT,
      waiting: { kind: 'checks', pr: pullNumber(pr.url) },
    });
    if (standing?.state === 'merged') return yield* settle(s, pr.url, pr.number, null);
    if (standing?.state === 'closed') return yield* stopRun(s.runId, CLOSED_UNMERGED, 'pr-closed');
    if (standing !== null) return yield* nextTurn(s, phase, { brief: 'continue', phase, waitedFor: w.for });
    const answer = yield* goOnWaiting(s, w);
    if (answer !== 'go-on') return yield* stopRun(s.runId, notRenewed(w), pauseCode(answer));
  }
}

/** Routes results until a `done` comes back or the run ends. */
function* routeResult(s: RunState, phase: Phase, result: StepResult): Generator<Op, DoneResult | RunEnd, unknown> {
  let current: StepResult = result;
  for (;;) {
    if (current.kind === 'done') return current;
    if (current.kind === 'stopped')
      return yield* stopRun(s.runId, `${current.reason} (thread ${s.threadId})`, 'thread-stopped');
    let next: Routed;
    if (current.kind === 'question') next = yield* questionRoute(s, phase, current);
    else if (current.for === 'checks') next = yield* checksRoute(s, phase, current);
    else next = yield* waitRoute(s, phase, current);
    if (isEnd(next)) return next;
    current = next;
  }
}

/** `idle-<k>-<i>` up to 30 looks, a minute apart: true once the thread is idle. */
function* idleWait(s: RunState, k: number): Generator<Op, boolean, unknown> {
  const { t3 } = s.deps;
  const threadId = s.threadId!;
  for (let i = 1; i <= IDLE_LOOKS; i++) {
    if (yield* step(`idle-${k}-${i}`, async () => isIdle(await threadShow(t3, threadId)))) return true;
    yield* sleep({ name: `idle-sleep-${k}-${i}`, duration: '1 minute' });
  }
  return false;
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
      switchGuard(deps, facts, done, k, threadId, runId, { ledger: await readLedger(io.store, runId) }),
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

/** `settled`: the issue's state; the run ends completed with the pull request. */
function* settled(s: RunState, url: string): Generator<Op, RunEnd, unknown> {
  const { deps } = s;
  const facts = s.facts!;
  const state = yield* step('settled', () => issueState(deps.gh, facts));
  return { outcome: 'completed', issueState: state, pullRequest: url };
}

/** `phase-care`: written or skipped gives true; a guard that finds `pr` merged settles; anything else stops. */
function* phaseCare(s: RunState, pr: PrRef): Generator<Op, true | RunEnd, unknown> {
  const r = yield* owned(ownedOp('phase-care', 'phase-care', s.facts!, [...s.done], s.deps));
  if (isDone(r)) {
    s.done.push({ t: 'phase-care' });
    return true;
  }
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
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterPlanTurn(s, out);
}

/** Why a restart in implement or care ends when its model moved: it has no plan turn to switch, so it never switches. */
const MODEL_CHANGED = 'the implement model changed since the restart launched its thread';

/** A restart in implement or care never switches: a model changed since the launch ends the run instead. */
function* restartModelHeld(s: RunState, g: TurnGuardOutcome): Generator<Op, RunEnd | null, unknown> {
  if (g.kind !== 'turn' || !launchModelChanged(s.launchModel, g.model)) return null;
  return yield* stopRun(s.runId, MODEL_CHANGED, 'switch-failed');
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
