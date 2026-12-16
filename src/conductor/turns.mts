import { issueState, mergedIdentity, VIEW_FIELDS, viewPullRequest } from './lib/advance.mts';
import { assignOp, holdChannel, NO_SLOT, ownedOp, TAKEN_OVER, turnGuard } from './lib/claim.mts';
import { emptyLedger, patchQuestion, readLedger, readQuestion, recordQuestion } from './lib/ledger.mts';
import { agent, ask, owned, prWait, skip, sleep, step, stopRun, wait } from './lib/ops.mts';
import {
  addBlockedLabel,
  boardOurs,
  claimHolds,
  CLOSE_TITLE,
  decideAnswerLabel,
  LABEL_NOTE,
  LOST_OWNERSHIP,
  LOST_RELEASE,
  notify,
  parkedText,
  postAnswer,
  postQuestion,
  postTakeover,
  isCloseQuestion,
  questionNeed,
  readBlocked,
  replayBlocked,
  type QuestionLabelWrite,
  type QuestionPost,
  type QuestionTarget,
} from './lib/owner.mts';
import { findPullRequest } from './lib/pr.mts';
import { clip, isRestart, validateResult } from './lib/result.mts';
import {
  patchRecord,
  patchRecordRequired,
  readRecordRequired,
  unmarkWaitRequired,
  updateRecordRequired,
} from './lib/run-record.mts';
import { guardLedger } from './lib/restart-run.mts';
import { threadShow } from './lib/server.mts';
import { isIdle, launchModelChanged } from './lib/switch.mts';
import type {
  AgentOutcome,
  AskAnswer,
  AskChoice,
  BriefBase,
  Current,
  Deps,
  DoneResult,
  HandshakeResult,
  Io,
  Ledger,
  Op,
  OrdinaryInput,
  OwnedResult,
  PauseAnswer,
  Phase,
  PrRef,
  QuestionCtx,
  QuestionRecord,
  QuestionResult,
  Resolved,
  Routed,
  RunEnd,
  RunInput,
  RunState,
  Settled,
  StepResult,
  StopCode,
  TakeoverRule,
  Transition,
  TurnGuardOutcome,
  TurnGuardValue,
  TurnSpec,
  Waiting,
  WaitingResult,
  Workspace,
} from './lib/conductor.types.mts';

export const TURN_TIMEOUT = '12 hours';
export const CHECKS_TIMEOUT = '2 hours';
export const HOLD_TIMEOUT = '24 hours';
export const GO_ON = 'go on waiting';
export const CLOSED_UNMERGED = 'the pull request was closed without merging';
const CHANNEL_TIMEOUT = '24 hours';
const NO_REASON = 'no reason given';
const IDLE_LOOKS = 30;
const PAGE_NEED = 'an answer on the Workflows page';

export const isEnd = (r: Routed): r is RunEnd => 'outcome' in r;

/** Sets the wait marker in the run record directly; the caller's step is recorded, so a replay writes nothing. */
export async function setWaitMark(io: Io, runId: string, wait: string, waiting: Waiting): Promise<void> {
  await updateRecordRequired(io.store, runId, (prev) => ({ ...prev, waiting: { ...waiting, wait } }));
}

/** Removes the marker `wait` wrote when it is still the current one, putting its `before` back or leaving none. */
export async function unmarkWaitMark(io: Io, runId: string, wait: string): Promise<void> {
  await unmarkWaitRequired(io.store, runId, (name) => name === wait);
}

/** Whether a stored hold wait is one a restart's first guard replay no longer reaches the unmark step of. */
function ownHoldWait(wait: string, turn: number): boolean {
  if (wait.startsWith('hold-restart-')) return true;
  const m = /^hold-(\d+)-(\d+)$/.exec(wait);
  return m !== null && Number(m[1]) === turn;
}

/** Puts back the `before` of a stored hold wait whose unmark step the replay never reaches. */
async function restoreHoldMark(io: Io, runId: string, turn: number): Promise<void> {
  await unmarkWaitRequired(io.store, runId, (wait, mark) => mark.kind === 'hold' && ownHoldWait(wait, turn));
}

/** The ordinary payload a claim write needs; a restart makes none, and a call that asks for one is a mistake. */
function ordinaryOf(input: RunInput): OrdinaryInput {
  if (!isRestart(input)) return input;
  throw new Error('a restart makes no claim write');
}
export const turnEnded = (o: AgentOutcome<unknown> | RunEnd): o is RunEnd =>
  o.outcome === 'completed' || o.outcome === 'stopped';

export function newState(input: RunInput, runId: string, deps: Deps): RunState {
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
    refreshing: null,
    acked: [],
  };
}

export const isDone = (r: OwnedResult): boolean => r.action === 'write' || r.action === 'skip';

/** The takeover comment ids a run matches: null for an ordinary run, the restart payload's list for a restart. */
export function seenOf(s: RunState): readonly number[] | null {
  return s.restart === null ? null : (s.restart.takeoversSeen ?? []);
}

/** The owned writes after the claim that a taken-over attempt refuses before writing. */
function takeoverRuleOf(s: RunState, t: Transition): TakeoverRule | undefined {
  return t === 'phase-implement' || t === 'phase-care' || t === 'run-thread'
    ? { runId: s.runId, seen: seenOf(s) }
    : undefined;
}

/** One owned transition: a write or a skip makes it done; anything else stops the run. */
export function* transition(
  s: RunState,
  name: string,
  t: Transition,
  value?: string,
): Generator<Op, RunEnd | null, unknown> {
  const done = [...s.done];
  const op =
    t === 'assign'
      ? assignOp(name, s.facts!, done, s.deps, ordinaryOf(s.input))
      : ownedOp(name, t, s.facts!, done, s.deps, value, takeoverRuleOf(s, t));
  if (t === 'run-thread' && value !== undefined) op.runRecord = { threadId: value };
  const r = yield* owned(op);
  if (!isDone(r)) {
    if (r.action === 'taken-over') return yield* stopRun(s.runId, r.detail, 'takeover');
    return r.detail === NO_SLOT ? yield* skip(r.detail) : yield* stopRun(s.runId, r.detail, 'guard');
  }
  s.done.push(value === undefined ? { t } : { t, value });
  return null;
}

export function briefBase(s: RunState): BriefBase {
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

/** The worktree a launch asks for: the one a restart's proof found, or a claim's own worktree on the branch. */
export function launchWorkspace(s: RunState): Workspace {
  const { branch } = s.facts!;
  return s.restartWorktree === null
    ? { type: 'worktree', baseRef: `origin/${branch}`, startFromOrigin: true, branch }
    : { type: 'existing_worktree', worktreePath: s.restartWorktree };
}

/** The first turn of a plan or item run: a worktree on the branch, on the plan model, with the guard's brief. */
export function planTurnOp(s: RunState, g: TurnGuardValue): Parameters<typeof agent>[0] {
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

/**
 * A first turn of a plan or item run: `guard-1-1`, `turn-1`, then the shared stop, missing-thread, Run thread,
 * failure and validation sequence. Run thread is written before a failure or a valid result is routed.
 */
export function* firstTurn(
  s: RunState,
  phase: 'plan' | 'item',
  spec: TurnSpec,
): Generator<Op, { ended: RunEnd } | { result: StepResult }, unknown> {
  s.turn = 1;
  const g = yield* guardTurn(s, spec);
  if (g.kind === 'taken-over') return { ended: yield* stopRun(s.runId, TAKEN_OVER, 'takeover') };
  if (g.kind !== 'turn') return { ended: yield* stopRun(s.runId, guardStop(g), 'guard') };
  const out = yield* agent(planTurnOp(s, g));
  const id = out.threadId;
  const failure = `the ${phase} turn failed: ${failReason(out)}`;
  const stopped = stoppedReason(out);
  if (stopped !== null) {
    return { ended: yield* stopRun(s.runId, `${stopped} (thread ${id ?? 'unknown'})`, 'thread-stopped') };
  }
  if (id === undefined) {
    return {
      ended: yield* stopRun(
        s.runId,
        out.outcome === 'failed' ? failure : `the ${phase} turn returned no thread`,
        'turn-failed',
      ),
    };
  }
  s.thread = out.thread;
  s.threadId = id;
  const ended = yield* transition(s, 'run-thread', 'run-thread', id);
  if (ended !== null) return { ended };
  if (out.outcome === 'failed') return { ended: yield* stopRun(s.runId, `${failure} (thread ${id})`, 'turn-failed') };
  const result = validateResult(out.value, phase);
  if (!result.ok) return { ended: yield* stopRun(s.runId, `${result.reason} (thread ${id})`, 'turn-failed') };
  return { result: result.value };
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
interface GuardStep {
  s: RunState;
  spec: TurnSpec;
  token?: string;
  current: Current | null;
  opts: { clearWait?: string; fixedModel?: Resolved };
  io: Io;
  base: BriefBase;
  facts: RunState['facts'];
  done: RunState['done'];
}

/** The first plan or item brief records the cell it sent, while its thread is not launched yet. */
async function recordTold(
  s: RunState,
  io: Io,
  spec: TurnSpec,
  current: Current | null,
  outcome: TurnGuardOutcome,
): Promise<void> {
  if (current !== null || outcome.kind !== 'turn') return;
  if (spec.brief !== 'start' && spec.brief !== 'item') return;
  await patchRecordRequired(io.store, s.runId, { told: outcome.reviewCell });
}

/** The guard's one step: the guard, the launch record it keeps and the marks it clears or restores. */
async function guardStep(v: GuardStep): Promise<TurnGuardOutcome> {
  const { s, spec, token, current, io } = v;
  const launched = token !== undefined && current !== null;
  const takeover = {
    io,
    runId: s.runId,
    seen: seenOf(s),
    ...(launched ? { own: true } : {}),
  };
  const record = launched ? await readRecordRequired(io.store, s.runId) : null;
  const fixed =
    v.opts.fixedModel ?? (record?.modelSettled === true && s.launchModel !== null ? s.launchModel : undefined);
  const opts = launched && v.facts?.item !== undefined ? { closedOk: true } : {};
  const outcome = await turnGuard(
    s.deps,
    v.facts!,
    v.done,
    v.base,
    spec,
    { ledger: await guardLedgerOf(s, io) },
    current,
    takeover,
    fixed,
    opts,
  );
  await recordTold(s, io, spec, current, outcome);
  // The fresh first guard has the exact model and cutoff of the pending launch. Persist them before yielding the
  // agent op; a replay with no launch can prove again, but a replay with a thread must not replace either value.
  if (token !== undefined && current === null && outcome.kind === 'turn' && outcome.cutoff !== null) {
    await patchRecordRequired(io.store, s.runId, { restartModel: outcome.model, restartCutoff: outcome.cutoff });
  }
  if (launched && outcome.kind === 'turn') await restoreHoldMark(io, s.runId, s.turn);
  if (v.opts.clearWait !== undefined && outcome.kind === 'turn') {
    await unmarkWaitMark(io, s.runId, v.opts.clearWait);
  }
  return outcome;
}

export function* guardOnce(
  s: RunState,
  spec: TurnSpec,
  token?: string,
  current: Current | null = null,
  opts: { clearWait?: string; fixedModel?: Resolved } = {},
): Generator<Op, TurnGuardOutcome, unknown> {
  const t = s.turn;
  const g = (s.guards[t] ?? 0) + 1;
  s.guards[t] = g;
  const base = briefBase(s);
  const facts = s.facts;
  const done = [...s.done];
  const name = token === undefined ? `guard-${t}-${g}` : `guard-${t}-${g}-${token}`;
  return yield* step(name, (io) => guardStep({ s, spec, token, current, opts, io, base, facts, done }));
}

/** The number of a pull request URL, as a wait's marker records it; undefined for a URL that names none. */
export function pullNumber(url: string): number | undefined {
  const m = /\/pull\/(\d+)/.exec(url);
  return m === null ? undefined : Number(m[1]);
}

/** `guard-<t>-<g>`: the turn's guard, model and brief from one read; a `blocked` label holds it on `<run id>/hold`. */
export function* guardTurn(
  s: RunState,
  spec: TurnSpec,
  opts: { clearWait?: string; fixedModel?: Resolved } = {},
): Generator<Op, TurnGuardOutcome, unknown> {
  for (;;) {
    const outcome = yield* guardOnce(s, spec, undefined, null, opts);
    if (outcome.kind !== 'hold') return outcome;
    yield* wait({
      name: `hold-${s.turn}-${s.guards[s.turn]}`,
      channel: holdChannel(s.runId),
      timeout: HOLD_TIMEOUT,
      waiting: { kind: 'hold' },
    });
  }
}

export function guardStop(g: Exclude<TurnGuardOutcome, TurnGuardValue>): string {
  if (g.kind === 'fail') return g.reason;
  if (g.kind === 'taken-over') return TAKEN_OVER;
  return `the turn guard answered ${g.kind}`;
}

/** The engine's failure reason, cut to 500 characters. */
export function failReason(out: AgentOutcome<unknown>): string {
  return out.reason === undefined ? NO_REASON : clip(out.reason);
}

/** The reason of a `stopped` result, decided before validation, so an empty reason still stops. */
export function stoppedReason(out: AgentOutcome<unknown>): string | null {
  const v = out.value as { kind?: unknown; reason?: unknown } | null | undefined;
  if (out.outcome !== 'done' || typeof v !== 'object' || v === null || v.kind !== 'stopped') return null;
  return typeof v.reason === 'string' && v.reason !== '' ? clip(v.reason) : NO_REASON;
}

/** `settled-<t>`: the merged pull request's identity, then the issue's state; the run ends. */
export function* settle(s: RunState, url: string, number: number, head: string | null): Generator<Op, RunEnd, unknown> {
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
export function* turnResult(s: RunState, phase: Phase, out: AgentOutcome<unknown>): Generator<Op, Routed, unknown> {
  const stopped = stoppedReason(out);
  if (stopped !== null) return { kind: 'stopped', reason: stopped };
  const at = ` (thread ${s.threadId})`;
  if (out.outcome === 'failed')
    return yield* stopRun(s.runId, `the ${phase} turn failed: ${failReason(out)}${at}`, 'turn-failed');
  const result = validateResult(out.value, phase);
  return result.ok ? result.value : yield* stopRun(s.runId, `${result.reason}${at}`, 'turn-failed');
}

/** The thread's confirmed or launch model for a care guard; other phases resolve their model as before. */
const fixedForCare = (s: RunState, phase: Phase): Resolved | undefined =>
  phase === 'care' ? (s.confirmed ?? s.launchModel ?? undefined) : undefined;

/** `guard-<t>-<g>`, then turn `t` in the run's thread: its raw outcome, or the guard's end (merged settles). */
export function* guardedTurn(
  s: RunState,
  spec: TurnSpec,
  guardCode: StopCode = 'guard',
  holdModel = true,
  fixedModel?: Resolved,
): Generator<Op, AgentOutcome<unknown> | RunEnd, unknown> {
  s.turn += 1;
  const g = yield* guardTurn(s, spec, fixedModel === undefined ? {} : { fixedModel });
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), guardCode);
  if (holdModel) {
    const ended = yield* restartModelHeld(s, g);
    if (ended !== null) return ended;
  }
  return yield* agent({
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    thread: s.thread,
    timeout: TURN_TIMEOUT,
  });
}

/** The next turn and its validated result, or the end of the run. */
export function* nextTurn(s: RunState, phase: Phase, spec: TurnSpec): Generator<Op, Routed, unknown> {
  const out = yield* guardedTurn(s, spec, 'guard', phase !== 'care', fixedForCare(s, phase));
  return turnEnded(out) ? out : yield* turnResult(s, phase, out);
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

/** Question text in a task's record and ask is cut to 500 characters; an item run's is kept uncut. */
function questionClip(phase: Phase, text: string): string {
  return phase === 'item' ? text : clip(text);
}

/** The notice's own guarded step: the board must still name this server; a failed send is not the run's failure. */
function* questionNoticeStep(
  ctx: QuestionCtx,
  name: string,
  reason: string,
  need: string,
  text: string,
): Generator<Op, void, unknown> {
  const { deps, facts, runId, board } = ctx;
  yield* step(name, async (io) => {
    if (!(await boardOurs(deps, facts))) return { sent: 'not ours' };
    const values = {
      repo: facts.repo,
      issue: String(facts.issue),
      attempt: String(facts.attempt),
      need,
      textQuoted: text,
    };
    try {
      return { sent: await notify(deps, io.store, board, runId, reason, values) };
    } catch {
      return { sent: 'failed' };
    }
  });
}

/** Steps 1 to 5: record the question, read the labels, post the comment, write `blocked`, then the notice. */
function* questionHandshake(ctx: QuestionCtx, q: QuestionResult): Generator<Op, HandshakeResult, unknown> {
  const { deps, runId } = ctx;
  const target: QuestionTarget = { repo: ctx.facts.repo, issue: ctx.facts.issue };
  const n = ctx.ask;
  const question: QuestionRecord = {
    text: questionClip(ctx.phase, q.text),
    label: 'none',
    ...(q.parked === undefined ? {} : { parked: questionClip(ctx.phase, q.parked) }),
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
  yield* questionNoticeStep(
    ctx,
    `question-${ctx.ask}-notice`,
    `question-${ctx.ask}`,
    questionNeed(post, label),
    parkedText(q),
  );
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

/** Whether a question is a close run's consent question: only an answer on the Workflows page counts. */
function isConsent(ctx: QuestionCtx, q: QuestionResult): boolean {
  return ctx.facts.item === 'close' && isCloseQuestion(q.text);
}

/** Whether an answer carries the non-empty Workflows-page session that only that page records. */
function hasSession(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** The ask's title: a consent question's ends with `CLOSE_TITLE`, by which the CLI refuses an answer to it. */
function askTitle(ctx: QuestionCtx, consent: boolean): string {
  const base = `Question from ${ctx.facts.launchKey}`;
  return consent ? `${base}: ${CLOSE_TITLE}` : base;
}

/** The ask's data: the question text (uncut in an item run) and its parked reason, or null. */
function askData(ctx: QuestionCtx, q: QuestionResult): { question: string; parked: string | null } {
  return {
    question: questionClip(ctx.phase, q.text),
    parked: q.parked === undefined ? null : questionClip(ctx.phase, q.parked),
  };
}

/** The board thread's notice of an answer to a close question that did not come from the Workflows page. */
function* closeAnswerNotice(ctx: QuestionCtx, answer: string, k: number): Generator<Op, void, unknown> {
  const reason = `close-answer-${ctx.ask}-${k}`;
  yield* questionNoticeStep(ctx, `${reason}-notice`, reason, PAGE_NEED, clip(answer));
}

/**
 * The six steps of "Owner question on the issue", then the answer's handshake. The label is released by
 * `releaseQuestion`, after a take-over is recorded so an interruption never leaves the label released without its record.
 * A close run's consent question asks again as `ask-<n>-<k>` after an answer without a session, with one notice each.
 */
function* routeQuestion(
  ctx: QuestionCtx,
  q: QuestionResult,
): Generator<Op, readonly [AskAnswer, HandshakeResult] | null, unknown> {
  const handshake = yield* questionHandshake(ctx, q);
  const consent = isConsent(ctx, q);
  const title = askTitle(ctx, consent);
  const data = askData(ctx, q);
  const choices: AskChoice[] = [{ value: 'answer', requireReason: true }, 'take over'];
  for (let k = 1; ; k++) {
    const name = k === 1 ? `ask-${ctx.ask}` : `ask-${ctx.ask}-${k}`;
    const a = yield* ask({ name, title, choices, data });
    if (a === null) return null;
    if (a.choice !== 'answer') return [a, handshake];
    if (consent && !hasSession(a.answeredBySession)) {
      yield* closeAnswerNotice(ctx, a.reason ?? '', k);
      continue;
    }
    yield* answerHandshake(ctx, a.reason ?? '');
    return [a, handshake];
  }
}

/** The label's release step: a refused ownership write stops the run before the answer turn. */
function* releaseQuestion(ctx: QuestionCtx, handshake: HandshakeResult): Generator<Op, boolean, unknown> {
  const released = yield* step<boolean>(
    `question-${ctx.ask}-release`,
    async (io) => (await patchQuestion(io.store, ctx.runId, { label: 'released' })) !== null,
  );
  // A label this run may still own in its ledger is stale from here on, and the answer turn's guard must not exempt it.
  const stale = handshake.label === 'own' || handshake.lost !== null;
  if (stale && !released) {
    yield* stopRun(ctx.runId, LOST_RELEASE, 'guard');
    return false;
  }
  return true;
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
    question: questionClip(phase, q.text),
    answer: '',
    answeredBy: '',
    takeover: false,
    page: false,
  };
  for (let g = 1; ; g++) {
    const name = g === 1 ? `guard-question-${n}` : `guard-question-${n}-${g}`;
    const done = [...s.done];
    const outcome = yield* step(name, async (io) =>
      turnGuard(
        s.deps,
        s.facts!,
        done,
        briefBase(s),
        spec,
        { ledger: await readLedger(io.store, s.runId) },
        null,
        { io, runId: s.runId, seen: seenOf(s) },
        fixedForCare(s, phase),
      ),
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
export function* questionRoute(s: RunState, phase: Phase, q: QuestionResult): Generator<Op, Routed, unknown> {
  const n = ++s.ask;
  const g = yield* questionGuard(s, phase, q, n);
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const ctx: QuestionCtx = { deps: s.deps, runId: s.runId, board: s.input.board, facts: s.facts!, phase, ask: n };
  const asked = yield* routeQuestion(ctx, q);
  if (asked === null) return yield* stopRun(s.runId, 'question not answered', 'question-withdrawn');
  const [a, handshake] = asked;
  const takeover = a.choice === 'take over';
  if (takeover) yield* acceptedTakeover(s);
  if (!(yield* releaseQuestion(ctx, handshake))) return { outcome: 'stopped', reason: LOST_RELEASE };
  if (a.choice !== 'answer' && !takeover) return yield* stopRun(s.runId, 'question not answered', 'question-withdrawn');
  // The engine's label is kept, never checked: any answer resumes an ordinary parked question (design D10).
  // `answeredBy` stays in the `ask` step's journal, never checked; `answeredBySession` sets the answer's page line
  // and lets a close question's answer count.
  const answer = {
    question: q.text,
    answer: a.reason ?? '',
    answeredBy: a.answeredBy ?? '',
    takeover,
    page: hasSession(a.answeredBySession),
  };
  const spec: TurnSpec = { brief: 'answer', phase, ...answer };
  if (!takeover) return yield* nextTurn(s, phase, spec);
  const out = yield* guardedTurn(s, spec, 'takeover', phase !== 'care', fixedForCare(s, phase));
  return turnEnded(out) ? out : yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
}

/**
 * The owner's "take over": recorded in the run record before the issue's comment, so a failed post still protects.
 * The record write is required: a refused or unreadable record fails the step before any comment is posted.
 */
export function* acceptedTakeover(s: RunState): Generator<Op, void, unknown> {
  yield* step('takeover-record', async (io) => patchRecordRequired(io.store, s.runId, { takeover: true }));
  const { deps } = s;
  const { repo, issue, agent, attempt } = s.facts!;
  const target = { board: s.input.board, repo, issue };
  yield* step('takeover-comment', () => postTakeover(deps, target, agent, attempt, s.runId));
}

export const answerOf = (a: AskAnswer | null): PauseAnswer =>
  a === null ? 'withdrawn' : a.choice === GO_ON ? 'go-on' : 'stop';

/** The code of a pause that ends the run: the owner's stop choice, or a question left unanswered. */
export const pauseCode = (answer: PauseAnswer): StopCode => (answer === 'stop' ? 'owner-stop' : 'question-withdrawn');

const notRenewed = (w: WaitingResult): string => `the wait for ${clip(w.for)} timed out and was not renewed`;

/** `notice-<reason>`: the board thread learns why the run waits for the owner; a failed send is not the run's failure. */
export function* pauseNotice(s: RunState, reason: string, need: string, text: string): Generator<Op, void, unknown> {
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
export function* goOnWaiting(s: RunState, w: WaitingResult): Generator<Op, PauseAnswer, unknown> {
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
export function* routeResult(
  s: RunState,
  phase: Phase,
  result: StepResult,
): Generator<Op, DoneResult | RunEnd, unknown> {
  let current: StepResult = result;
  for (;;) {
    if (current.kind === 'done') return current;
    if (current.kind === 'stopped')
      return yield* stopRun(s.runId, `${current.reason} (thread ${s.threadId})`, 'thread-stopped');
    let next: Routed;
    if (current.kind === 'question') next = yield* questionRoute(s, phase, current);
    else if (current.for === 'checks' && phase !== 'item') next = yield* checksRoute(s, phase, current);
    else next = yield* waitRoute(s, phase, current);
    if (isEnd(next)) return next;
    current = next;
  }
}

/** `idle-<k>-<i>` up to 30 looks, a minute apart: true once the thread is idle. */
export function* idleWait(s: RunState, k: number): Generator<Op, boolean, unknown> {
  const { t3 } = s.deps;
  const threadId = s.threadId!;
  for (let i = 1; i <= IDLE_LOOKS; i++) {
    if (yield* step(`idle-${k}-${i}`, async () => isIdle(await threadShow(t3, threadId)))) return true;
    yield* sleep({ name: `idle-sleep-${k}-${i}`, duration: '1 minute' });
  }
  return false;
}

/** `settled`: the issue's state; the run ends completed with the pull request. */
export function* settled(s: RunState, url: string): Generator<Op, RunEnd, unknown> {
  const { deps } = s;
  const facts = s.facts!;
  const state = yield* step('settled', () => issueState(deps.gh, facts));
  return { outcome: 'completed', issueState: state, pullRequest: url };
}

/** Why a restart in implement or care ends when its model moved: it has no plan turn to switch, so it never switches. */
export const MODEL_CHANGED = 'the implement model changed since the restart launched its thread';

/** A restart in implement or care never switches: a model changed since the launch ends the run instead. */
export function* restartModelHeld(s: RunState, g: TurnGuardOutcome): Generator<Op, RunEnd | null, unknown> {
  if (g.kind !== 'turn' || !launchModelChanged(s.launchModel, g.model)) return null;
  return yield* stopRun(s.runId, MODEL_CHANGED, 'switch-failed');
}
