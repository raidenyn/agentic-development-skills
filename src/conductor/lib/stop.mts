import { addLabel, createLabel, postComment, readBack, readComments } from './board.mts';
import { cancelWith } from './cancel.mts';
import { openRun } from './classify.mts';
import { CommandError, fail } from './github.mts';
import { attempt, isFailure } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { boardKey } from './run-key.mts';
import type { BoardItem, Caller, Op, StopStep, TickCtx } from './conductor.types.mts';

/** The label a stop puts on the issue. */
const BLOCKED = 'blocked';
/** What a stop creates the label with the first time a repository lacks it. */
const BLOCKED_LOOK = { color: 'B60205', description: 'Waiting for the owner' };
/** The answer of a label lookup that shows the repository has no such label. */
const NOT_FOUND = /HTTP 404/;

/** A dynamic reason with its apostrophes made typographic and its trailing full stops dropped, as a stop prints it. */
export function normalizedReason(text: string): string {
  return text.replaceAll("'", '’').replace(/\.+$/, '');
}

/** The comment of one stop, verbatim: the head, its step and its reason, each on its own line. */
export function stopComment(step: StopStep, reason: string): string {
  return `Run stopped by the conductor.\nStep: ${step}.\nReason: ${reason}.\n`;
}

/** The reason line a stop prints, with the command that resumes the attempt when it has one. */
function reasonLine(reason: string, command?: string): string {
  const text = normalizedReason(reason);
  return command === undefined ? text : `${text}, to restart again: \`${command}\``;
}

/** Whether the repository holds the label `blocked`; any answer but a 404 is an error, never "missing". */
async function labelExists(gh: Caller, repo: string): Promise<boolean> {
  const r = await gh(['api', `repos/${repo}/labels/${BLOCKED}`]);
  if (r.code === 0) return true;
  if (!r.timedOut && NOT_FOUND.test(r.stderr)) return false;
  fail('gh api label', r);
}

/**
 * The label `blocked` in the repository, created the first time a stop needs it: a lookup or a creation that fails
 * refuses the stop, and a second lookup must confirm the label the creation claims.
 */
function* ensureLabel(ctx: TickCtx, repo: string, subject: string): Generator<Op, 'ok' | 'refused', unknown> {
  const found = yield* attempt(`${subject} label`, () => labelExists(ctx.deps.gh, repo));
  if (isFailure(found)) return 'refused';
  if (found) return 'ok';
  const made = yield* attempt(`${subject} create-label`, async () => {
    await createLabel(ctx.deps, repo, BLOCKED, BLOCKED_LOOK);
    return true;
  });
  if (isFailure(made)) return 'refused';
  const again = yield* attempt(`${subject} label-again`, () => labelExists(ctx.deps.gh, repo));
  return isFailure(again) || !again ? 'refused' : 'ok';
}

/** Whether the item's one-page read shows `blocked`, whatever its case. */
function hasBlocked(item: BoardItem): boolean {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/**
 * The item's own run, cancelled with purpose `stopped` before its stop is written: a stop of Repair or the restart
 * gate must not leave a run working on a claim it is closing. A cancel that does not reach the run writes no stop.
 */
function* stopOpenRun(ctx: TickCtx, item: BoardItem, subject: string): Generator<Op, 'reached' | 'failed', unknown> {
  const read = ctx.items.find((candidate) => candidate.item.id === item.id);
  const run = read === undefined ? null : openRun(read);
  if (run === null) return 'reached';
  const cancelled = yield* cancelWith(`${subject} cancel`, run.id, 'stopped', ctx.deps.nonce());
  return cancelled ? 'reached' : 'failed';
}

/**
 * One stop: the item's open run cancelled with purpose `stopped` first, then the label `blocked` and the agent's
 * comment read back. A failed write refuses the stop instead of throwing, so one item never stops the tick.
 */
export function* writeStop(
  ctx: TickCtx,
  item: BoardItem,
  reason: string,
  command?: string,
  step: StopStep = 'Repair',
): Generator<Op, 'written' | 'refused', unknown> {
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  // The step's own name keeps a Repair stop and a Settle stop of one item apart in one tick.
  const subject = `stop ${step} ${repo}#${issue} ${boardKey(ctx.board.ref.url)}`;
  // The stop's fresh check: a board that stopped naming this server after Repair decided drives no write.
  const ours = yield* attempt(`${subject} ours`, () => stillOurs(ctx.deps, ctx.board.ref.id));
  if (isFailure(ours) || !ours) return 'refused';
  if ((yield* stopOpenRun(ctx, item, subject)) === 'failed') return 'refused';
  if ((yield* ensureLabel(ctx, repo, subject)) === 'refused') return 'refused';
  const ref = { repo, issue, projectId: ctx.board.ref.id };
  const labelled = yield* attempt(`${subject} blocked`, async () => {
    await addLabel(ctx.deps, repo, issue, BLOCKED);
    await readBack(ctx.deps.gh, ref, hasBlocked, BLOCKED);
    return true;
  });
  if (isFailure(labelled)) return 'refused';
  const body = stopComment(step, reasonLine(reason, command));
  const posted = yield* attempt(`${subject} comment`, async () => {
    const id = await postComment(ctx.deps, repo, issue, body);
    const comments = await readComments(ctx.deps, repo, issue);
    if (comments === null || !comments.some((comment) => comment.id === id)) {
      throw new CommandError('the stop comment could not be read back');
    }
    return true;
  });
  return isFailure(posted) ? 'refused' : 'written';
}
