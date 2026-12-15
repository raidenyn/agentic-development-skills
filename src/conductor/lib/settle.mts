import { rereadIssue } from './board.mts';
import { decodeJson } from './github.mts';
import { classify, currentClaim, launchOf, openRun } from './classify.mts';
import { readRecord } from './run-record.mts';
import { attempt, isFailure } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { organize } from './keeper.mts';
import { issueName, launchKeyOf, isPlanningItem, launchSearch, readThreadState } from './repair.mts';
import { boardKey, canonicalBoard } from './run-key.mts';
import { TASK_WORKFLOW } from './server.mts';
import { writeStop } from './stop.mts';
import type {
  BoardItem,
  Caller,
  ItemRead,
  Op,
  SettleResult,
  StoreFailure,
  ThreadPullRequest,
  ThreadShow,
  TickCtx,
} from './conductor.types.mts';

/** An issue closed longer ago than this is outside Settle's scope. */
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
/** A merge this recent may not have closed the issue yet; Settle leaves the item to the next tick. */
const MERGED_WAIT_MS = 5 * 60 * 1000;
/** The associations whose pull request counts as the owner's, beside the agent's own. */
const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const BLOCKED = 'blocked';
/** The items Settle has already judged in this tick, so a later pass repeats none of its step names. */
const judgedThisTick = new WeakMap<TickCtx, Set<string>>();

/** The set of items this tick's Settle has judged, created on first use. */
function judgedItems(ctx: TickCtx): Set<string> {
  let items = judgedThisTick.get(ctx);
  if (items === undefined) {
    items = new Set<string>();
    judgedThisTick.set(ctx, items);
  }
  return items;
}

/** An issue's state, its close reason and its labels, as the re-read gives them. */
interface IssueState {
  state: string;
  stateReason: string | null;
  labels: string[];
}

/** The subject every step of one item's Settle carries: the phase's name, kept apart from Repair's steps. */
function settleSubject(ctx: TickCtx, item: BoardItem): string {
  return `settle ${issueName(item)} ${boardKey(ctx.board.ref.url)}`;
}

/** Whether the item is open, or closed within the last seven days: Settle's scope. */
function inScope(item: BoardItem, now: Date): boolean {
  if (item.content.state === 'OPEN') return true;
  if (item.content.closedAt === null) return false;
  const at = Date.parse(item.content.closedAt);
  return Number.isFinite(at) && now.getTime() - at <= SEVEN_DAYS_MS;
}

/** A report line that settles nothing, with its reason. */
function skip(issue: string, detail: string): SettleResult {
  return { issue, action: 'skip', detail };
}

/** A report line of a read that decided nothing. */
function unknown(issue: string, detail: string): SettleResult {
  return { issue, action: 'unknown', detail };
}

/**
 * The thread to settle, from the item's own read: the "Run thread" it names, else the thread its run record for the
 * current claim recorded, else none. The two disagreeing is ambiguous: settling either could settle the wrong thread.
 */
export function settleThread(read: ItemRead): { thread: string } | { none: true } | { ambiguous: true } {
  const named = (read.item.runThread?.text ?? '').trim();
  const recorded = currentClaim(read)?.record.threadId;
  if (named !== '' && recorded !== undefined && recorded !== named) return { ambiguous: true };
  if (named !== '') return { thread: named };
  if (recorded !== undefined && recorded !== '') return { thread: recorded };
  return { none: true };
}

/**
 * Settle: the merged work of the board's items, one line per item. An item whose run is still open is left to the
 * owner table; a thread is settled only through the keeper turn, read back, and an undone settle leaves the item.
 */
export function* settle(ctx: TickCtx): Generator<Op, SettleResult[], unknown> {
  const results: SettleResult[] = [];
  for (const read of ctx.items) {
    const result = yield* settleOne(ctx, read);
    if (result !== null) results.push(result);
  }
  return results;
}

/** One item's line, or null when it is outside Settle's scope. */
function* settleOne(ctx: TickCtx, read: ItemRead): Generator<Op, SettleResult | null, unknown> {
  const item = read.item;
  const issue = issueName(item);
  if (!inScope(item, ctx.deps.now())) return null;
  // An item with a run still open is left to its run, whatever protects it or hides its comments.
  if (openRun(read) !== null) return skip(issue, 'its run is still open');
  const row = classify(read).row;
  // A takeover or unreadable comments (row 1) is only settled for a closed item whose comments were readable:
  // neither an open item nor an unreadable comment read may lead Settle to stop or settle a live claim.
  if (row === 1 && (!closedOnBoard(item) || read.comments === null)) return null;
  // An unfinished restart (row 3) is the restart's to decide.
  if (row === 3) return null;
  // From here the item is judged by Settle on this tick; no later pass may run its steps again.
  judgedItems(ctx).add(item.id);
  const chosen = yield* threadOf(ctx, read);
  if ('result' in chosen) return chosen.result;
  if (chosen.thread === null) return yield* withoutThread(ctx, read);
  return yield* outcomeOf(ctx, read, chosen.thread);
}

/** The thread of the item, by "Run thread", its record or Repair's search; a result when nothing may be chosen. */
type Chosen = { thread: ThreadShow } | { thread: null } | { result: SettleResult };

/** The thread to settle: the item's own, its current claim's record, or the one exact launch-key match. */
function* threadOf(ctx: TickCtx, read: ItemRead): Generator<Op, Chosen, unknown> {
  const item = read.item;
  const issue = issueName(item);
  const chosen = settleThread(read);
  if ('ambiguous' in chosen) return { result: skip(issue, 'the item names two threads: "Run thread" and its record') };
  const id = 'thread' in chosen ? chosen.thread : yield* searchThread(ctx, read);
  if (id === null) return { thread: null };
  if (typeof id !== 'string') return id;
  const found = yield* readThreadState(ctx, id, `${settleSubject(ctx, item)} thread`);
  if (found.kind === 'unknown') return { result: unknown(issue, found.detail) };
  if (found.kind === 'missing') return { result: skip(issue, `Run thread ${id} is missing`) };
  return { thread: found.thread };
}

/** The exact launch-key search of an empty "Run thread": one id, null when none, or the result that settles nothing. */
function* searchThread(ctx: TickCtx, read: ItemRead): Generator<Op, string | null | { result: SettleResult }, unknown> {
  const issue = issueName(read.item);
  const repo = read.item.content.repository.nameWithOwner;
  const found = yield* launchSearch(ctx, repo, launchKeyOf(read.item), settleSubject(ctx, read.item));
  if (found.kind === 'one') return found.thread;
  if (found.kind === 'none') return null;
  if (found.kind === 'unknown') return { result: unknown(issue, found.detail) };
  return { result: skip(issue, found.detail) };
}

/** The branch's trusted merge, or why nothing may be decided: `unknown` is never read as no merge. */
type Merged = { at: string } | { none: true } | { unknown: true; detail: string };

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

/**
 * The merged pull requests of one branch: GitHub's head filter of the item's repository, and every pull request the
 * thread names, each fetched from the repository its URL names and counted by its head repository; a failed read is
 * `unknown`. A pull request from the item's branch into another repository therefore counts too.
 */
function* mergedPull(ctx: TickCtx, read: ItemRead, thread: ThreadShow, branch: string): Generator<Op, Merged, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const owner = item.content.repository.owner.login;
  const named = threadPulls(thread, repo);
  const found = yield* attempt(`${settleSubject(ctx, item)} pulls`, async () => {
    const listed = await readHeadPulls(ctx.deps.gh, repo, owner, branch);
    const watched: any[] = [];
    for (const pull of named) watched.push(await readPull(ctx.deps.gh, pull.repo, pull.number));
    return [...listed, ...watched].filter((pr: any) => trustedMerge(pr, branch, repo, read.agent));
  });
  if (isFailure(found)) return { unknown: true, detail: found.failed };
  if (found.length === 0) return { none: true };
  return {
    at: found
      .map((pr: any) => String(pr.merged_at))
      .sort()
      .at(-1)!,
  };
}

/** The issue read again, or the failure of the read. */
function* issueState(ctx: TickCtx, read: ItemRead): Generator<Op, IssueState | StoreFailure, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  return yield* attempt(`${settleSubject(ctx, item)} issue`, async () => {
    const r = await ctx.deps.gh([
      'issue',
      'view',
      String(item.content.number),
      '--repo',
      repo,
      '--json',
      'state,stateReason,labels',
    ]);
    const body = decodeJson('gh issue view', r) as any;
    if (typeof body?.state !== 'string') throw new Error('gh issue view: exit 0: no state');
    const labels = Array.isArray(body.labels) ? body.labels.map((label: any) => String(label?.name ?? '')) : [];
    return { state: body.state, stateReason: typeof body.stateReason === 'string' ? body.stateReason : null, labels };
  });
}

/** Whether the issue is closed, from the board read alone; the plan kinds read it again for the close reason. */
function closedOnBoard(item: BoardItem): boolean {
  return item.content.state !== 'OPEN';
}

/** A merge newer than five minutes may not have closed its issue yet; the item waits for the next tick. */
function tooFresh(at: string, now: Date): boolean {
  const merged = Date.parse(at);
  return Number.isFinite(merged) && now.getTime() - merged < MERGED_WAIT_MS;
}

/** Whether the fresh issue read shows `blocked`, whatever its case. */
function issueBlocked(state: IssueState): boolean {
  return state.labels.some((label) => label.toLowerCase() === BLOCKED);
}

/** The merge and the issue decide: settle, wait, a stop then a settle, or nothing. */
function* outcomeOf(ctx: TickCtx, read: ItemRead, thread: ThreadShow): Generator<Op, SettleResult, unknown> {
  const issue = issueName(read.item);
  const branch = (thread.branch ?? '').trim();
  if (branch === '') return skip(issue, 'the thread has no branch');
  const merged = yield* mergedPull(ctx, read, thread, branch);
  if ('unknown' in merged) return unknown(issue, merged.detail);
  if ('none' in merged) return yield* noMerge(ctx, read, thread);
  return yield* withMerge(ctx, read, thread, merged.at);
}

/** A trusted merge: a closed issue settles, a fresh one waits, an earlier open one is stopped and settled. */
function* withMerge(
  ctx: TickCtx,
  read: ItemRead,
  thread: ThreadShow,
  at: string,
): Generator<Op, SettleResult, unknown> {
  const issue = issueName(read.item);
  const state = yield* issueState(ctx, read);
  if (isFailure(state)) return unknown(issue, state.failed);
  if (state.state === 'CLOSED') return yield* settleItem(ctx, read, thread, 'done', 'a trusted merge closed the issue');
  if (tooFresh(at, ctx.deps.now())) return { issue, action: 'wait', detail: 'merged less than five minutes ago' };
  if (!issueBlocked(state)) {
    const stopped = yield* writeStop(ctx, read.item, 'merged without closing its issue', undefined, 'Settle');
    if (stopped === 'refused')
      return { issue, action: 'failed', detail: 'the stop for a merged issue could not be written' };
  }
  return yield* settleItem(ctx, read, thread, 'done', 'merged without closing its issue');
}

/** No trusted merge: a closed item run carries its close reason, and an ordinary closed issue is cancelled. */
function* noMerge(ctx: TickCtx, read: ItemRead, thread: ThreadShow): Generator<Op, SettleResult, unknown> {
  const item = read.item;
  const issue = issueName(item);
  if (isPlanningItem(item) || closedOnBoard(item)) {
    const state = yield* issueState(ctx, read);
    if (isFailure(state)) return unknown(issue, state.failed);
    if (state.state !== 'CLOSED') return { issue, action: 'none' };
    const reason = state.stateReason === null ? '' : ` (${state.stateReason})`;
    return yield* settleItem(ctx, read, thread, 'cancelled', `item run closed without a pull request${reason}`);
  }
  return { issue, action: 'none' };
}

/** An item with no thread at all: a closed one is reported as its close says, an open one has nothing to settle. */
function* withoutThread(ctx: TickCtx, read: ItemRead): Generator<Op, SettleResult, unknown> {
  const item = read.item;
  const issue = issueName(item);
  if (!isPlanningItem(item) && !closedOnBoard(item)) return { issue, action: 'none' };
  const state = yield* issueState(ctx, read);
  if (isFailure(state)) return unknown(issue, state.failed);
  if (state.state !== 'CLOSED') return { issue, action: 'none' };
  const reason = state.stateReason === null ? '' : ` (${state.stateReason})`;
  return { issue, action: 'cancelled', detail: `the item run closed without a thread${reason}` };
}

/** The board's canonical URL, as the run list tags its runs. */
function boardTag(ctx: TickCtx): string {
  return canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
}

/**
 * Settle's work for an item the owner table has just cancelled: the issue, the run's record and the run list read
 * fresh, then the same rules as the phase would have applied had the run ended before this tick began.
 */
export function* settleAfterCancel(
  ctx: TickCtx,
  read: ItemRead,
  runId: string,
): Generator<Op, SettleResult | null, unknown> {
  // Settle's own phase or an earlier settle after a cancel already judged this item in this tick.
  const judged = judgedItems(ctx);
  if (judged.has(read.item.id)) return null;
  judged.add(read.item.id);
  const fresh = yield* attempt(`${settleSubject(ctx, read.item)} after-cancel`, async (io) => {
    const { items } = await rereadIssue(
      ctx.deps.gh,
      read.item.content.repository.nameWithOwner,
      read.item.content.number,
      ctx.board.ref.id,
    );
    const item = items.length === 1 ? items[0]! : null;
    if (item === null) return { item: null, record: null, runs: [] };
    const record = await readRecord(io.store, runId);
    const runs = await io.runs({ workflow: TASK_WORKFLOW, tag: boardTag(ctx), statuses: [] });
    // The classifier's open-run test counts attempt, not issue: the board's other issues' runs would suppress this
    // item's settlement, so only the runs that name this item go in.
    const mine = runs.filter((run) => {
      const named = launchOf(run);
      return (
        named !== null && named.repo === item.content.repository.nameWithOwner && named.issue === item.content.number
      );
    });
    return { item, record, runs: mine };
  });
  if (isFailure(fresh) || fresh.item === null) return null;
  const records = read.records.filter((entry) => entry.runId !== runId);
  if (fresh.record !== null) records.push({ runId, record: fresh.record });
  return yield* settleOne(ctx, { ...read, item: fresh.item, records, runs: fresh.runs });
}

/** Settles one thread with the keeper turn, unless it is already settled; `undone` leaves the item for the next tick. */
function* settleItem(
  ctx: TickCtx,
  read: ItemRead,
  thread: ThreadShow,
  action: 'done' | 'cancelled',
  detail: string,
): Generator<Op, SettleResult, unknown> {
  const issue = issueName(read.item);
  if (thread.settled) return { issue, action: 'already-settled', detail };
  // The write's own fresh check: a board that stopped naming this server after Settle decided settles nothing.
  const ours = yield* attempt(`${settleSubject(ctx, read.item)} ours`, () => stillOurs(ctx.deps, ctx.board.ref.id));
  if (isFailure(ours) || !ours) return skip(issue, 'the board no longer names this server');
  const outcome = yield* organize(ctx, thread.id, 'settle');
  if (isFailure(outcome)) return unknown(issue, outcome.failed);
  if (outcome === 'undone') return skip(issue, 'thread not settled');
  return { issue, action, detail };
}
