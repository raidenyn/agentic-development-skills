import { cancelWith } from './cancel.mts';
import { classify, currentClaim, openRun } from './classify.mts';
import { leftoverRelease } from './leftover.mts';
import { notify } from './owner.mts';
import { attempt, awaitEnd, isFailure } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { STOP_CODES } from './run-record.mts';
import { boardKey, canonicalBoard } from './run-key.mts';
import { pauseOf, TASK_WORKFLOW } from './server.mts';
import type { EndedVerdict, ItemRead, Op, PauseInfo, RunInfo, RunRecord, TickCtx } from './conductor.types.mts';

/** The pause limit: 60 minutes after the run's last failed attempt, once the engine's retries are used up. */
const PAUSE_LIMIT_MS = 60 * 60 * 1000;
/** The engine's retry count: `pauses` reaches it after the retries at 5, 20 and 80 minutes. */
const RETRIES = 3;
/** A paused run's detail names the failed step, as `<step>: <error>`; anything else is not a failed step's pause. */
const STEP_DETAIL = /^[^\s:]+: \S/;
/** The label an item holds while it waits for the owner. */
const BLOCKED = 'blocked';
/** The statuses of a run that has ended; any other run is still open and left to the owner table. */
const ENDED_STATUSES = ['completed', 'stopped', 'skipped', 'cancelled'];
/** The run phases Stuck judges: a plan or implement item may be restarted, a care item may not. */
const STUCK_PHASES = ['plan', 'implement'];
/** The reasons the tick's notices carry; one notice per reason and run. */
const NOTICES = {
  paused: 'paused',
  stopped: 'stopped',
  attempts: 'attempts-used-up',
} as const;

/** A run of the item's current claim that no longer runs: an ended one, or one the engine paused. */
export function judgedRun(read: ItemRead): { run: RunInfo; record: RunRecord | null } | null {
  const current = currentClaim(read);
  if (current !== null) {
    const run = read.runs.find((candidate) => candidate.id === current.runId);
    return { run: run ?? endedRunOf(current.runId, current.record), record: current.record };
  }
  const open = openRun(read);
  if (open === null || open.status !== 'paused') return null;
  const record = read.records.find((candidate) => candidate.runId === open.id)?.record ?? null;
  return { run: open, record };
}

/** The run of a record that the run list no longer names: its status is the outcome the record wrote. */
function endedRunOf(runId: string, record: RunRecord): RunInfo {
  return {
    id: runId,
    key: record.launchKey,
    title: record.launchKey,
    status: record.outcome ?? 'unknown',
    tags: [],
    startedAt: '',
  };
}

/** Whether the run's record shows a claim it established: all five claim writes, or a restart's proof. */
function established(record: RunRecord | null): boolean {
  return record !== null && (record.claim === 'complete' || record.isRestart);
}

/** Whether the item still claims: Status "In progress" and the agent assigned. */
function claimedBy(item: ItemRead['item'], agent: string): boolean {
  const assigned = item.content.assignees.nodes.some((node) => node.login === agent);
  return item.status?.name === 'In progress' && assigned;
}

/** Whether the item carries the label `blocked`, whatever its case. */
function blocked(item: ItemRead['item']): boolean {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/** Whether Stuck may judge the item: plan or implement, with no `blocked` it may not lift. */
function restartable(read: ItemRead): boolean {
  return !blocked(read.item) && STUCK_PHASES.includes(read.item.runPhase?.name ?? '');
}

/** The pause limit's facts: the retries used up, and 60 minutes since the last failed attempt. */
function pauseOver(pause: PauseInfo, now: Date): boolean {
  const at = Date.parse(pause.failedAt);
  if (!Number.isFinite(at)) return false;
  return pause.resumesAt === null && pause.pauses >= RETRIES && now.getTime() - at >= PAUSE_LIMIT_MS;
}

/** The verdict of a paused run: nothing before the limit, the restart gate once established, else the release. */
function pausedVerdict(read: ItemRead, run: RunInfo, record: RunRecord | null, now: Date): EndedVerdict {
  if (read.pause === undefined || read.pause === null || !pauseOver(read.pause, now)) return 'nothing';
  // A pause that does not name a failed step is no failed step's pause (Workflows switched off pauses every run).
  if (run.detail === undefined || !STEP_DETAIL.test(run.detail)) return 'nothing';
  if (established(record)) return restartable(read) ? 'gate' : 'nothing';
  return 'release';
}

/** The verdict of a stopped run: its stop code, then the owner table, then Stuck's own judgement. */
function stoppedVerdict(read: ItemRead, record: RunRecord | null): EndedVerdict {
  const code = record?.stopCode;
  if (code === 'takeover' || code === 'owner-stop') return 'explained';
  if (code === 'before-claim') return 'nothing';
  // A missing record or a code this build does not know: the notice only, never a restart.
  if (code === undefined || !STOP_CODES.includes(code)) return 'notice-only';
  if (code === 'turn-failed') return restartable(read) ? 'gate' : 'nothing';
  return restartable(read) ? 'stuck' : 'nothing';
}

/** The verdict of a cancelled run: by the purpose the tick recorded, or the owner's cancel, which is explained. */
function cancelledVerdict(record: RunRecord | null): EndedVerdict {
  const purpose = record?.cancelPurpose;
  if (purpose === 'released') return 'leftover';
  if (purpose !== undefined) return 'nothing';
  return 'explained';
}

/**
 * What "Ended and paused runs" decides for one run of the item's current claim that no longer runs: rows 1 and 2 of
 * the owner table first for an established claim, then the outcome, the purpose, the stop code and the pause limit.
 */
export function judgeEnded(read: ItemRead, now: Date): EndedVerdict {
  const judged = judgedRun(read);
  if (judged === null) return 'nothing';
  const { run, record } = judged;
  if (run.status === 'paused') return pausedVerdict(read, run, record, now);
  if (!ENDED_STATUSES.includes(run.status)) return 'nothing';
  if (established(record)) {
    if (read.item.content.state !== 'OPEN') return 'settle';
    if (!claimedBy(read.item, read.agent)) return 'release';
  }
  const outcome = record?.outcome ?? 'unknown';
  if (outcome === 'completed') return 'settle';
  if (outcome === 'cancelled') return cancelledVerdict(record);
  if (outcome === 'skipped') return 'nothing';
  if (record !== null && record.claim === 'partial') return 'leftover';
  if (outcome === 'stopped') return stoppedVerdict(read, record);
  return 'notice-only';
}

/** The pause facts of one paused run, read by the tick before it judges it; null when the read decided nothing. */
function* pauseStep(ctx: TickCtx, runId: string, subject: string): Generator<Op, PauseInfo | null, unknown> {
  const read = yield* attempt(`pause ${subject} ${boardKey(ctx.board.ref.url)}`, () => pauseOf(ctx.deps.t3, runId));
  return isFailure(read) ? null : read;
}

/** The notice's values: the item, its attempt, what the owner must do, and the text quoted as data. */
function noticeValues(read: ItemRead, need: string, text: string): Record<string, string> {
  const item = read.item;
  return {
    repo: item.content.repository.nameWithOwner,
    issue: String(item.content.number),
    attempt: String(item.attempt?.number ?? 1),
    need,
    textQuoted: text,
  };
}

/** The board's canonical URL, as the run list tags its runs. */
function boardTag(ctx: TickCtx): string {
  return canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
}

/**
 * One notice of the board thread, in its own step: a fresh read that the board still names this server and that the
 * run is still in the state the notice reports, then the send. A changed fact sends nothing.
 */
function* sendNotice(
  ctx: TickCtx,
  read: ItemRead,
  judged: { run: RunInfo },
  reason: string,
  need: string,
  text: string,
): Generator<Op, 'sent' | 'skipped', unknown> {
  const issue = `${read.item.content.repository.nameWithOwner}#${read.item.content.number}`;
  const value = yield* attempt(`notice ${reason} ${issue} ${boardKey(ctx.board.ref.url)}`, async (io) => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return { sent: 'not-ours' };
    const runs = await io.runs({ workflow: TASK_WORKFLOW, tag: boardTag(ctx), statuses: [] });
    if (!runs.some((run) => run.id === judged.run.id && run.status === judged.run.status)) {
      return { sent: 'changed' };
    }
    return {
      sent: await notify(ctx.deps, io.store, ctx.board.ref.url, judged.run.id, reason, noticeValues(read, need, text)),
    };
  });
  return !isFailure(value) && value.sent === 'sent' ? 'sent' : 'skipped';
}

/** The stop or pause notice of a run, the one notice its state always sends before any other decision. */
function* stateNotice(
  ctx: TickCtx,
  read: ItemRead,
  judged: { run: RunInfo; record: RunRecord | null },
): Generator<Op, void, unknown> {
  if (judged.run.status === 'paused') {
    const detail = judged.run.detail ?? 'the engine paused the run';
    yield* sendNotice(ctx, read, judged, NOTICES.paused, 'the owner may resume it in the Workflows page', detail);
    return;
  }
  if (judged.record?.outcome !== 'stopped' && judged.run.status !== 'stopped') return;
  const code = judged.record?.stopCode ?? 'an unreadable reason';
  yield* sendNotice(
    ctx,
    read,
    judged,
    NOTICES.stopped,
    'the owner decides whether to restart it',
    `the run stopped: ${code}`,
  );
}

/** Whether the item has used every attempt the board allows, so the gate's stop is the last. */
function attemptsUsedUp(read: ItemRead, settings: TickCtx['settings']): boolean {
  const used = read.item.attempt?.number ?? 1;
  const max = settings.maxAttempts;
  return max !== null && used >= max;
}

/** The attempts-used-up notice, sent with the gate's stop of the item's last attempt. */
function* attemptsNotice(ctx: TickCtx, read: ItemRead, judged: { run: RunInfo }): Generator<Op, void, unknown> {
  const used = read.item.attempt?.number ?? 1;
  const text = `attempts used up: ${used} of ${ctx.settings.maxAttempts}`;
  yield* sendNotice(ctx, read, judged, NOTICES.attempts, 'the owner restarts it or closes the item', text);
}

/** The ended run's claim given back: a paused run cancelled with `released` first, then the leftover release. */
function* releaseEnded(
  ctx: TickCtx,
  read: ItemRead,
  judged: { run: RunInfo; record: RunRecord | null },
): Generator<Op, void, unknown> {
  if (judged.record === null) return;
  if (judged.run.status === 'paused') {
    const name = `release ${read.item.content.repository.nameWithOwner}#${read.item.content.number} ${boardKey(ctx.board.ref.url)}`;
    const cancelled = yield* cancelWith(name, judged.run.id, 'released', ctx.deps.nonce());
    if (!cancelled) return;
    yield* awaitEnd(`${name} wait`, { runId: judged.run.id, minutes: 1 });
  }
  yield* leftoverRelease(ctx, judged.run.id, judged.record);
}

/** What the verdict does besides its notice: the release, the restart gate, or nothing. */
function* dispatchEnded(
  ctx: TickCtx,
  read: ItemRead,
  judged: { run: RunInfo; record: RunRecord | null },
  verdict: EndedVerdict,
  dead: boolean,
): Generator<Op, void, unknown> {
  if (dead) {
    yield* ctx.gate(read.item);
    return;
  }
  if (verdict === 'leftover') {
    const record = judged.record;
    if (record !== null) yield* leftoverRelease(ctx, judged.run.id, record);
    return;
  }
  if (verdict === 'release') yield* releaseEnded(ctx, read, judged);
}

/** One ended or paused run of the item's current claim: its pause facts, its verdict, its notice and its dispatch. */
function* endedOne(ctx: TickCtx, read: ItemRead): Generator<Op, void, unknown> {
  // A takeover record and an unfinished restart are the protections' and the restart's to decide, never these rules.
  const row = classify(read).row;
  if (row !== 2 && row !== 4) return;
  const judged = judgedRun(read);
  if (judged === null) return;
  const issue = `${read.item.content.repository.nameWithOwner}#${read.item.content.number}`;
  const pause = judged.run.status === 'paused' ? yield* pauseStep(ctx, judged.run.id, issue) : null;
  const filled: ItemRead = pause === null ? { ...read, pause: null } : { ...read, pause };
  const verdict = judgeEnded(filled, ctx.deps.now());
  yield* stateNotice(ctx, filled, judged);
  const dead = verdict === 'gate' || (verdict === 'stuck' && ctx.stuck(read.item) === 'dead');
  if (dead && attemptsUsedUp(filled, ctx.settings)) yield* attemptsNotice(ctx, filled, judged);
  yield* dispatchEnded(ctx, filled, judged, verdict, dead);
}

/**
 * Every run of an item's current claim that no longer runs, by "Ended and paused runs": its notice first, then the
 * release, the restart gate or nothing. An item whose protections or open run decide elsewhere is left alone.
 */
export function* endedRuns(ctx: TickCtx): Generator<Op, void, unknown> {
  for (const read of ctx.items) yield* endedOne(ctx, read);
}
