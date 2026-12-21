// Generated from modules/execution/src/conductor/lib/stop.mts by scripts/build.mts. Do not edit.
import { addLabel, createLabel, postComment, readBack, readComments, rereadIssue } from './board.mjs';
import { cancelWith } from './cancel.mjs';
import { openRun, threadMissing } from './classify.mjs';
import { CommandError, fail } from './github.mjs';
import { attempt, isFailure } from './ops.mjs';
import { stillOurs } from './preflight.mjs';
import { boardKey, canonicalBoard } from './run-key.mjs';
import { failedStepDetail, pauseOf, pauseOver, TASK_WORKFLOW, threadShow } from './server.mjs';
import { judgeStuck } from './stuck.mjs';

/** The label a stop puts on the issue. */
const BLOCKED = 'blocked';
/** What a stop creates the label with the first time a repository lacks it. */
const BLOCKED_LOOK = { color: 'B60205', description: 'Waiting for the owner' };
/** The answer of a label lookup that shows the repository has no such label. */
const NOT_FOUND = /HTTP 404/;

/** A dynamic reason with its apostrophes made typographic and its trailing full stops dropped, as a stop prints it. */
export function normalizedReason(text) {
  return text.replaceAll("'", '’').replace(/\.+$/, '');
}

/** The comment of one stop, verbatim: the head, its step and its reason, each on its own line. */
export function stopComment(step, reason) {
  return `Run stopped by the conductor.\nStep: ${step}.\nReason: ${reason}.\n`;
}

/** The reason line a stop prints, with the command that resumes the attempt when it has one. */
function reasonLine(reason, command) {
  const text = normalizedReason(reason);
  return command === undefined ? text : `${text}, to restart again: \`${command}\``;
}

/** Whether the repository holds the label `blocked`; any answer but a 404 is an error, never "missing". */
async function labelExists(gh, repo) {
  const r = await gh(['api', `repos/${repo}/labels/${BLOCKED}`]);
  if (r.code === 0) return true;
  if (!r.timedOut && NOT_FOUND.test(r.stderr)) return false;
  fail('gh api label', r);
}

/**
 * The label `blocked` in the repository, created the first time a stop needs it: a lookup or a creation that fails
 * refuses the stop, and a second lookup must confirm the label the creation claims.
 */
function* ensureLabel(ctx, read, repo, subject, canWrite) {
  const found = yield* attempt(`${subject} label`, () => labelExists(ctx.deps.gh, repo));
  if (isFailure(found)) return 'refused';
  if (found) return 'ok';
  const made = yield* attempt(`${subject} create-label`, async () => {
    // The label's own fresh check: a stop whose rule stopped holding creates no label.
    if (!(await stopHolds(ctx, read, canWrite))) throw new CommandError('the stop no longer holds');
    await createLabel(ctx.deps, repo, BLOCKED, BLOCKED_LOOK);
    return true;
  });
  if (isFailure(made)) return 'refused';
  const again = yield* attempt(`${subject} label-again`, () => labelExists(ctx.deps.gh, repo));
  return isFailure(again) || !again ? 'refused' : 'ok';
}

/** Whether the item's one-page read shows `blocked`, whatever its case. */
function hasBlocked(item) {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/** The item's own read of this tick, which every write of its stop revalidates against. */
function readOf(ctx, item) {
  return ctx.items.find((candidate) => candidate.item.id === item.id);
}

/**
 * Whether the stop's own rule still holds on a fresh read: the board names this server, the item is still open and in
 * Repair's scope, and its "Run thread" is the one the decision read. A changed fact refuses the write.
 */
async function stopHolds(ctx, read, canWrite) {
  const item = read.item;
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
  const { items } = await rereadIssue(
    ctx.deps.gh,
    item.content.repository.nameWithOwner,
    item.content.number,
    ctx.board.ref.id,
  );
  const fresh = items.length === 1 ? items[0] : undefined;
  if (fresh === undefined || fresh.content.state !== 'OPEN' || fresh.isArchived) return false;
  const assigned = fresh.content.assignees.nodes.some((node) => node.login === read.agent);
  const thread = fresh.runThread?.text ?? '';
  if ((!assigned && thread === '') || thread !== (item.runThread?.text ?? '')) return false;
  return canWrite === undefined || (await canWrite(fresh));
}

/** One write's own check, in the step of that write: false, or a failed read, refuses it. */
function* checkStop(ctx, read, name) {
  const holds = yield* attempt(name, () => stopHolds(ctx, read));
  return holds === true;
}

/**
 * The item's own run, cancelled with purpose `stopped` before its stop is written: a stop of Repair or the restart
 * gate must not leave a run working on a claim it is closing. A cancel that does not reach the run writes no stop.
 */
function* stopOpenRun(ctx, read, subject, { canCancel, canWrite }) {
  const run = openRun(read);
  if (run === null) return 'reached';
  if (!(yield* checkStop(ctx, read, `${subject} cancel-check`))) return 'failed';
  const cancelled = yield* cancelWith(
    `${subject} cancel`,
    run.id,
    'stopped',
    ctx.deps.nonce,
    async (io) => (await stopHolds(ctx, read, canWrite)) && (canCancel === undefined || (await canCancel(run, io))),
  );
  return cancelled ? 'reached' : 'failed';
}

/**
 * One stop: the item's open run cancelled with purpose `stopped` first, then the label `blocked` and the agent's
 * comment read back. A failed write refuses the stop instead of throwing, so one item never stops the tick.
 */
export function* writeStop(ctx, item, reason, command, step = 'Repair', guards = {}) {
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  // The step's own name keeps a Repair stop and a Settle stop of one item apart in one tick.
  const subject = `stop ${step} ${repo}#${issue} ${boardKey(ctx.board.ref.url)}`;
  const read = readOf(ctx, item);
  if (read === undefined) return 'refused';
  if (!(yield* checkStop(ctx, read, `${subject} check`))) return 'refused';
  if ((yield* stopOpenRun(ctx, read, subject, guards)) === 'failed') return 'refused';
  if ((yield* ensureLabel(ctx, read, repo, subject, guards.canWrite)) === 'refused') return 'refused';
  const ref = { repo, issue, projectId: ctx.board.ref.id };
  const labelled = yield* attempt(`${subject} blocked`, async () => {
    if (!(await stopHolds(ctx, read, guards.canWrite))) throw new CommandError('the stop no longer holds');
    await addLabel(ctx.deps, repo, issue, BLOCKED);
    await readBack(ctx.deps.gh, ref, hasBlocked, BLOCKED);
    return true;
  });
  if (isFailure(labelled)) return 'refused';
  const body = stopComment(step, reasonLine(reason, command));
  const posted = yield* attempt(`${subject} comment`, async () => {
    if (!(await stopHolds(ctx, read))) throw new CommandError('the stop no longer holds');
    const id = await postComment(ctx.deps, repo, issue, body);
    const comments = await readComments(ctx.deps, repo, issue);
    if (comments === null || !comments.some((comment) => comment.id === id)) {
      throw new CommandError('the stop comment could not be read back');
    }
    return true;
  });
  return isFailure(posted) ? 'refused' : 'written';
}

/** The exhaustion decision shared by the restart stop and the notice that accompanies it. */
export function exhaustedReason(item, max) {
  const used = item.attempt?.number ?? 1;
  return max !== null && used >= max ? `attempts used up: ${used} of ${max}` : null;
}

/** Recheck the retry facts and then the paused status of the exact cancellation target. */
async function exhaustedPauseHolds(ctx, io, run) {
  const pause = await pauseOf(ctx.deps.t3, run.id);
  if (!pauseOver(pause, ctx.deps.now())) return false;
  const tag = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, tag, statuses: ['paused'] });
  const fresh = runs.find((candidate) => candidate.id === run.id);
  return fresh?.status === 'paused' && failedStepDetail(fresh.detail);
}

/**
 * The running run's own recheck: the run still runs and the item's thread is still dead, as the stuck judgement read
 * it. A thread that works again, or a run that left `running`, refuses the cancel.
 */
async function exhaustedRunningHolds(ctx, io, run, read) {
  const tag = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, tag, statuses: ['running'] });
  const fresh = runs.find((candidate) => candidate.id === run.id);
  if (fresh?.status !== 'running') return false;
  const item = read.item;
  const id = (item.runThread?.text ?? '').trim();
  if (id === '' || hasBlocked(item)) return false;
  let thread;
  try {
    const shown = await threadShow(ctx.deps.t3, id);
    if (shown.archived) return true;
    thread = shown;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (!threadMissing(text, id)) throw error;
    thread = 'missing';
  }
  return judgeStuck({ ...read, thread }, ctx.deps.now()) === 'dead';
}

/** The exhaustion branch of the restart gate: stop a dead attempt rather than start another. */
export function* stopExhausted(ctx, item) {
  const reason = exhaustedReason(item, ctx.settings.maxAttempts);
  if (reason === null) return 'refused';
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const held = yield* attempt(`exhausted ${repo}#${issue} ${boardKey(ctx.board.ref.url)} check`, async () => {
    const { items } = await rereadIssue(ctx.deps.gh, repo, issue, ctx.board.ref.id);
    const fresh = items.length === 1 ? items[0] : undefined;
    return (
      fresh?.status?.name === 'In progress' && !hasBlocked(fresh) && fresh.attempt?.number === item.attempt?.number
    );
  });
  if (held !== true) return 'refused';
  const read = readOf(ctx, item);
  return yield* writeStop(ctx, item, reason, undefined, 'Restart', {
    canCancel: async (run, io) => {
      if (run.status === 'paused') return exhaustedPauseHolds(ctx, io, run);
      if (run.status === 'running' && read !== undefined) return exhaustedRunningHolds(ctx, io, run, read);
      return false;
    },
  });
}
