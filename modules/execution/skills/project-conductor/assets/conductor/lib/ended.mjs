// Generated from modules/execution/src/conductor/lib/ended.mts by scripts/build.mts. Do not edit.
import { rereadIssue } from './board.mjs';
import { cancelWith } from './cancel.mjs';
import { authoritative, classify, currentClaim, launchOf, openRun } from './classify.mjs';
import { leftoverRelease } from './leftover.mjs';
import { notify } from './owner.mjs';
import { attempt, awaitEnd, isFailure } from './ops.mjs';
import { stillOurs } from './preflight.mjs';
import { readRecordRequired, recordKey, STOP_CODES } from './run-record.mjs';
import { boardKey, canonicalBoard, launchKey } from './run-key.mjs';
import { failedStepDetail, pauseOf, pauseOver, TASK_WORKFLOW } from './server.mjs';
import { settleAfterCancel } from './settle.mjs';
import { exhaustedReason } from './stop.mjs';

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
};

/** A run of the item's current claim that no longer runs: an ended one, or one the engine paused. */
export function judgedRun(read) {
  const current = currentClaim(read);
  if (current !== null) {
    const run = read.runs.find((candidate) => candidate.id === current.runId);
    return { run: run ?? endedRunOf(current.runId, current.record), record: current.record };
  }
  const open = openRun(read);
  if (open !== null) {
    if (open.status !== 'paused') return null;
    const record = read.records.find((candidate) => candidate.runId === open.id)?.record ?? null;
    return { run: open, record };
  }
  const ended = endedWithoutRecord(read);
  return ended === null ? null : { run: ended, record: null };
}

/** Whether an open item still shows its claim: Status "In progress", the agent assigned, or a non-empty Run thread. */
function showsClaim(read) {
  const item = read.item;
  const assigned = item.content.assignees.nodes.some((node) => node.login === read.agent);
  return item.status?.name === 'In progress' || assigned || (item.runThread?.text ?? '') !== '';
}

/**
 * A stopped run of the item's current attempt with no record at all: nothing explains it, so the ended rules send its
 * notice only. A completed or skipped run of the same attempt is no such case, and a run whose record another claim
 * owns is left alone.
 */
function endedWithoutRecord(read) {
  // A closed item holds no claim for the run: a swept record is never announced again. An empty Attempt is attempt 1
  // only while the item still shows its claim, so a released item whose record was swept does not announce it again.
  if (read.item.content.state !== 'OPEN') return null;
  const attempt = read.item.attempt?.number ?? (showsClaim(read) ? 1 : null);
  if (attempt === null) return null;
  const found = read.runs.find(
    (run) =>
      run.status === 'stopped' &&
      (launchOf(run)?.attempt ?? null) === attempt &&
      !read.records.some((entry) => entry.runId === run.id),
  );
  return found ?? null;
}

/**
 * The item's authoritative record with an unfinished release, whatever its attempt: after `r3` clears Attempt the
 * current-claim test no longer sees it, and its own progress has to go first all the same. The owner's marks protect
 * the item, and an older record the item's newest claim superseded authorizes nothing.
 */
function begunRelease(read) {
  const auth = authoritative(read.records);
  if (auth === null) return null;
  const { record } = auth;
  if (record.release === undefined || record.release.done !== undefined) return null;
  if (record.ownerCancel === true || record.takeover === true) return null;
  return auth;
}

/** The run of a record that the run list no longer names: its status is the outcome the record wrote. */
function endedRunOf(runId, record) {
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
function established(record) {
  return record !== null && (record.claim === 'complete' || record.isRestart);
}

/** Whether the item still claims: Status "In progress" and the agent assigned. */
function claimedBy(item, agent) {
  const assigned = item.content.assignees.nodes.some((node) => node.login === agent);
  return item.status?.name === 'In progress' && assigned;
}

/** Whether the item carries the label `blocked`, whatever its case. */
function blocked(item) {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/** Whether Stuck may judge the item: plan or implement, with no `blocked` it may not lift. */
function restartable(read) {
  return !blocked(read.item) && STUCK_PHASES.includes(read.item.runPhase?.name ?? '');
}

/** The verdict of a paused run: nothing before the limit, the restart gate once established, else the release. */
function pausedVerdict(read, run, record, now) {
  if (!pauseOver(read.pause, now) || !failedStepDetail(run.detail)) return 'nothing';
  if (established(record)) return restartable(read) ? 'gate' : 'nothing';
  return 'release';
}

/** The verdict of a stopped run: its stop code, then the owner table, then Stuck's own judgement. */
function stoppedVerdict(read, record) {
  const code = record?.stopCode;
  if (code === 'takeover' || code === 'owner-stop') return 'explained';
  if (code === 'before-claim') return 'nothing';
  // A missing record or a code this build does not know: the notice only, never a restart.
  if (code === undefined || !STOP_CODES.includes(code)) return 'notice-only';
  if (code === 'turn-failed') return restartable(read) ? 'gate' : 'nothing';
  return restartable(read) ? 'stuck' : 'nothing';
}

/** The verdict of a cancelled run: by the purpose the tick recorded, or the owner's cancel, which is explained. */
function cancelledVerdict(record) {
  const purpose = record?.cancelPurpose;
  if (purpose === 'released') return 'leftover';
  if (purpose !== undefined) return 'nothing';
  return 'explained';
}

/**
 * What "Ended and paused runs" decides for one run of the item's current claim that no longer runs: rows 1 and 2 of
 * the owner table first for an established claim, then the outcome, the purpose, the stop code and the pause limit.
 */
export function judgeEnded(read, now) {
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
function* pauseStep(ctx, runId, subject) {
  const read = yield* attempt(`pause ${subject} ${boardKey(ctx.board.ref.url)}`, () => pauseOf(ctx.deps.t3, runId));
  return isFailure(read) ? null : read;
}

/** The notice's values: the item, its attempt, what the owner must do, and the text quoted as data. */
function noticeValues(read, need, text) {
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
function boardTag(ctx) {
  return canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
}

/**
 * One notice of the board thread, in its own step: a fresh read that the board still names this server and that the
 * run is still in the state the notice reports, then the send. A changed fact sends nothing.
 */
function* sendNotice(ctx, read, judged, reason, need, text) {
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

/** The text the stopped notice quotes: the reason the run recorded, or the code when it recorded none. */
function stopText(record) {
  if (record?.stopReason !== undefined && record.stopReason !== '') return `the run stopped: ${record.stopReason}`;
  return `the run stopped: ${record?.stopCode ?? 'an unreadable reason'}`;
}

/** The stop or pause notice of a run, the one notice its state always sends before any other decision. */
function* stateNotice(ctx, read, judged) {
  if (judged.run.status === 'paused') {
    const detail = judged.run.detail ?? 'the engine paused the run';
    yield* sendNotice(ctx, read, judged, NOTICES.paused, 'the owner may resume it in the Workflows page', detail);
    return;
  }
  if (judged.record?.outcome !== 'stopped' && judged.run.status !== 'stopped') return;
  yield* sendNotice(
    ctx,
    read,
    judged,
    NOTICES.stopped,
    'the owner decides whether to restart it',
    stopText(judged.record),
  );
}

/** The attempts-used-up notice, sent with the gate's stop of the item's last attempt. */
function* attemptsNotice(ctx, read, judged, text) {
  yield* sendNotice(ctx, read, judged, NOTICES.attempts, 'the owner restarts it or closes the item', text);
}

/**
 * Whether the paused run may still be cancelled: the board still names this server, the run still waits past the pause
 * limit, and the claim it left is still unestablished, on the item and in its record, read fresh. A run that
 * established its claim in the meantime is the gate's, never a `released` cancel.
 */
async function pauseHolds(ctx, io, read, run) {
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, tag: boardTag(ctx), statuses: [] });
  const fresh = runs.find((candidate) => candidate.id === run.id);
  if (fresh?.status !== 'paused' || !failedStepDetail(fresh.detail)) return false;
  const pause = await pauseOf(ctx.deps.t3, run.id);
  if (!pauseOver(pause, ctx.deps.now())) return false;
  // A failed read must decide nothing: only a record read for certain may show no established claim.
  const record = await readRecordRequired(io.store, run.id);
  if (record !== null && (record.claim === 'complete' || record.isRestart)) return false;
  const { items } = await rereadIssue(
    ctx.deps.gh,
    read.item.content.repository.nameWithOwner,
    read.item.content.number,
    ctx.board.ref.id,
  );
  const item = items.length === 1 ? items[0] : undefined;
  if (item === undefined || item.content.state !== 'OPEN') return false;
  return record?.facts === undefined || item.id === record.facts.itemId;
}

/** The paused run's own fresh check, in its own step: a resumed, renamed or now-claimed run is never cancelled. */
function* checkPause(ctx, read, run, name) {
  const held = yield* attempt(name, (io) => pauseHolds(ctx, io, read, run));
  return held === true;
}

/** What the read after a released cancel found: a record, no record at all, or a read that decided nothing. */

/** The run's record and the item read again after the cancel: the release works from these, never the pre-cancel read. */
function* freshAfterCancel(ctx, read, runId, name) {
  const fresh = yield* attempt(name, async (io) => {
    const { items } = await rereadIssue(
      ctx.deps.gh,
      read.item.content.repository.nameWithOwner,
      read.item.content.number,
      ctx.board.ref.id,
    );
    if (items.length !== 1) return { kind: 'unknown' };
    const record = await readRecordRequired(io.store, runId);
    return record === null ? { kind: 'none' } : { kind: 'record', record };
  });
  return isFailure(fresh) ? { kind: 'unknown' } : fresh;
}

/**
 * The ended run's claim given back: a paused run cancelled with `released` and waited for first, then the leftover
 * release from the record and the item read again. A cancel that is not confirmed, or a reread that fails, releases
 * nothing this tick.
 */
function* releaseEnded(ctx, read, judged) {
  let record = judged.record;
  if (judged.run.status === 'paused') {
    const name = `release ${read.item.content.repository.nameWithOwner}#${read.item.content.number} ${boardKey(ctx.board.ref.url)}`;
    if (!(yield* checkPause(ctx, read, judged.run, `${name} check`))) return;
    const cancelled = yield* cancelWith(name, judged.run.id, 'released', ctx.deps.nonce, (io) =>
      pauseHolds(ctx, io, read, judged.run),
    );
    if (!cancelled) return;
    if (!(yield* awaitEnd(`${name} wait`, { runId: judged.run.id, minutes: 1 }))) return;
    const fresh = yield* freshAfterCancel(ctx, read, judged.run.id, `${name} read`);
    if (fresh.kind === 'unknown') return;
    record = fresh.kind === 'record' ? fresh.record : null;
  }
  // A run with no record has no claim fields to give back: the cancel alone is its release, and its minimal record
  // keeps the conductor's purpose so a later tick starts the next try instead of holding the key as the owner's.
  if (record === null) {
    const name = `release ${read.item.content.repository.nameWithOwner}#${read.item.content.number} ${boardKey(ctx.board.ref.url)} record`;
    yield* writeReleasedRecord(ctx, read, judged.run.id, name);
    return;
  }
  yield* leftoverRelease(ctx, judged.run.id, record);
}

/** Writes the minimal record of a recordless paused run cancelled with `released`, outliving the swept cancel entry. */
function* writeReleasedRecord(ctx, read, runId, name) {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const attemptNumber = item.attempt?.number ?? 1;
  const record = {
    board: boardKey(ctx.board.ref.url),
    repo,
    issue: item.content.number,
    attempt: attemptNumber,
    launchKey: launchKey(repo, item.content.number, attemptNumber),
    acquired: [],
    isRestart: false,
    claim: 'none',
    outcome: 'cancelled',
    cancelPurpose: 'released',
  };
  if (item.status?.name === 'Ready') record.ready = item.status.updatedAt;
  const written = yield* attempt(name, async (io) => {
    let wrote = false;
    const value = await io.store.update(recordKey(runId), (prev) => {
      if (prev !== null) return prev;
      wrote = true;
      return record;
    });
    if (isFailure(value)) throw new Error(value.failed);
    return wrote;
  });
  if (isFailure(written)) {
    ctx.notes?.push(
      `release ${repo}#${item.content.number}: the minimal record could not be written: ${written.failed}`,
    );
  }
}

/** What the verdict does besides its notice: the release, the settlement, the restart gate, or nothing. */
function* dispatchEnded(ctx, read, judged, verdict, dead) {
  if (dead) {
    yield* ctx.gate(read.item);
    return;
  }
  if (verdict === 'settle') {
    // The item's run ended after Settle's phase ran: settle it now, from a fresh read of the issue.
    yield* settleAfterCancel(ctx, read, judged.run.id);
    return;
  }
  if (verdict === 'leftover') {
    const record = judged.record;
    if (record !== null) yield* leftoverRelease(ctx, judged.run.id, record);
    return;
  }
  if (verdict === 'release') yield* releaseEnded(ctx, read, judged);
}

/** One ended or paused run of the item's current claim: its begun release, or its pause facts, verdict and dispatch. */
function* endedOne(ctx, read) {
  // A takeover record and an unfinished restart are the protections' and the restart's to decide, never these rules.
  const row = classify(read).row;
  if (row === 1 || row === 3) return;
  // A release recorded as begun is resumed before, and whatever, the owner table and the ended rules say on this tick.
  const begun = begunRelease(read);
  if (begun !== null) {
    yield* leftoverRelease(ctx, begun.runId, begun.record);
    return;
  }
  const judged = judgedRun(read);
  if (judged === null) return;
  const issue = `${read.item.content.repository.nameWithOwner}#${read.item.content.number}`;
  const pause = judged.run.status === 'paused' ? yield* pauseStep(ctx, judged.run.id, issue) : null;
  const filled = pause === null ? { ...read, pause: null } : { ...read, pause };
  const verdict = judgeEnded(filled, ctx.deps.now());
  yield* stateNotice(ctx, filled, judged);
  const dead = verdict === 'gate' || (verdict === 'stuck' && ctx.stuck(read.item) === 'dead');
  const exhausted = exhaustedReason(filled.item, ctx.settings.maxAttempts);
  if (dead && exhausted !== null) yield* attemptsNotice(ctx, filled, judged, exhausted);
  yield* dispatchEnded(ctx, filled, judged, verdict, dead);
}

/**
 * Every run of an item's current claim that no longer runs, by "Ended and paused runs": its notice first, then the
 * release, the restart gate or nothing. An item whose protections or open run decide elsewhere is left alone.
 */
export function* endedRuns(ctx) {
  for (const read of ctx.items) yield* endedOne(ctx, read);
}
