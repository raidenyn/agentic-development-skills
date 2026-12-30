import { decodeJson } from './github.mts';
import { assignedTo, inWork, issueName, itemThread, runThreadOf } from './items.mts';
import { organize } from './keeper.mts';
import { tellOwner } from './notices.mts';
import { attempt, isFailure } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { boardKey, launchKey } from './run-key.mts';
import { threadShow } from './server.mts';
import { isIdle } from './thread-table.mts';
import { usageNotes } from './usage-notes.mts';
import type {
  BoardItem,
  Caller,
  ClaimedItem,
  Op,
  SettleResult,
  StoreFailure,
  ThreadPullRequest,
  ThreadShow,
  TickCtx,
} from './conductor.types.mts';

/** A merge this recent may not have closed the issue yet; Settle leaves the item to the next tick. */
const MERGED_WAIT_MS = 5 * 60 * 1000;
/** The associations whose pull request counts as the owner's, beside the agent's own. */
const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];

/** What Settle decided for one item. */
type Decided = Omit<SettleResult, 'issue'>;

/** The subject every step of one item's Settle carries: the phase's name, kept apart from Repair's steps. */
function settleSubject(ctx: TickCtx, item: BoardItem): string {
  return `settle ${issueName(item)} ${boardKey(ctx.board.ref.url)}`;
}

/** Whether Settle covers the claim: one that closed, or one in work, with a thread or an attempt. */
function covered(item: BoardItem, agent: string): boolean {
  if (runThreadOf(item) === '' && item.attempt === null) return false;
  return item.content.state !== 'OPEN' || (inWork(item) && assignedTo(item, agent));
}

/**
 * Settle: the merged and the closed work of the board. A thread is settled only through the helper turn and read back.
 * An item that is merged or closed joins `ctx.settled`, so the thread table leaves it alone.
 */
export function* settle(ctx: TickCtx): Generator<Op, SettleResult[], unknown> {
  const results: SettleResult[] = [];
  for (const claim of ctx.claimed) {
    if (!covered(claim.item, ctx.agent)) continue;
    const result = { issue: issueName(claim.item), ...(yield* settleOne(ctx, claim)) };
    results.push(result);
    if (result.action === 'none') continue;
    const line = `settle ${result.issue}: ${result.action}: ${result.detail}`;
    ctx.notes = [...(ctx.notes ?? []), line, ...(result.usage ?? [])];
  }
  return results;
}

/** The item's thread gives the branch, and the branch's merge and the issue decide. */
function* settleOne(ctx: TickCtx, claim: ClaimedItem): Generator<Op, Decided, unknown> {
  const { item } = claim;
  if (item.content.state !== 'OPEN') ctx.settled.add(item.id);
  const found = yield* attempt(`${settleSubject(ctx, item)} thread`, (io) => itemThread(ctx, io.store, claim));
  if (isFailure(found)) return { action: 'unknown', detail: found.failed };
  if ('reason' in found) return { action: found.kind === 'unknown' ? 'unknown' : 'skip', detail: found.reason };
  const thread = found.kind === 'one' ? found.thread : null;
  const branch = (found.kind === 'one' ? found.thread.branch : found.branch) ?? '';
  if (branch === '' && thread !== null) return { action: 'skip', detail: 'the thread has no branch' };
  const merged = branch === '' ? null : yield* mergedPull(ctx, claim, thread, branch);
  if (isFailure(merged)) return { action: 'unknown', detail: merged.failed };
  return merged === null ? yield* noMerge(ctx, item, thread) : yield* withMerge(ctx, item, thread, merged);
}

/** A merged pull request of the item. */
interface Merged {
  number: number;
  url: string;
  at: string;
}

/** Whether the pull request is a merged one from this branch of this repository, by the agent or a trusted account. */
function trustedMerge(pr: any, branch: string, repo: string, agent: string): boolean {
  const head = pr?.head;
  return (
    pr?.merged_at != null &&
    head?.ref === branch &&
    head?.repo?.full_name === repo &&
    (pr?.user?.login === agent || TRUSTED.includes(String(pr?.author_association)))
  );
}

/** A thread entry's base repository and number: its URL's repository, or the item's for a bare number. */
interface NamedPull {
  /** The repository the pull request lives in: the URL's, which may be another repository than the item's. */
  repo: string;
  number: number;
}

/** The pull request a thread entry names: its URL's base repository and number, or the item's repository for a bare number. */
function threadPull(pr: ThreadPullRequest, itemRepo: string): NamedPull | null {
  if (pr.url !== null) return pullOfUrl(pr.url);
  return pr.number === null ? null : { repo: itemRepo, number: pr.number };
}

/** The base repository and number of a `github.com/<repo>/pull/<n>` URL, or null for any other URL. */
function pullOfUrl(url: string): NamedPull | null {
  const m = /^https?:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)\/?(?:[?#].*)?$/i.exec(url.trim());
  return m === null ? null : { repo: m[1]!, number: Number(m[2]) };
}

/** The thread's own pull requests, each once by base repository and number. */
function threadPulls(thread: ThreadShow, itemRepo: string): NamedPull[] {
  const found: NamedPull[] = [];
  for (const pr of thread.pullRequests ?? []) {
    const named = threadPull(pr, itemRepo);
    if (named !== null && !found.some((held) => held.repo === named.repo && held.number === named.number)) {
      found.push(named);
    }
  }
  return found;
}

/** The closed pull requests of one branch from GitHub's head filter; any failure throws. */
async function readHeadPulls(gh: Caller, repo: string, owner: string, branch: string): Promise<any[]> {
  const r = await gh(['api', `repos/${repo}/pulls?state=closed&head=${owner}:${branch}`]);
  const body = decodeJson('gh api pulls', r);
  if (!Array.isArray(body)) throw new Error('gh api pulls: exit 0: the answer is not a list');
  return body;
}

/** One pull request as `gh api repos/<repo>/pulls/<n>` prints it; a failed read throws and is never read as none. */
async function readPull(gh: Caller, repo: string, number: number): Promise<any> {
  return decodeJson('gh api pull', await gh(['api', `repos/${repo}/pulls/${number}`]));
}

/** The thread whose own list of pull requests counts: the item's, else the one "Run thread" still shows. */
function shownThread(claim: ClaimedItem, thread: ThreadShow | null): ThreadShow | null {
  if (thread !== null) return thread;
  return claim.thread !== null && 'thread' in claim.thread ? claim.thread.thread : null;
}

/**
 * The newest trusted merge of one branch, or null: GitHub's head filter of the item's repository, and every pull
 * request the thread names, each fetched from the repository its URL names and counted by its head repository.
 */
function* mergedPull(
  ctx: TickCtx,
  claim: ClaimedItem,
  thread: ThreadShow | null,
  branch: string,
): Generator<Op, Merged | null | StoreFailure, unknown> {
  const { nameWithOwner: repo, owner } = claim.item.content.repository;
  const shown = shownThread(claim, thread);
  return yield* attempt(`${settleSubject(ctx, claim.item)} pulls`, async () => {
    const pulls = await readHeadPulls(ctx.deps.gh, repo, owner.login, branch);
    for (const pull of shown === null ? [] : threadPulls(shown, repo)) {
      pulls.push(await readPull(ctx.deps.gh, pull.repo, pull.number));
    }
    const merged = pulls
      .filter((pr) => trustedMerge(pr, branch, repo, ctx.agent))
      .map((pr) => ({ number: Number(pr.number), url: String(pr.html_url), at: String(pr.merged_at) }))
      .sort((a, b) => a.at.localeCompare(b.at));
    return merged.at(-1) ?? null;
  });
}

/** The issue read again: whether it is closed and why, and when it was read, so a replay judges by the same time. */
interface IssueState {
  closed: boolean;
  reason: string;
  readAt: string;
}

function* issueState(ctx: TickCtx, item: BoardItem): Generator<Op, IssueState | StoreFailure, unknown> {
  const { repository, number } = item.content;
  return yield* attempt(`${settleSubject(ctx, item)} issue`, async () => {
    const args = ['issue', 'view', String(number), '--repo', repository.nameWithOwner, '--json', 'state,stateReason'];
    const body = decodeJson('gh issue view', await ctx.deps.gh(args)) as any;
    if (typeof body?.state !== 'string') throw new Error('gh issue view: exit 0: no state');
    const reason = typeof body.stateReason === 'string' ? body.stateReason : '';
    return { closed: body.state === 'CLOSED', reason, readAt: ctx.deps.now().toISOString() };
  });
}

/** A merge newer than five minutes may not have closed its issue yet; the item waits for the next tick. */
function tooFresh(at: string, now: string): boolean {
  return Date.parse(now) - Date.parse(at) < MERGED_WAIT_MS;
}

/** A trusted merge: a closed issue settles, a fresh merge waits, an earlier one is told to the owner and settles. */
function* withMerge(
  ctx: TickCtx,
  item: BoardItem,
  thread: ThreadShow | null,
  merged: Merged,
): Generator<Op, Decided, unknown> {
  ctx.settled.add(item.id);
  const state = yield* issueState(ctx, item);
  if (isFailure(state)) return { action: 'unknown', detail: state.failed };
  if (state.closed) return yield* settleItem(ctx, item, thread, 'done', 'a trusted merge closed the issue');
  if (tooFresh(merged.at, state.readAt)) return { action: 'wait', detail: 'merged less than five minutes ago' };
  const reason = 'merged without closing its issue';
  yield* tellOwner(ctx, 'settle', item, {
    attempt: Math.trunc(item.attempt?.number ?? 1),
    thread: thread?.id ?? null,
    key: `merged ${merged.number}`,
    reason,
    need: 'close the issue when its work is done, or move it back to Ready or Backlog',
    text: `${merged.url} is merged and the issue is still open`,
  });
  return yield* settleItem(ctx, item, thread, 'done', reason);
}

/** No trusted merge: a closed issue settles with its close reason, and an open one is the thread table's. */
function* noMerge(ctx: TickCtx, item: BoardItem, thread: ThreadShow | null): Generator<Op, Decided, unknown> {
  if (item.content.state === 'OPEN') return { action: 'none' };
  const state = yield* issueState(ctx, item);
  if (isFailure(state)) return { action: 'unknown', detail: state.failed };
  if (!state.closed) return { action: 'none' };
  const reason = state.reason === '' ? '' : ` (${state.reason})`;
  return yield* settleItem(ctx, item, thread, 'cancelled', `closed without a merged pull request${reason}`);
}

/** Settles one thread with the helper turn, unless there is none or it is settled; a busy one is a later tick's. */
function* settleItem(
  ctx: TickCtx,
  item: BoardItem,
  thread: ThreadShow | null,
  action: 'done' | 'cancelled',
  detail: string,
): Generator<Op, Decided, unknown> {
  if (thread === null) return { action, detail };
  if (thread.settled) return { action: 'already-settled', detail };
  // The write's own fresh check, of the board and of a thread the owner may talk in by now.
  const ready = yield* attempt(`${settleSubject(ctx, item)} ready`, async () => ({
    ours: await stillOurs(ctx.deps, ctx.board.ref.id),
    idle: isIdle(await threadShow(ctx.deps.t3, thread.id)),
  }));
  if (isFailure(ready)) return { action: 'unknown', detail: ready.failed };
  if (!ready.ours) return { action: 'skip', detail: 'the board no longer names this server' };
  if (!ready.idle) return { action: 'wait', detail: 'its thread still works or waits for an answer' };
  const usage = yield* usageLines(ctx, item, thread);
  const outcome = yield* organize(ctx, thread.id);
  if (isFailure(outcome)) return { action: 'unknown', detail: outcome.failed };
  return outcome === 'undone' ? { action: 'skip', detail: 'thread not settled' } : { action, detail, usage };
}

/** The notes on the tokens the item used, read while the thread's worktree is still there; a failed read is one note. */
function* usageLines(ctx: TickCtx, item: BoardItem, thread: ThreadShow): Generator<Op, string[], unknown> {
  const issue = issueName(item);
  const notRead = (why: string): string[] => [`usage ${issue}: not read: ${why}`];
  const worktree = thread.worktreePath;
  if (!worktree) return notRead('the thread has no worktree');
  const { repository, number } = item.content;
  const attemptNumber = Math.trunc(item.attempt?.number ?? 1);
  const key = launchKey(repository.nameWithOwner, number, attemptNumber);
  const found = yield* attempt(`${settleSubject(ctx, item)} usage`, () =>
    usageNotes(ctx.deps, { issue, launchKey: key, attempt: attemptNumber, worktree }),
  );
  return isFailure(found) ? notRead(found.failed) : found;
}
