import { boardKey, launchKey, switchKey } from './run-key.mts';
import { assignedTo, attemptOf, inWork, issueName, launchKeyOf, runThreadOf } from './items.mts';
import { freshClaim } from './fresh-claim.mts';
import { CommandError } from './github.mts';
import { continueMessage, loadTemplates } from './messages.mts';
import { notifyItem, restartNeed, tellOwner } from './notices.mts';
import { attempt, isFailure, startRun } from './ops.mts';
import { nudgeMs } from './pace.mts';
import { linkPull, upkeep } from './pulls.mts';
import { SWITCH_WORKFLOW, sendMessage, threadShow } from './server.mts';
import { dueAction, markDone, sameOrNew, stateKey, stateOf } from './states.mts';
import { readFacts } from './thread-facts.mts';
import { isIdle, judgeThread } from './thread-table.mts';
import type {
  BoardItem,
  CareRead,
  ClaimedItem,
  ItemFacts,
  Op,
  PrRef,
  PullFacts,
  StateEntry,
  Store,
  ThreadVerdict,
  TickCtx,
} from './conductor.types.mts';

const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];

/** One judged item: what was read, the row that holds and its state. */
interface Judged {
  item: BoardItem;
  read: ItemFacts;
  verdict: ThreadVerdict;
  state: string;
}

const stepName = (ctx: TickCtx, what: string, item: BoardItem): string =>
  `${what} ${issueName(item)} ${boardKey(ctx.board.ref.url)}`;

function note(ctx: TickCtx, item: BoardItem, line: string): void {
  ctx.notes = [...(ctx.notes ?? []), `thread ${issueName(item)}: ${line}`];
}

/** The claim as `freshClaim` checks it before a write. */
const claimOf = (ctx: TickCtx, item: BoardItem) => ({
  projectId: ctx.board.ref.id,
  repo: item.content.repository.nameWithOwner,
  issue: item.content.number,
  attempt: attemptOf(item),
  agent: ctx.agent,
});

/** Whether the item is still this claim on this board, with the thread it was judged by. */
async function stillClaimed(ctx: TickCtx, item: BoardItem): Promise<boolean> {
  const fresh = await freshClaim(ctx.deps, claimOf(ctx, item));
  return fresh.ok && runThreadOf(fresh.item) === runThreadOf(item);
}

// ---- the pull requests ----

function* linkOne(ctx: TickCtx, item: BoardItem, work: PullFacts, pull: PrRef) {
  const linked = yield* attempt(stepName(ctx, `link ${pull.number}`, item), () => linkPull(ctx.deps, work, pull));
  if (isFailure(linked)) return note(ctx, item, `the link of ${pull.url}: ${linked.failed}`);
  if (linked === 'edited') return note(ctx, item, `linked ${pull.url} to the issue`);
  if (linked !== 'no-link') return;
  yield* tellOwner(ctx, `link ${pull.number}`, item, {
    attempt: work.attempt,
    thread: runThreadOf(item),
    key: `link ${pull.number} ${pull.headRefOid}`,
    reason: 'a pull request of the task is not linked to its issue',
    need: `link ${pull.url} to the issue on GitHub; a closing line works only for the default branch`,
    text: `${pull.url} says that it closes the issue, and GitHub shows no link`,
  });
}

/** The tick's own writes on the pull request; false when they moved its head, so nothing read before holds. */
function* keepUp(ctx: TickCtx, item: BoardItem, read: ItemFacts, pull: CareRead): Generator<Op, boolean, unknown> {
  const { thread } = read.facts;
  // A thread that is gone works on nothing, so its branch may move.
  const idle = 'thread' in thread ? isIdle(thread.thread) : thread.kind === 'missing';
  const kept = yield* attempt(stepName(ctx, 'upkeep', item), (io) =>
    upkeep(ctx.deps, io.store, read.work!, pull, idle),
  );
  if (isFailure(kept)) {
    note(ctx, item, `upkeep: ${kept.failed}`);
    return true;
  }
  for (const made of kept.made) {
    note(ctx, item, `${made} on ${pull.url}`);
    if (made.startsWith('phase ')) read.facts.runPhase = made.slice('phase '.length);
  }
  for (const failed of kept.failed) note(ctx, item, failed);
  const armed = kept.failed.find((line) => line.startsWith('auto-off: '));
  if (armed !== undefined) {
    yield* tellOwner(ctx, 'auto-merge', item, {
      attempt: attemptOf(item),
      thread: runThreadOf(item),
      key: `auto-merge ${pull.number} ${pull.head}`,
      reason: 'auto-merge is on for a head that no review covers and could not be turned off',
      need: `turn auto-merge off for ${pull.url}`,
      text: armed,
    });
  }
  return !kept.made.includes('update');
}

// ---- the actions of a row ----

/** What the message to a thread asks it to look at. */
const lookOf = (verdict: ThreadVerdict): string =>
  'need' in verdict ? verdict.need.text : 'your last turn failed before it was done';

/** Wakes the thread, unless anything about it or its item changed since it was judged. */
async function sendContinue(ctx: TickCtx, store: Store, judged: Judged): Promise<'sent' | 'changed'> {
  const { item, read, verdict, state } = judged;
  const { deps } = ctx;
  const id = runThreadOf(item);
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  if (!(await stillClaimed(ctx, item))) return 'changed';
  const fresh = await threadShow(deps.t3, id);
  if (fresh.archived || !isIdle(fresh) || fresh.lastActivityAt !== read.lastActivityAt) return 'changed';
  const { repo, issue } = claimOf(ctx, item);
  if (!(await markDone(store, stateKey(repo, issue), state, 'continue', deps.now()))) return 'changed';
  await sendMessage(deps.t3, id, continueMessage(templates, launchKeyOf(item), lookOf(verdict)));
  return 'sent';
}

/** What the owner is told about a row, and what they can do. */
function wordsOf(
  ctx: TickCtx,
  item: BoardItem,
  verdict: ThreadVerdict,
): { reason: string; need: string; text: string } {
  const look = 'open the thread and tell it what to do';
  switch (verdict.row) {
    case 'gone': {
      const { repo, issue, attempt: now } = claimOf(ctx, item);
      const need = restartNeed(ctx.board.ref.url, repo, issue, now + 1);
      return { reason: 'the thread of the task is gone', need, text: verdict.detail };
    }
    case 'foreign':
      return {
        reason: '"Run thread" names a thread that is not the task\'s own',
        need: 'write the id of the task\'s own thread to "Run thread"',
        text: verdict.detail,
      };
    case 'needs':
      return { reason: 'the pull request still needs its agent after a message', need: look, text: verdict.need.text };
    case 'open':
      return { reason: 'the thread stopped with open work after a message', need: look, text: verdict.need.text };
    case 'failed':
      return { reason: 'the thread failed again after a message', need: look, text: 'the newest turn failed' };
    default:
      return {
        reason: 'the thread is quiet and its task is not done',
        need: 'open the thread: it may have asked something in plain text',
        text: 'the thread ended its turn and nothing shows what it waits for',
      };
  }
}

/** Tells the owner once about the state; one that found no board thread, or a busy one, is tried again. */
async function sendNotice(ctx: TickCtx, store: Store, judged: Judged): Promise<string> {
  const { item, verdict, state } = judged;
  const { repo, issue, attempt: now } = claimOf(ctx, item);
  if (!(await stillClaimed(ctx, item))) return 'changed';
  const told = await notifyItem(ctx.deps, store, {
    board: ctx.board.ref.url,
    repo,
    issue,
    attempt: now,
    thread: runThreadOf(item),
    key: state,
    ...wordsOf(ctx, item, verdict),
  });
  if (told === 'sent' || told === 'already') {
    await markDone(store, stateKey(repo, issue), state, 'notice', ctx.deps.now());
  }
  return told;
}

/** Starts the switch run of the head, one try after another, never beside an unfinished one of this attempt. */
function* startSwitch(ctx: TickCtx, { item, read }: Judged): Generator<Op, void, unknown> {
  if (ctx.boardGaps.length > 0) return;
  const { repo, issue, attempt: now } = claimOf(ctx, item);
  const head = read.head ?? 'none';
  const key = yield* attempt(stepName(ctx, 'switch-key', item), async (io) => {
    const runs = await io.runs({
      workflow: SWITCH_WORKFLOW,
      keyPrefix: `${launchKey(repo, issue, now)} switch `,
      statuses: [],
    });
    if (runs.some((run) => !ENDED.includes(run.status)) || !(await stillClaimed(ctx, item))) return { key: null };
    const base = switchKey(repo, issue, now, head);
    const tries = runs.filter((run) => run.key === base || run.key.startsWith(`${base} try `)).length;
    return { key: switchKey(repo, issue, now, head, tries + 1) };
  });
  if (isFailure(key)) return note(ctx, item, `switch: ${key.failed}`);
  if (key.key === null) return;
  const started = yield* startRun(stepName(ctx, 'switch', item), {
    workflow: SWITCH_WORKFLOW,
    payload: { board: ctx.board.ref.url, repo, issue, attempt: now, head },
    key: key.key,
    subject: `https://github.com/${repo}/issues/${issue}`,
  });
  note(ctx, item, isFailure(started) ? `switch: ${started.failed}` : `switch run ${started.runId} started`);
}

/** Records the state and answers the action that is due now. */
async function enterState({ deps, settings }: TickCtx, store: Store, judged: Judged) {
  const { item, read, verdict, state } = judged;
  const now = deps.now();
  const nudge = nudgeMs(settings);
  const key = stateKey(item.content.repository.nameWithOwner, item.content.number);
  const entry = await store.update(key, (prev) => sameOrNew(prev, state, now));
  if (isFailure(entry)) throw new CommandError(entry.failed);
  return { action: dueAction(verdict.row, entry as StateEntry, read.lastActivityAt, now, nudge) };
}

function* act(ctx: TickCtx, judged: Judged): Generator<Op, void, unknown> {
  const { item, verdict } = judged;
  const due = yield* attempt(stepName(ctx, 'state', item), (io) => enterState(ctx, io.store, judged));
  if (isFailure(due)) return note(ctx, item, `${verdict.row}: ${due.failed}`);
  const { action } = due;
  if (action === null) return;
  if (action === 'switch') return yield* startSwitch(ctx, judged);
  const send = action === 'continue' ? sendContinue : sendNotice;
  const done = yield* attempt(stepName(ctx, action, item), (io) => send(ctx, io.store, judged));
  note(ctx, item, `${verdict.row}: ${action} ${isFailure(done) ? done.failed : done}`);
}

/** One item: its facts, its pull requests, its row and the action that is due. */
function* oneItem(ctx: TickCtx, claim: ClaimedItem): Generator<Op, void, unknown> {
  const { item } = claim;
  const read = yield* attempt(stepName(ctx, 'facts', item), (io) => readFacts(ctx, io.store, claim));
  if (isFailure(read)) return note(ctx, item, `unknown: ${read.failed}`);
  const { facts, work, pulls, head } = read;
  if (work !== null) for (const pull of pulls) yield* linkOne(ctx, item, work, pull);
  if (work !== null && typeof facts.pull === 'object' && !(yield* keepUp(ctx, item, read, facts.pull))) return;
  const verdict = judgeThread(facts);
  if (verdict.row === 'unknown') return note(ctx, item, `unknown: ${verdict.detail}`);
  if (verdict.row === 'busy') return;
  const need = 'need' in verdict ? verdict.need.key : undefined;
  yield* act(ctx, { item, read, verdict, state: stateOf(attemptOf(item), head, verdict.row, need) });
}

/**
 * The thread table: every claim in progress with a thread, judged by the state of that thread and of its pull request.
 * An item Settle handled is done, and one that is not the agent's or not in progress is the owner's.
 */
export function* threads(ctx: TickCtx): Generator<Op, void, unknown> {
  for (const claim of ctx.claimed) {
    const { item, thread } = claim;
    if (thread === null || item.content.state !== 'OPEN' || ctx.settled.has(item.id)) continue;
    if (inWork(item) && assignedTo(item, ctx.agent)) yield* oneItem(ctx, claim);
  }
}
