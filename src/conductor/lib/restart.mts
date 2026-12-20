import {
  addLabel,
  assignAgent,
  clearField,
  createBranch,
  launchKeyThreads,
  postComment,
  readAllLabels,
  readBack,
  readComments,
  readLabelEvents,
  readRepo,
  remoteHead,
  removeAgent,
  removeLabel,
  rereadIssue,
  setNumber,
  setOption,
  setText,
} from './board.mts';
import { itemKind, itemResume } from './admission.mts';
import { claimedBranches } from './claim.mts';
import { cancelWith } from './cancel.mts';
import { classify, currentClaim, launchOf, openRun } from './classify.mts';
import type {
  BoardItem,
  FieldIds,
  Io,
  IssueComment,
  ItemRead,
  Op,
  RestartInput,
  RestartRead,
  RestartReport,
  RestartRow,
  RunInfo,
  RunRecord,
  StepOutcome,
  Store,
  ThreadShow,
  TickCtx,
} from './conductor.types.mts';
import { judgeEnded, judgedRun } from './ended.mts';
import { threadMissing } from './classify.mts';
import { CommandError } from './github.mts';
import { keeper, keeperFolder, keeperModel, organize } from './keeper.mts';
import { loadTemplates } from './messages.mts';
import { resolveCell } from './models.mts';
import { attempt as attemptOp, isFailure, listRuns, sleep, startRun } from './ops.mts';
import { ensureBlocked, notify, readTakeovers } from './owner.mts';
import { stillOurs } from './preflight.mts';
import { readProjectEntry } from './projects.mts';
import { readInUse } from './ready.mts';
import { attemptOf, issueName, readThreadState } from './repair.mts';
import { readRecord, readRecordRequired, STOP_CODES } from './run-record.mts';
import {
  otherAccountChanged,
  parseWorktrees,
  readChange,
  readPulls,
  restartLabelDecision,
  samePath,
} from './restart-run.mts';
import { boardKey, branchName, canonicalBoard, launchKey, restartKey } from './run-key.mts';
import { TASK_WORKFLOW, threadShow } from './server.mts';
import { exhaustedReason, stopExhausted, writeStop } from './stop.mts';
import { judgeStuck, restartLabelOwned, threadBusy } from './stuck.mts';

export { itemResume };

const BLOCKED = 'blocked';
/** The first line of the agent's restart comment and of its completion comment, as the templates print them. */
const RESTART_HEAD = 'Run restarted by the conductor.';
const RESTART_DONE = 'Run restart complete.';
/** The run statuses that are still open. */
const UNFINISHED = ['running', 'waiting', 'paused'];
/** The store prefix of the tick's own step-14 decisions, keyed by restart comment id. */
const RESTART_STORE = 'project-conductor/restart/';
/** How long step 3 waits for a run or a thread: ten one-minute polls. */
const MAX_POLLS = 10;
const POLL = '1 minute';
/** The launch-key search's page size; an answer this full may hide more matches. */
const SEARCH_LIMIT = 50;
/** The Run phases a restart may resume in. */
const RESUMES = ['plan', 'implement', 'care'];
const NAMES_OTHER_SERVER = 'the board no longer names this server';
/** Why a write is refused: its fresh read shows the change is someone else's. */
const CHANGED = 'the write no longer holds on the fresh read';
/** The first line of a thread titled with a launch key: `<repo>#<n> attempt <n>`. */
const LAUNCH_TITLE = /^(\S+)#(\d+) attempt \d+$/;
/** The items the gate has already judged in this tick, so no later phase repeats its step names. */
const gatedThisTick = new WeakMap<TickCtx, Set<string>>();

/** The set of items this tick's restart gate has judged, created on first use. */
function gatedItems(ctx: TickCtx): Set<string> {
  let items = gatedThisTick.get(ctx);
  if (items === undefined) {
    items = new Set<string>();
    gatedThisTick.set(ctx, items);
  }
  return items;
}

/** The facts one restart carries through its rows: the tick, the item, the attempt, the command and the takeover ids. */
interface Run {
  ctx: TickCtx;
  read: ItemRead;
  attempt: number;
  by: 'gate' | 'owner';
  command: string;
  tag: string;
  /** The takeover comment ids the tick saw before the old run started ending, the only ones the payload passes. */
  snapshot: number[];
  /** The claimed branch the launch may use, when the row's checks already resolved it. */
  branch?: string;
}

// ---- the restart comment and the table ----

function lines(body: string): string[] {
  return body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\r$/, ''));
}

/** The first line of a comment. */
function head(body: string): string {
  return lines(body)[0] ?? '';
}

/** The value of a comment's `Previous thread:` line, or null for `none` and for a line that names nothing. */
function previousOf(body: string): string | null {
  const line = lines(body).find((text) => text.startsWith('Previous thread: '));
  if (line === undefined) return null;
  const value = line.slice('Previous thread: '.length).trim();
  return value === '' || value === 'none' ? null : value;
}

/** The agent's restart comment for `attempt`; a comment whose first two lines name another attempt is no comment. */
export function restartCommentOf(comments: readonly IssueComment[], attempt: number): IssueComment | null {
  const found = comments.find(
    (c) => head(c.body) === RESTART_HEAD && (lines(c.body)[1] ?? '').trim() === `Attempt: ${attempt}`,
  );
  return found ?? null;
}

/** Whether the completion comment for `attempt` is on the issue. */
export function completedRestart(comments: readonly IssueComment[], attempt: number): boolean {
  return comments.some(
    (c) => head(c.body) === RESTART_DONE && (lines(c.body)[1] ?? '').trim() === `Attempt: ${attempt}`,
  );
}

/** The live threads that are replacement candidates for `attempt`: the recorded one and the search's, each once. */
export function replacementCandidates(read: RestartRead): string[] {
  const key = launchKey(read.item.content.repository.nameWithOwner, read.item.content.number, read.attempt);
  const named = read.named;
  const found: string[] = [];
  if (typeof named === 'object' && named !== null && !named.archived && !named.settled && named.title === key) {
    found.push(named.id);
  }
  for (const id of Array.isArray(read.search) ? read.search : []) {
    if (!found.includes(id)) found.push(id);
  }
  return found;
}

/** Why a restart read decides nothing: a failed comment, label event, search or thread read, or null when all are good. */
export function readFailureOf(read: RestartRead): string | null {
  if (read.comments === null) return 'the issue comments could not be read';
  if (read.labelEvents === null) return 'the issue label events could not be read';
  if (!Array.isArray(read.search)) return read.search.unknown;
  return read.named === 'unknown' ? 'the recorded Run thread could not be read' : null;
}

/** Whether an unfinished run of `attempt` exists; only a restart run can carry an attempt above 1. */
function openAttemptRun(read: RestartRead): RunInfo | undefined {
  return read.runs.find((run) => UNFINISHED.includes(run.status) && launchOf(run)?.attempt === read.attempt);
}

/** Whether the item's Attempt is already the restart's: its claim was reset. */
function advanced(read: RestartRead): boolean {
  return (read.item.attempt?.number ?? null) === read.attempt;
}

/**
 * Which row of "Restart" holds for `read`: 1 fresh, 2 an unfinished run of the attempt, 3 more than one replacement,
 * 4 the completion comment, 5 exactly one replacement, 6 no replacement, and `unknown` when a read decided nothing.
 * While the item's Attempt is still `n` - 1 no replacement is looked for, so a written restart comment is row 6.
 */
export function restartRow(read: RestartRead): RestartRow {
  if (readFailureOf(read) !== null) return 'unknown';
  if (openAttemptRun(read)) return 2;
  if (restartCommentOf(read.comments!, read.attempt) === null) return 1;
  const candidates = replacementCandidates(read);
  if (advanced(read) && candidates.length > 1) return 3;
  if (completedRestart(read.comments!, read.attempt)) return 4;
  if (!advanced(read)) return 6;
  return candidates.length === 1 ? 5 : 6;
}

// ---- reading the restart's facts ----

/** The live threads titled with the launch key, or why the search decided nothing. */
function* searchThreads(
  ctx: TickCtx,
  repo: string,
  key: string,
  tag: string,
): Generator<Op, string[] | { unknown: string }, unknown> {
  const entry = yield* attemptOp(`${tag} project`, (io) => readProjectEntry(ctx.deps, io.store, repo));
  if (isFailure(entry)) return { unknown: `the project entry could not be read: ${entry.failed}` };
  if (entry === null) return { unknown: `no verified T3 project for ${repo}: the project phase records it` };
  const found = yield* attemptOp(`${tag} search`, () => launchKeyThreads(ctx.deps.t3, entry, key));
  if (isFailure(found)) return { unknown: `the launch-key search failed: ${found.failed}` };
  return found.length >= SEARCH_LIMIT ? { unknown: `${SEARCH_LIMIT} live threads have the launch key` } : found;
}

/** Whether the claim is already at the attempt, so replacements are looked for. */
function searchesNow(read: ItemRead, attempt: number): boolean {
  return (read.item.attempt?.number ?? null) === attempt;
}

/** One restart attempt's read: the tick's own reads, and the launch-key search when the claim is at the attempt. */
function* restartRead(ctx: TickCtx, read: ItemRead, attempt: number, tag: string): Generator<Op, RestartRead, unknown> {
  const repo = read.item.content.repository.nameWithOwner;
  const key = launchKey(repo, read.item.content.number, attempt);
  const search = searchesNow(read, attempt) ? yield* searchThreads(ctx, repo, key, tag) : [];
  return {
    item: read.item,
    attempt,
    comments: read.comments,
    labelEvents: read.labelEvents,
    runs: read.runs,
    search,
    named: read.thread,
  };
}

/**
 * The restart's reads made again: the item, its comments, its label events and its recorded thread, and the launch-key
 * search only when `search` asks for it. A fresh restart defers that search until its claim is reset.
 */
function* freshRestartRead(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  tag: string,
  search: boolean,
): Generator<Op, RestartRead | { unknown: string }, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const fresh = yield* attemptOp(`${tag} item`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) throw new CommandError(NAMES_OTHER_SERVER);
    const { items } = await rereadIssue(ctx.deps.gh, repo, issue, ctx.board.ref.id);
    if (items.length !== 1) throw new CommandError('the item is not on the board exactly once');
    return items[0]!;
  });
  if (isFailure(fresh)) return { unknown: fresh.failed };
  const readCommentsNow = yield* attemptOp(`${tag} comments`, () => readComments(ctx.deps, repo, issue));
  const events = yield* attemptOp(`${tag} events`, () => readLabelEvents(ctx.deps, repo, issue));
  const key = launchKey(repo, issue, attempt);
  const searchNow = search ? yield* searchThreads(ctx, repo, key, tag) : [];
  const named = yield* namedThread(ctx, fresh, `${tag} thread`);
  const comments =
    isFailure(readCommentsNow) || readCommentsNow === null
      ? null
      : readCommentsNow.filter((comment) => comment.author === read.agent);
  return {
    item: fresh,
    attempt,
    comments,
    labelEvents: isFailure(events) ? null : events,
    runs: read.runs,
    search: searchNow,
    named,
  };
}

/** The thread the item's "Run thread" names, read: a live thread, `archived`, `missing`, `unknown`, or null. */
function* namedThread(ctx: TickCtx, item: BoardItem, tag: string): Generator<Op, RestartRead['named'], unknown> {
  const id = (item.runThread?.text ?? '').trim();
  if (id === '') return null;
  const state = yield* readThreadState(ctx, id, tag);
  if (state.kind === 'live') return state.thread;
  if (state.kind === 'archived') return 'archived';
  return state.kind === 'missing' ? 'missing' : 'unknown';
}

// ---- the items and the writes ----

/** The item's read of this tick, which every step revalidates against. */
function readOf(ctx: TickCtx, item: BoardItem): ItemRead | undefined {
  return ctx.items.find((candidate) => candidate.item.id === item.id);
}

/** The item as the board holds it now; a missing or duplicated item is no item. */
async function freshItem(ctx: TickCtx, read: ItemRead): Promise<BoardItem> {
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) throw new CommandError(NAMES_OTHER_SERVER);
  const item = read.item;
  const { items } = await rereadIssue(
    ctx.deps.gh,
    item.content.repository.nameWithOwner,
    item.content.number,
    ctx.board.ref.id,
  );
  if (items.length !== 1) throw new CommandError('the item is not on the board exactly once');
  return items[0]!;
}

/** The board's field ids, or null when the board read found a gap. */
function fieldIds(ctx: TickCtx): FieldIds | null {
  return 'gap' in ctx.board.fields ? null : ctx.board.fields;
}

/** A guarded write: the fresh item decides, then the write and its read-back, in one step. */
function* guardedWrite(
  ctx: TickCtx,
  read: ItemRead,
  name: string,
  decide: (fresh: BoardItem) => 'write' | 'skip' | 'refuse',
  write: () => Promise<unknown>,
  back: () => Promise<unknown>,
): Generator<Op, StepOutcome, unknown> {
  const value = yield* attemptOp(name, async () => {
    const fresh = await freshItem(ctx, read);
    const decision = decide(fresh);
    if (decision === 'refuse') throw new CommandError(CHANGED);
    if (decision === 'skip') return 'skipped';
    await write();
    await back();
    return 'written';
  });
  return isFailure(value) ? 'failed' : value;
}

/** The item reference every read-back of this item makes. */
function itemRef(ctx: TickCtx, item: BoardItem) {
  return { repo: item.content.repository.nameWithOwner, issue: item.content.number, projectId: ctx.board.ref.id };
}

const assignedTo = (item: BoardItem, agent: string): boolean =>
  item.content.assignees.nodes.some((node) => node.login === agent);

/** The assignees other than the agent, sorted, so two sets compare by identity and not by count. */
const othersOf = (item: BoardItem, agent: string): string[] =>
  item.content.assignees.nodes
    .map((node) => node.login)
    .filter((login) => login !== agent)
    .sort();

/** Whether two assignee sets hold the same identities. */
const sameOthers = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((login, i) => login === b[i]);

/** Whether the item's one-page read shows `blocked`, whatever its case. */
function hasBlocked(item: BoardItem): boolean {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/**
 * Whether the thread works again since the tick read it: a turn runs, a request or background work waits, or the
 * thread's own newest activity is newer than the read's. An empty or archived thread is not working.
 */
async function worksAgain(ctx: TickCtx, read: ItemRead, fresh: BoardItem): Promise<boolean> {
  const id = (fresh.runThread?.text ?? '').trim();
  if (id === '') return false;
  let shown: ThreadShow;
  try {
    shown = await threadShow(ctx.deps.t3, id);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (threadMissing(text, id)) return false;
    throw error;
  }
  if (shown.archived) return false;
  if (threadBusy(shown)) return true;
  const seen = read.thread;
  const before = typeof seen === 'object' && seen !== null ? seen.lastActivityAt : null;
  const after = shown.lastActivityAt;
  return after !== null && (before === null || after > before);
}

/** Whether an ended stopped run may have an automatic restart: the owner's stop and an unreadable one never. */
function stopCodeRefusal(record: RunRecord | null, status: string): string | null {
  if (status !== 'stopped' && record?.outcome !== 'stopped') return null;
  const code = record?.stopCode;
  if (code === 'takeover' || code === 'owner-stop') return 'the owner ended this run';
  if (code === 'before-claim') return 'the run stopped before its claim';
  if (code === undefined || !STOP_CODES.includes(code)) return 'the stop reason is unreadable';
  return null;
}

/** The fresh stop-code refusal of the judged ended run, read from the store; a failed read refuses too. */
async function freshStopRefusal(store: Store, read: ItemRead): Promise<string | null> {
  const judged = judgedRun(read);
  if (judged === null) return null;
  try {
    const record = await readRecordRequired(store, judged.run.id);
    const effective = record ?? judged.record;
    return effective === null ? null : stopCodeRefusal(effective, judged.run.status);
  } catch {
    return 'the stop reason could not be read';
  }
}

/** The gate's fresh stop-code check, its own step, before any automatic restart begins. */
function* gateStopRefusal(read: ItemRead, tag: string): Generator<Op, string | null, unknown> {
  const judged = judgedRun(read);
  if (judged === null) return null;
  const record = yield* attemptOp(`${tag} stop-code`, (io) => readRecordRequired(io.store, judged.run.id));
  if (isFailure(record)) return 'the stop reason could not be read';
  const effective = record ?? judged.record;
  return effective === null ? null : stopCodeRefusal(effective, judged.run.status);
}

/** The claim's facts the gate judged beside Status, the assignees and the stop code, as one comparable text. */
function gateFacts(item: BoardItem): string {
  const open = item.content.blockedBy.nodes.filter((node) => node.state === 'OPEN').map((node) => node.number);
  const key = (item.content.body.split('\n')[0] ?? '').replace(/\r$/, '');
  const thread = (item.runThread?.text ?? '').trim();
  return JSON.stringify([item.isArchived, thread, item.phase?.name ?? null, key, open.sort()]);
}

/** Whether a fact of the claim changed since the board read; a `blocked` another writer added counts too. */
function changedSinceRead(before: BoardItem, fresh: BoardItem): boolean {
  return gateFacts(before) !== gateFacts(fresh) || (hasBlocked(fresh) && !hasBlocked(before));
}

/**
 * The automatic restart's recheck right before its first write: Status, the facts of the board read, the stop code
 * and the thread's own activity. A refusal throws, and nothing is written.
 */
async function checkGateFacts(ctx: TickCtx, io: Io, read: ItemRead, fresh: BoardItem): Promise<void> {
  if (fresh.status?.name !== 'In progress') {
    throw new CommandError(`Status is ${fresh.status?.name ?? 'unset'}, not In progress`);
  }
  if (changedSinceRead(read.item, fresh)) throw new CommandError(CHANGED);
  const refused = await freshStopRefusal(io.store, read);
  if (refused !== null) throw new CommandError(refused);
  if (await worksAgain(ctx, read, fresh)) {
    throw new CommandError('the thread works again, so the restart is not made');
  }
}

/**
 * Step 1: the label `blocked`. An automatic restart first rechecks what it judged, so a claim that changed or a thread
 * that works again is never touched; the label is written once the claim still holds.
 */
function* addBlockedStep(run: Run, by: 'gate' | 'owner'): Generator<Op, string | null, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const value = yield* attemptOp<string | null>(`${tag} step1`, async (io) => {
    const fresh = await freshItem(ctx, read);
    if (!assignedTo(fresh, read.agent) || fresh.content.state !== 'OPEN') throw new CommandError(CHANGED);
    if (by === 'gate') await checkGateFacts(ctx, io, read, fresh);
    await ensureBlocked(ctx.deps, repo);
    await addLabel(ctx.deps, repo, issue, BLOCKED);
    await readBack(ctx.deps.gh, itemRef(ctx, item), hasBlocked, 'blocked');
    return null;
  });
  return isFailure(value) ? value.failed : value;
}

/** Step 2: the agent's restart comment for the attempt, once, naming the old thread and the reason. */
function* restartCommentStep(run: Run, reason: string): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, attempt, tag } = run;
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const previous = (item.runThread?.text ?? '').trim();
  const value = yield* attemptOp<StepOutcome>(`${tag} step2`, async () => {
    const fresh = await freshItem(ctx, read);
    if (!assignedTo(fresh, read.agent)) throw new CommandError(CHANGED);
    const comments = await readComments(ctx.deps, repo, issue);
    if (comments === null) throw new CommandError('the issue comments cannot be read');
    const mine = comments.filter((c) => c.author === read.agent);
    if (restartCommentOf(mine, attempt) !== null) return 'skipped';
    const templates = await loadTemplates(ctx.deps.readFile, ctx.deps.templatesDir);
    await postComment(
      ctx.deps,
      repo,
      issue,
      renderRestartComment(templates['restart-comment'], attempt, previous, reason),
    );
    const after = await readComments(ctx.deps, repo, issue);
    if (
      after === null ||
      restartCommentOf(
        after.filter((c) => c.author === read.agent),
        attempt,
      ) === null
    ) {
      throw new CommandError('the restart comment could not be read back');
    }
    return 'written';
  });
  return isFailure(value) ? 'failed' : value;
}

/** The restart comment's text, from the template, with its three values. */
export function renderRestartComment(template: string, attempt: number, previous: string, reason: string): string {
  return template
    .replaceAll('{{attempt}}', String(attempt))
    .replaceAll('{{previousThread}}', previous === '' ? 'none' : previous)
    .replaceAll('{{reason}}', reason)
    .trimEnd();
}

/** The reason line of the restart comment: the owner's command names itself, an automatic restart names what it found. */
function reasonOf(ctx: TickCtx, read: ItemRead, by: 'gate' | 'owner'): 'owner' | 'dead' | 'stuck' | 'error' {
  if (by === 'owner') return 'owner';
  const thread = read.thread;
  if (thread === 'missing' || thread === 'archived') return 'dead';
  if (judgeStuck(read, ctx.deps.now()) !== 'dead') return 'dead';
  return typeof thread === 'object' && thread !== null && thread.newestTurn === 'failed' ? 'error' : 'stuck';
}

/** Step 4: the agent removed from the assignees, unless the owner added another assignee meanwhile. */
function* unassignStep(run: Run): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const before = othersOf(item, read.agent);
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step4`,
    (fresh) => {
      if (!assignedTo(fresh, read.agent)) return 'skip';
      return sameOthers(othersOf(fresh, read.agent), before) ? 'write' : 'refuse';
    },
    () => removeAgent(ctx.deps.gh, repo, issue, read.agent),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => !assignedTo(shown, read.agent), 'assignee'),
  );
}

/** Step 5: "Run thread" cleared, once it still holds the value the restart read. */
function* clearThreadStep(run: Run): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  const seen = item.runThread?.text ?? '';
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step5`,
    (fresh) => {
      const now = fresh.runThread?.text ?? '';
      if (now === '') return 'skip';
      return now === seen ? 'write' : 'refuse';
    },
    () => clearField(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.runThread),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => (shown.runThread?.text ?? '') === '', 'run-thread'),
  );
}

/** Step 6: Attempt set to `attempt`. */
function* setAttemptStep(run: Run): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, attempt, tag } = run;
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  const before = item.attempt?.number ?? null;
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step6`,
    (fresh) => {
      const now = fresh.attempt?.number ?? null;
      if (now === attempt) return 'skip';
      return now === before ? 'write' : 'refuse';
    },
    () => setNumber(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.attempt, attempt),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => shown.attempt?.number === attempt, 'attempt'),
  );
}

/** Step 7: Run phase kept, set to plan only when it is empty, and never overwritten once it changed. */
function* keepPhaseStep(run: Run): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  const before = item.runPhase?.name ?? null;
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step7`,
    (fresh) => {
      const now = fresh.runPhase?.name ?? null;
      // An empty phase was written as plan; a phase the owner cleared since the read is never replaced.
      if (now === null) return before === null ? 'write' : 'refuse';
      return now === before ? 'skip' : 'refuse';
    },
    () => setOption(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.runPhase, ids.plan),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => shown.runPhase?.name === 'plan', 'run-phase'),
  );
}

/** Step 8: Status "In progress", never overwriting a Status the owner moved elsewhere. */
function* setStatusStep(run: Run): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  const before = item.status?.name ?? null;
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step8`,
    (fresh) => {
      const now = fresh.status?.name ?? null;
      if (now === 'In progress') return 'skip';
      return now === before ? 'write' : 'refuse';
    },
    () => setOption(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.status, ids.inProgress),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => shown.status?.name === 'In progress', 'status'),
  );
}

/** Step 9: the agent assigned again, unless the owner assigned someone else meanwhile. */
function* assignStep(run: Run): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const before = othersOf(item, read.agent);
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step9`,
    (fresh) => {
      if (assignedTo(fresh, read.agent)) return 'skip';
      return sameOthers(othersOf(fresh, read.agent), before) ? 'write' : 'refuse';
    },
    () => assignAgent(ctx.deps.gh, repo, issue, read.agent),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => assignedTo(shown, read.agent), 'assignee'),
  );
}

/** The item's repository as `createBranch` needs it: its spelled name, the issue id and the default branch. */
async function repoFacts(
  ctx: TickCtx,
  item: BoardItem,
): Promise<{ repo: string; issueId: string; defaultBranch: string } | null> {
  const read = await readRepo(ctx.deps.gh, item.content.repository.nameWithOwner);
  if ('unreadable' in read || read.defaultBranch === null) return null;
  return { repo: read.nameWithOwner, issueId: item.content.id, defaultBranch: read.defaultBranch };
}

/** The claimed branch of the item, or why no restart may use one. */
function* claimedBranch(
  ctx: TickCtx,
  read: ItemRead,
  tag: string,
): Generator<Op, { branch: string } | { reason: string }, unknown> {
  const item = read.item;
  const branches = claimedBranches(item, item.content.repository.nameWithOwner, true);
  if (branches === 'ambiguous') return { reason: 'the claimed branch is ambiguous' };
  if (branches.length > 1) return { reason: `several linked branches: ${branches.join(' ')}` };
  if (branches.length === 1) return { branch: branches[0]! };
  // In implement and care a missing claimed branch stops the restart; plan (and an empty phase, which plan recovers)
  // may name a fresh branch.
  if ((item.runPhase?.name ?? 'plan') !== 'plan') return { reason: 'the item has no claimed branch to restart' };
  const name = branchName({
    number: item.content.number,
    title: item.content.title,
    phase: item.phase?.name ?? null,
    body: item.content.body,
  });
  if (name === null) return { reason: `no branch type for Phase ${item.phase?.name ?? 'unset'}` };
  const facts = yield* attemptOp(`${tag} branch-repo`, () => repoFacts(ctx, item));
  return isFailure(facts) || facts === null ? { reason: 'the repository cannot be read' } : { branch: name };
}

/**
 * Step 10: the branch kept, or linked as the claim links one when there was none; a branch the restart verified and
 * another writer removed is never recreated, and another branch is never replaced.
 */
function* branchStep(run: Run, branch: string, hadClaim: boolean): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const facts = yield* attemptOp(`${tag} step10 repo`, () => repoFacts(ctx, item));
  if (isFailure(facts) || facts === null) return 'failed';
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step10`,
    (fresh) => {
      // The claimed branch is the one linked branch, or the head of the same-repository closing pull request.
      const names = claimedBranches(fresh, fresh.content.repository.nameWithOwner, true);
      if (names === 'ambiguous' || names.length > 1) return 'refuse';
      if (names.length === 1) return names[0] === branch ? 'skip' : 'refuse';
      return hadClaim ? 'refuse' : 'write';
    },
    () => createBranch(ctx.deps.gh, { ...facts, branch }),
    () =>
      readBack(
        ctx.deps.gh,
        itemRef(ctx, item),
        (shown) => shown.content.linkedBranches.nodes.some((node) => node.ref?.name === branch),
        'branch',
      ),
  );
}

// ---- step 3: the old run and its thread ----

/** Whether the old thread's title is a launch key of this issue; a foreign thread is never stopped or archived. */
function launchTitleOf(title: string, item: BoardItem): boolean {
  const m = LAUNCH_TITLE.exec(title);
  return m !== null && m[1] === item.content.repository.nameWithOwner && Number(m[2]) === item.content.number;
}

/** What step 3 came to: the old thread and the worktree it found, or why the restart stops there. */
type OldStop = { ok: true; previous: string | null; worktree: string | null } | { ok: false; reason: string };

/** The worktree the branch has checked out, from the old thread's own path or from git; null when it has none. */
function* findWorktree(
  ctx: TickCtx,
  read: ItemRead,
  branch: string,
  thread: ThreadShow | null,
  tag: string,
): Generator<Op, string | null, unknown> {
  const shown = thread?.worktreePath ?? null;
  if (shown !== null && shown !== '') return shown;
  const repo = read.item.content.repository.nameWithOwner;
  const entry = yield* attemptOp(`${tag} worktree-project`, (io) => readProjectEntry(ctx.deps, io.store, repo));
  if (isFailure(entry) || entry === null) return null;
  const listed = yield* attemptOp(`${tag} worktrees`, () =>
    ctx.deps.git(['-C', entry, 'worktree', 'list', '--porcelain']),
  );
  if (isFailure(listed) || listed.code !== 0) return null;
  return parseWorktrees(listed.stdout).find((tree) => tree.branch === branch && tree.path !== entry)?.path ?? null;
}

/** Whether the cancelled run is still the unfinished run of this item, on a board that still names this server. */
async function oldRunHolds(ctx: TickCtx, io: Io, runId: string): Promise<boolean> {
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return false;
  const runs = await io.runs({ workflow: TASK_WORKFLOW, statuses: [] });
  return runs.some((run) => run.id === runId && UNFINISHED.includes(run.status));
}

/** What one poll of a thread's state came to: not running, still running, or a state this tick could not read. */
type Quiet = 'quiet' | 'running' | 'unknown';

/** Polls the thread once a minute until it no longer reports `running`, within `minutes`, answering the minutes used. */
function* waitNotRunning(
  ctx: TickCtx,
  threadId: string,
  tag: string,
  minutes: number,
): Generator<Op, { state: Quiet; used: number }, unknown> {
  for (let i = 0; i <= minutes; i++) {
    const shown = yield* attemptOp(`${tag}-${i}`, () => threadShow(ctx.deps.t3, threadId));
    if (isFailure(shown)) return { state: 'unknown', used: i };
    if (shown.status !== 'running') return { state: 'quiet', used: i };
    if (i < minutes) yield* sleep({ name: `${tag}-sleep-${i}`, duration: POLL });
  }
  return { state: 'running', used: minutes };
}

/** The keeper turn that interrupts one still-running thread; false when the turn could not make it. */
function* interruptThread(ctx: TickCtx, threadId: string, tag: string): Generator<Op, boolean, unknown> {
  const folder = yield* keeperFolder(ctx, `${tag} keeper`);
  if (isFailure(folder) || 'gap' in folder) return false;
  const model = yield* keeperModel(ctx, `${tag} model`);
  if (isFailure(model) || 'gap' in model) return false;
  const outcome = yield* keeper(`${tag} turn`, {
    project: folder.folder,
    model: model.engine,
    call: { tool: 't3_thread_interrupt', threadId },
  });
  return outcome.outcome === 'done';
}

/** The statuses of a run that has ended. */
const ENDED_STATUSES = ['completed', 'stopped', 'skipped', 'cancelled'];

/** Polls the run list once a minute until `runId` has ended, within `minutes`, answering the minutes it used. */
function* pollEnd(
  runId: string,
  tag: string,
  minutes: number,
): Generator<Op, { ended: boolean; used: number }, unknown> {
  for (let minute = 0; minute <= minutes; minute++) {
    const runs = yield* listRuns(`${tag} wait-runs-${minute}`, { workflow: TASK_WORKFLOW, statuses: [] });
    if (Array.isArray(runs) && runs.some((run) => run.id === runId && ENDED_STATUSES.includes(run.status))) {
      return { ended: true, used: minute };
    }
    if (minute < minutes) yield* sleep({ name: `${tag} wait-sleep-${minute}`, duration: POLL });
  }
  return { ended: false, used: minutes };
}

/** The old run cancelled with purpose `restart`, then waited for within `budget`; `used` is its share of the deadline. */
function* endOldRun(
  ctx: TickCtx,
  read: ItemRead,
  tag: string,
  budget: number,
): Generator<Op, { cancelled: boolean; ended: boolean; used: number }, unknown> {
  const open = openRun(read);
  if (open === null) return { cancelled: false, ended: true, used: 0 };
  const cancelled = yield* cancelWith(`${tag} cancel`, open.id, 'restart', ctx.deps.nonce, (io) =>
    oldRunHolds(ctx, io, open.id),
  );
  if (!cancelled) return { cancelled: false, ended: false, used: 0 };
  const waited = yield* pollEnd(open.id, `${tag} wait`, budget);
  return { cancelled: true, ended: waited.ended, used: waited.used };
}

/** What the old thread's read came to: the live thread, null when it is already gone, or why the restart stops. */
type OldRead = { ok: true; live: ThreadShow | null } | { ok: false; reason: string };

/** The old thread, read and checked: only a thread titled with a launch key of this issue is ever stopped. */
function* readOldThread(ctx: TickCtx, read: ItemRead, previous: string, tag: string): Generator<Op, OldRead, unknown> {
  if (previous === '') return { ok: true, live: null };
  const old = yield* readThreadState(ctx, previous, `${tag} old-thread`);
  if (old.kind === 'unknown') {
    return { ok: false, reason: `the old thread ${previous} could not be read: ${old.detail}` };
  }
  if (old.kind !== 'live') return { ok: true, live: null };
  if (!launchTitleOf(old.thread.title, read.item)) {
    return {
      ok: false,
      reason: `Run thread ${previous} is titled ${old.thread.title}, not a launch key of this issue`,
    };
  }
  return { ok: true, live: old.thread };
}

/** One wait of step 3's deadline: quiet, still running, or unreadable, each answered with the reason it stops. */
function* settleThread(
  ctx: TickCtx,
  previous: string,
  tag: string,
  phase: string,
  budget: number,
): Generator<Op, { ok: true } | { ok: false; reason: string }, unknown> {
  const waited = yield* waitNotRunning(ctx, previous, `${tag} ${phase}`, budget);
  if (waited.state === 'quiet') return { ok: true };
  if (waited.state === 'unknown') {
    return { ok: false, reason: `the old thread ${previous} could not be read while it stopped` };
  }
  return {
    ok: false,
    reason: `the old thread ${previous} is still running${phase === 'after' ? ' after the interrupt' : ''}`,
  };
}

/**
 * The wait of step 3 for a thread that still runs: a thread no unfinished run owns and this step cancelled none is
 * interrupted at once, then waited for; every other one is waited for and never interrupted.
 */
function* quietOldThread(
  ctx: TickCtx,
  read: ItemRead,
  previous: string,
  cancelled: boolean,
  wasRunning: boolean,
  tag: string,
  budget: number,
): Generator<Op, { ok: true } | { ok: false; reason: string }, unknown> {
  // A cancelled run may leave a turn behind, so its thread is checked again even when the earlier read was quiet.
  if (!wasRunning && !cancelled) return { ok: true };
  if (cancelled || openRun(read) !== null) return yield* settleThread(ctx, previous, tag, 'poll', budget);
  if (!(yield* interruptThread(ctx, previous, `${tag} interrupt`))) {
    return { ok: false, reason: `the old thread ${previous} could not be interrupted` };
  }
  return yield* settleThread(ctx, previous, tag, 'after', budget);
}

/**
 * Step 3: the old run ended first, whatever its thread's state, then its thread stopped and archived and its worktree
 * found. A thread still running with no unfinished run to end it and none cancelled here is interrupted first.
 */
function* oldThreadStep(run: Run, comment: IssueComment | null, branch: string): Generator<Op, OldStop, unknown> {
  const { ctx, read, tag } = run;
  const previous = comment === null ? (read.item.runThread?.text ?? '').trim() : (previousOf(comment.body) ?? '');
  const old = yield* readOldThread(ctx, read, previous, tag);
  if (!old.ok) return old;
  const worktree = yield* findWorktree(ctx, read, branch, old.live, tag);
  const ended = yield* endOldRun(ctx, read, tag, MAX_POLLS);
  if (!ended.ended) return { ok: false, reason: `the old run did not end within ${MAX_POLLS} minutes` };
  if (old.live === null) return { ok: true, previous: previous === '' ? null : previous, worktree };
  const wasRunning = old.live.status === 'running' || old.live.activeRunId !== null;
  const quiet = yield* quietOldThread(ctx, read, previous, ended.cancelled, wasRunning, tag, MAX_POLLS - ended.used);
  if (!quiet.ok) return quiet;
  const archived = yield* organize(ctx, previous, 'archive');
  if (isFailure(archived)) return { ok: false, reason: `the old thread could not be archived: ${archived.failed}` };
  if (archived === 'undone') return { ok: false, reason: `the old thread ${previous} could not be archived` };
  return { ok: true, previous, worktree };
}

/** Why the worktree does not hold the branch's remote head, with the owner's command for it, or null when it does. */
async function headRefusal(ctx: TickCtx, repo: string, branch: string, worktree: string): Promise<string | null> {
  const remote = await remoteHead(ctx.deps.gh, repo, branch);
  if (remote === null) return `the branch ${branch} has no remote head`;
  const head = await ctx.deps.git(['-C', worktree, 'rev-parse', 'HEAD']);
  if (head.code !== 0) return `the HEAD of the worktree ${worktree} could not be read`;
  if (head.stdout.trim() === remote) return null;
  const holds = await ctx.deps.git(['-C', worktree, 'merge-base', '--is-ancestor', remote, 'HEAD']);
  // The restart run launches only at the remote head, so commits of its own are pushed first.
  return holds.code === 0
    ? `the worktree ${worktree} holds commits that are not pushed: git -C ${worktree} push origin ${branch}`
    : `the worktree ${worktree} does not hold the remote head: git -C ${worktree} pull --ff-only origin ${branch}`;
}

/**
 * Step 3's end, before the claim reset: the old worktree is outside the main checkout, clean and, in implement and care,
 * at the branch's remote head. A resume of a claim already at the attempt leaves this to the restart run's proof.
 */
function* worktreeRefusal(run: Run, branch: string, worktree: string | null): Generator<Op, string | null, unknown> {
  const { ctx, read, attempt, tag } = run;
  if (worktree === null || searchesNow(read, attempt)) return null;
  const repo = read.item.content.repository.nameWithOwner;
  const phase = read.item.runPhase?.name ?? 'plan';
  const value = yield* attemptOp(`${tag} worktree-state`, async (io) => {
    const project = await readProjectEntry(ctx.deps, io.store, repo);
    if (project !== null && samePath(worktree, project)) return `the worktree ${worktree} is the main checkout`;
    const status = await ctx.deps.git(['-C', worktree, 'status', '--porcelain']);
    if (status.code !== 0) return `the status of the worktree ${worktree} could not be read`;
    if (status.stdout.trim() !== '') return `the worktree ${worktree} has uncommitted changes`;
    return phase === 'plan' ? null : headRefusal(ctx, repo, branch, worktree);
  });
  return isFailure(value) ? `the worktree ${worktree} could not be checked: ${value.failed}` : value;
}

/** Whether a takeover the tick did not see before appeared, by its comments or by the old run's own owner marks. */
function* competingTakeover(
  run: Run,
  oldRunId: string | null,
  markBefore: boolean,
): Generator<Op, string | null, unknown> {
  const { ctx, read, attempt, snapshot, tag } = run;
  const repo = read.item.content.repository.nameWithOwner;
  const issue = itemIssue(read.item);
  const value = yield* attemptOp(`${tag} takeovers`, async (io) => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return NAMES_OTHER_SERVER;
    const comments = await readComments(ctx.deps, repo, issue);
    if (comments === null) return 'the issue comments could not be read before the claim reset';
    const seen = readTakeovers(comments.filter((c) => c.author === read.agent));
    // A takeover of the attempt being restarted or of the claim it replaces is the owner's competing decision.
    const competing = [attempt, attempt - 1];
    if (seen.some((t) => competing.includes(t.attempt) && !snapshot.includes(t.id))) {
      return 'a takeover record for this claim appeared after the restart began';
    }
    if (oldRunId === null) return null;
    const record = await readRecord(io.store, oldRunId);
    return record !== null && (record.ownerCancel === true || record.takeover === true) && !markBefore
      ? 'the owner took the old run over after the restart began'
      : null;
  });
  return isFailure(value) ? value.failed : value;
}

/** The item's issue number. */
function itemIssue(item: BoardItem): number {
  return item.content.number;
}

/** The record of the run that is being ended, or null when the item holds no such record. */
function recordOfRun(read: ItemRead, runId: string): RunRecord | null {
  return read.records.find((entry) => entry.runId === runId)?.record ?? null;
}

/** Steps 4 to 10, each skipped when its state already holds; `includeUnassign` is false once Attempt is `n`. */
function* resetSteps(
  run: Run,
  branch: string,
  includeUnassign: boolean,
  hadClaim: boolean,
): Generator<Op, StepOutcome, unknown> {
  const steps: (() => Generator<Op, StepOutcome, unknown>)[] = [];
  if (includeUnassign) steps.push(() => unassignStep(run));
  steps.push(
    () => clearThreadStep(run),
    () => setAttemptStep(run),
    () => keepPhaseStep(run),
    () => setStatusStep(run),
    () => assignStep(run),
    () => branchStep(run, branch, hadClaim),
  );
  for (const step of steps) {
    const outcome = yield* step();
    if (outcome === 'failed') return 'failed';
  }
  return 'written';
}

// ---- admission, the gap and the report ----

/** The slot count of the restart, leaving out the item and its old run: `ok`, `full`, or `unknown` on a failed read. */
function* admission(run: Run): Generator<Op, 'ok' | 'full' | 'unknown', unknown> {
  const { ctx, read, tag } = run;
  const open = openRun(read);
  const board = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  const value = yield* attemptOp(`${tag} admission`, async (io) => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return 'unknown';
    const used = await readInUse(ctx.deps, io, board, [], { item: read.item.id, runId: open?.id });
    return used < (ctx.settings.maxParallel ?? 1) ? 'ok' : 'full';
  });
  return isFailure(value) ? 'unknown' : value;
}

/** Why no restart at all may begin: the keeper folder or `model.switch` is missing. */
function* availabilityGap(ctx: TickCtx, tag: string): Generator<Op, string | null, unknown> {
  const subject = `${tag} gap ${boardKey(ctx.board.ref.url)}`;
  const folder = yield* keeperFolder(ctx, subject);
  if (isFailure(folder)) return `the keeper folder could not be checked: ${folder.failed}`;
  if ('gap' in folder) return 'no keeper project: install --project <folder>';
  const model = yield* keeperModel(ctx, subject);
  if (isFailure(model)) return `model.switch could not be resolved: ${model.failed}`;
  if ('gap' in model) return 'no switch model: name model.switch in the board readme block';
  return null;
}

/** Why a restart that may launch may not: the model of its resume phase does not resolve. */
function* resumeModelGap(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, string | null, unknown> {
  const phase = read.item.runPhase?.name ?? '';
  const role = phase === 'implement' || phase === 'care' ? 'implement' : 'plan';
  const resolved = yield* attemptOp(`${tag} resume-model`, () =>
    resolveCell(role, ctx.settings.model[role], ctx.deps.readFile, ctx.deps.t3Home),
  );
  if (isFailure(resolved)) return `the ${role} model could not be resolved: ${resolved.failed}`;
  return resolved.ok ? null : `${role} model: ${resolved.gap}`;
}

/** The launch-only checks of a restart that may launch: the remote head, the pull request and the change folder. */
function* launchOnlyGap(
  ctx: TickCtx,
  read: ItemRead,
  branch: string,
  tag: string,
): Generator<Op, string | null, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const phase = item.runPhase?.name ?? 'plan';
  if (phase === 'plan') return null;
  const head = yield* attemptOp(`${tag} launch-head`, () => remoteHead(ctx.deps.gh, repo, branch));
  if (isFailure(head)) return `the remote head of ${branch} could not be read: ${head.failed}`;
  if (head === null) return `the branch ${branch} has no remote head`;
  const facts = yield* attemptOp(`${tag} launch-repo`, () => repoFacts(ctx, item));
  if (isFailure(facts) || facts === null) return 'the repository cannot be read';
  const pulls = yield* attemptOp(`${tag} launch-pulls`, () => readPulls(ctx.deps, repo, branch));
  if (isFailure(pulls)) return `the pull requests of ${branch} could not be read: ${pulls.failed}`;
  if (pulls.total > 0 && pulls.open === 0) return `the branch ${branch} has no open pull request`;
  if (phase === 'care' && pulls.open === 0) return 'Run phase is care and the branch has no open pull request';
  const change = yield* attemptOp(`${tag} launch-change`, () => readChange(ctx.deps, facts, head));
  if (isFailure(change)) return `the change folder of ${branch} could not be read: ${change.failed}`;
  return change.ok ? null : change.reason;
}

/** The owner's command that makes this restart again. */
export function restartCommand(ctx: TickCtx, item: BoardItem, attempt: number): string {
  const board = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  return `cli.mjs restart --board ${board} ${issueName(item)} attempt ${attempt}`;
}

/** One report, recorded for the status and the result; `extra` adds the thread and run it names. */
function reportOf(
  ctx: TickCtx,
  item: BoardItem,
  attempt: number,
  command: string,
  outcome: RestartReport['outcome'],
  reason?: string,
  extra: { thread?: string; runId?: string; comment?: number; previousThread?: string } = {},
): RestartReport {
  const report: RestartReport = { issue: issueName(item), attempt, outcome, command, ...extra };
  if (reason !== undefined) report.reason = reason;
  ctx.reports?.push(report);
  return report;
}

/** A line for the tick's result. */
function note(ctx: TickCtx, text: string): void {
  ctx.notes?.push(text);
}

/** The run id a notice is keyed by: the restart's own run, the old one, the claim's record or a stable item key. */
function noticeRunId(read: ItemRead, report: RestartReport): string {
  return report.runId ?? openRun(read)?.id ?? currentClaim(read)?.runId ?? `restart-${report.issue}-${report.attempt}`;
}

/** The board thread's notice of one restart: `restart` when it went on, `failed-restart` when it did not. */
function* restartNotice(ctx: TickCtx, read: ItemRead, report: RestartReport): Generator<Op, void, unknown> {
  const sent = report.outcome === 'restarted' || report.outcome === 'finished';
  if (!sent && report.outcome !== 'stopped' && report.outcome !== 'no-slot' && report.outcome !== 'reported') return;
  const reason = sent ? 'restart' : 'failed-restart';
  const values = {
    repo: read.item.content.repository.nameWithOwner,
    issue: String(read.item.content.number),
    attempt: String(report.attempt),
    need: sent ? 'nothing, the restart went on' : report.command,
    textQuoted: report.reason ?? report.outcome,
  };
  yield* attemptOp(`restart notice ${report.issue} ${report.attempt} ${boardKey(ctx.board.ref.url)}`, (io) =>
    notify(ctx.deps, io.store, ctx.board.ref.url, noticeRunId(read, report), reason, values),
  );
}

// ---- the writes of rows 4 and 5, and the launch ----

/** Whether a thread the item records is live now: a failed read that is not T3's "not found" throws. */
async function threadLive(ctx: TickCtx, id: string): Promise<boolean> {
  try {
    const shown = await threadShow(ctx.deps.t3, id);
    return !shown.archived;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (threadMissing(text, id)) return false;
    throw new CommandError(`the recorded thread ${id} could not be read`);
  }
}

/**
 * The "Run thread" write of a reused replacement, guarded by a fresh read of the item and of the thread it records: a
 * live thread another writer recorded since the discovery is never overwritten.
 */
function* writeThreadStep(run: Run, thread: string): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, tag } = run;
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  const value = yield* attemptOp<StepOutcome>(`${tag} run-thread`, async () => {
    const fresh = await freshItem(ctx, read);
    const now = (fresh.runThread?.text ?? '').trim();
    if (now === thread) return 'skipped';
    if (now !== '' && (await threadLive(ctx, now))) throw new CommandError(CHANGED);
    await setText(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.runThread, thread);
    await readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => (shown.runThread?.text ?? '') === thread, 'run-thread');
    return 'written';
  });
  return isFailure(value) ? 'failed' : value;
}

/**
 * The completion comment of step 13, once per attempt: the claim, the recorded thread and the comments are read again
 * in its own step, so a completed restart, a changed claim or a missing restart comment writes nothing.
 */
function* completionStep(run: Run, thread: string): Generator<Op, StepOutcome, unknown> {
  const { ctx, read, attempt, tag } = run;
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const value = yield* attemptOp(`${tag} step13`, async () => {
    const fresh = await freshItem(ctx, read);
    if (fresh.attempt?.number !== attempt) throw new CommandError('Attempt is not the restart’s on the fresh read');
    if ((fresh.runThread?.text ?? '') !== thread) throw new CommandError(CHANGED);
    const comments = await readComments(ctx.deps, repo, issue);
    if (comments === null) throw new CommandError('the issue comments cannot be read');
    const mine = comments.filter((comment) => comment.author === read.agent);
    if (completedRestart(mine, attempt)) return 'skipped';
    if (restartCommentOf(mine, attempt) === null) {
      throw new CommandError('the restart comment is not on the issue');
    }
    const templates = await loadTemplates(ctx.deps.readFile, ctx.deps.templatesDir);
    const text = templates['restart-done']
      .replaceAll('{{attempt}}', String(attempt))
      .replaceAll('{{threadId}}', thread)
      .trimEnd();
    await postComment(ctx.deps, repo, issue, text);
    const after = await readComments(ctx.deps, repo, issue);
    if (
      after === null ||
      !completedRestart(
        after.filter((comment) => comment.author === read.agent),
        attempt,
      )
    ) {
      throw new CommandError('the completion comment could not be read back');
    }
    return 'written';
  });
  return isFailure(value) ? 'failed' : value;
}

/** The step-14 decision recorded in `restart/<restart comment id>`, and its removal when it says so. */
function* recordDecision(
  ctx: TickCtx,
  item: BoardItem,
  commentId: number,
  decision: 'removed' | 'kept',
): Generator<Op, 'removed' | 'kept', unknown> {
  const value = yield* attemptOp(
    `restart label record ${issueName(item)} ${commentId} ${boardKey(ctx.board.ref.url)}`,
    (io) => io.store.put(`${RESTART_STORE}${commentId}`, decision),
  );
  return isFailure(value) ? 'kept' : decision;
}

/**
 * Step 14 by the tick: `blocked` removed only when no account other than the agent touched it after the restart
 * comment and no newer stop or unanswered question keeps it. The decision, the removal and the read that admits it are
 * one step, so no fact can change between them; the decision is recorded by the very comment's id.
 */
export function* labelDecision(
  ctx: TickCtx,
  item: BoardItem,
  commentId: number,
): Generator<Op, 'removed' | 'kept', unknown> {
  const read = readOf(ctx, item);
  if (read === undefined) return 'kept';
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const tag = `restart label ${issueName(item)} ${commentId} ${boardKey(ctx.board.ref.url)}`;
  const value = yield* attemptOp(`${tag} label`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return 'kept';
    // The comments come first, so the label's ownership is judged on the comment the removal belongs to.
    const comments = await readComments(ctx.deps, repo, issue);
    const comment = comments?.find((c) => c.id === commentId);
    if (comment === undefined) return 'kept';
    const [labels, events] = await Promise.all([
      readAllLabels(ctx.deps.gh, repo, issue),
      readLabelEvents(ctx.deps, repo, issue),
    ]);
    if (restartLabelDecision({ comments, labels, events }, comment, read.agent) !== 'remove') return 'kept';
    // The label and its events are read once more immediately before the removal: a change since the decision keeps it.
    const [labelsNow, eventsNow] = await Promise.all([
      readAllLabels(ctx.deps.gh, repo, issue),
      readLabelEvents(ctx.deps, repo, issue),
    ]);
    if (labelsNow === null || !labelsNow.includes(BLOCKED)) return 'kept';
    if (otherAccountChanged(eventsNow, read.agent, comment.createdAt)) return 'kept';
    try {
      await removeLabel(ctx.deps, repo, issue, BLOCKED);
      return 'removed';
    } catch {
      return 'kept';
    }
  });
  return yield* recordDecision(ctx, item, commentId, isFailure(value) ? 'kept' : value);
}

/** The remaining claim-reset steps of a reuse, each skipped when its state already holds. */
function* reuseSteps(run: Run): Generator<Op, StepOutcome, unknown> {
  const steps = [setAttemptStep, keepPhaseStep, setStatusStep, assignStep] as const;
  for (const step of steps) {
    if ((yield* step(run)) === 'failed') return 'failed';
  }
  return 'written';
}

/** The replacement thread recorded and the restart finished: the claim, "Run thread", the comment and the decision. */
function* reuseRow(run: Run, comment: IssueComment, thread: string): Generator<Op, RestartReport, unknown> {
  const { ctx, read, attempt, command } = run;
  if ((yield* reuseSteps(run)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'a restart write was refused', { thread });
  }
  if ((yield* writeThreadStep(run, thread)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'Run thread could not be written', { thread });
  }
  if ((yield* completionStep(run, thread)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the completion comment could not be posted', {
      thread,
    });
  }
  const decision = yield* labelDecision(ctx, read.item, comment.id);
  return reportOf(ctx, read.item, attempt, command, 'finished', `the label ${decision}`, {
    thread,
    comment: comment.id,
  });
}

/** Row 4: only "finish" — the label decision when the recorded replacement is live and the label is still set. */
function* finishRow(run: Run, built: RestartRead): Generator<Op, RestartReport, unknown> {
  const { ctx, read, attempt, command } = run;
  const item = read.item;
  const comment = restartCommentOf(built.comments ?? [], attempt);
  const named = built.named;
  const key = launchKey(item.content.repository.nameWithOwner, item.content.number, attempt);
  const live = typeof named === 'object' && named !== null && !named.archived && !named.settled && named.title === key;
  if (comment === null || !live || (item.runThread?.text ?? '') !== named.id) {
    return reportOf(ctx, item, attempt, command, 'already', `attempt ${attempt} was already restarted`);
  }
  if (!hasBlocked(item)) return reportOf(ctx, item, attempt, command, 'already', 'the restart is finished');
  const decision = yield* labelDecision(ctx, item, comment.id);
  return reportOf(ctx, item, attempt, command, 'finished', `the label ${decision}`, {
    thread: named.id,
    comment: comment.id,
  });
}

/** The restart run's key: the comment's restart key with the next try. */
function nextTry(read: Pick<RestartRead, 'item' | 'runs'>, commentId: number, attempt: number): number {
  const repo = read.item.content.repository.nameWithOwner;
  const base = `${launchKey(repo, read.item.content.number, attempt)} restart ${commentId} try `;
  return read.runs.filter((run) => run.key.startsWith(base)).length + 1;
}

/** The restart run's payload: the resume phase, the restart comment, the worktree and the snapshot's takeovers. */
function restartPayload(
  ctx: TickCtx,
  read: RestartRead,
  commentId: number,
  branch: string,
  worktree: string | null,
  project: string,
  snapshot: number[],
): RestartInput {
  const item = read.item;
  const resume = itemKind(item) !== null ? 'plan' : (item.runPhase?.name ?? 'plan');
  const payload: RestartInput = {
    board: canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url,
    repo: item.content.repository.nameWithOwner,
    issue: item.content.number,
    attempt: read.attempt,
    project,
    resume: resume as RestartInput['resume'],
    restart: commentId,
    branch,
    admittedBy: ctx.runId,
  };
  if (worktree !== null) payload.worktree = worktree;
  if (snapshot.length > 0) payload.takeoversSeen = snapshot;
  return payload;
}

/** Step 11: the restart run started under the comment's next try, with the resume phase and the worktree found. */
function* launch(
  run: Run,
  built: RestartRead,
  commentId: number,
  branch: string,
  worktree: string | null,
  project: string,
): Generator<Op, RestartReport, unknown> {
  const { ctx, attempt, command, snapshot, tag } = run;
  const item = built.item;
  const payload = restartPayload(ctx, built, commentId, branch, worktree, project, snapshot);
  const key = restartKey(
    item.content.repository.nameWithOwner,
    item.content.number,
    attempt,
    commentId,
    nextTry(built, commentId, attempt),
  );
  const answer = yield* startRun(`restart start ${issueName(item)} ${attempt} ${boardKey(ctx.board.ref.url)}`, {
    workflow: TASK_WORKFLOW,
    payload,
    key,
    subject: `https://github.com/${item.content.repository.nameWithOwner}/issues/${item.content.number}`,
  });
  if (isFailure(answer)) return reportOf(ctx, item, attempt, command, 'stopped', answer.failed, { comment: commentId });
  void tag;
  return reportOf(ctx, item, attempt, command, 'restarted', undefined, {
    runId: answer.runId,
    comment: commentId,
    previousThread: (run.read.item.runThread?.text ?? '') || undefined,
  });
}

/** The project folder of the item's repository, or null when none is recorded. */
function* projectOfRepo(ctx: TickCtx, repo: string, tag: string): Generator<Op, string | null, unknown> {
  const entry = yield* attemptOp(`${tag} project`, (io) => readProjectEntry(ctx.deps, io.store, repo));
  return isFailure(entry) ? null : entry;
}

/** Once the claim is reset: the search for a replacement, then the launch, or the finish with the one found. */
function* afterReset(run: Run, branch: string, worktree: string | null): Generator<Op, RestartReport, unknown> {
  const { ctx, read, attempt, command, tag } = run;
  const fresh = yield* freshRestartRead(ctx, read, attempt, `${tag} after`, true);
  if ('unknown' in fresh) return reportOf(ctx, read.item, attempt, command, 'stopped', fresh.unknown);
  const failure = readFailureOf(fresh);
  if (failure !== null) return reportOf(ctx, read.item, attempt, command, 'stopped', failure);
  const comment = restartCommentOf(fresh.comments!, attempt);
  if (comment === null) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the restart comment is not on the issue');
  }
  const candidates = replacementCandidates(fresh);
  if (candidates.length > 1) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'several live threads have the new launch key');
  }
  const replacement = { ...run, read: { ...read, item: fresh.item, comments: fresh.comments } };
  if (candidates.length === 1) {
    return yield* finishWithThread(replacement, comment, candidates[0]!);
  }
  const repo = fresh.item.content.repository.nameWithOwner;
  const project = yield* projectOfRepo(ctx, repo, `${tag} launch`);
  if (project === null) {
    return reportOf(ctx, read.item, attempt, command, 'reported', 'no verified T3 project for the repository');
  }
  return yield* launch(replacement, fresh, comment.id, branch, worktree, project);
}

/** A replacement found: the claim's remaining steps, "Run thread", the completion comment and the label decision. */
function* finishWithThread(run: Run, comment: IssueComment, thread: string): Generator<Op, RestartReport, unknown> {
  return yield* reuseRow({ ...run, tag: `${run.tag} finish` }, comment, thread);
}

/** Row 6: admission, the launch-only checks, steps 3 to 10 that do not hold, then step 11's launch or a reuse. */
function* resumeRow(run: Run): Generator<Op, RestartReport, unknown> {
  const { ctx, read, attempt, command } = run;
  const admitted = yield* admission(run);
  if (admitted === 'full') return reportOf(ctx, read.item, attempt, command, 'no-slot', 'no free slot');
  if (admitted === 'unknown') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the slot count could not be read');
  }
  const branch = run.branch;
  if (branch === undefined)
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the claimed branch was not read');
  // The old claim's run: the open one, else the current claim's record, whose owner marks are compared after the end.
  const oldRunId = openRun(read)?.id ?? currentClaim(read)?.runId ?? null;
  const markBefore = oldRunId === null ? false : ownerMarked(recordOfRun(read, oldRunId));
  const comment = restartCommentOf(read.comments ?? [], attempt);
  const old = yield* oldThreadStep(run, comment, branch);
  if (!old.ok) return reportOf(ctx, read.item, attempt, command, 'stopped', old.reason);
  const unfit = yield* worktreeRefusal(run, branch, old.worktree);
  if (unfit !== null) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', unfit, { previousThread: old.previous ?? undefined });
  }
  const competing = yield* competingTakeover(run, oldRunId, markBefore);
  if (competing !== null) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', competing, {
      previousThread: old.previous ?? undefined,
    });
  }
  const includeUnassign = !searchesNow(read, attempt);
  const claimed = claimedBranches(read.item, read.item.content.repository.nameWithOwner, true);
  const hadClaim = Array.isArray(claimed) && claimed.length > 0;
  if ((yield* resetSteps(run, branch, includeUnassign, hadClaim)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'a restart write was refused', {
      previousThread: old.previous ?? undefined,
    });
  }
  return yield* afterReset(run, branch, old.worktree);
}

/** Whether a run record already carries the owner's mark: a cancel the owner made or a takeover. */
function ownerMarked(record: RunRecord | null): boolean {
  return record !== null && (record.ownerCancel === true || record.takeover === true);
}

/** Row 1: admission, steps 1 and 2, then the row the written restart comment now holds. */
function* freshRow(run: Run): Generator<Op, RestartReport, unknown> {
  const { ctx, read, attempt, by, command, tag } = run;
  const admitted = yield* admission(run);
  if (admitted === 'full') return reportOf(ctx, read.item, attempt, command, 'no-slot', 'no free slot');
  if (admitted === 'unknown') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the slot count could not be read');
  }
  const blocked = yield* addBlockedStep(run, by);
  if (blocked !== null) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', `the label blocked was not added: ${blocked}`);
  }
  if ((yield* restartCommentStep(run, reasonOf(ctx, read, by))) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the restart comment could not be posted');
  }
  const again = yield* freshRestartRead(ctx, read, attempt, `${tag} again`, false);
  if ('unknown' in again) return reportOf(ctx, read.item, attempt, command, 'stopped', again.unknown);
  const failure = readFailureOf(again);
  if (failure !== null) return reportOf(ctx, read.item, attempt, command, 'stopped', failure);
  return yield* actByRow(run, again, `${tag} again`);
}

/** The first row of "Restart" that holds for `built`, and its action. */
function* actByRow(run: Run, built: RestartRead, tag: string): Generator<Op, RestartReport, unknown> {
  const { ctx, read, attempt, by, command } = run;
  const row = restartRow(built);
  if (row === 'unknown') {
    return reportOf(
      ctx,
      read.item,
      attempt,
      command,
      'stopped',
      readFailureOf(built) ?? 'a read of the restart decided nothing',
    );
  }
  if (row === 1) {
    if (tag.endsWith(' again')) {
      return reportOf(ctx, read.item, attempt, command, 'stopped', 'the restart comment did not reach the issue');
    }
    return yield* freshRow({ ...run, tag });
  }
  const commented = restartCommentOf(built.comments ?? [], attempt);
  if (row === 2) {
    return reportOf(ctx, read.item, attempt, command, 'pending', 'an unfinished run finishes the restart', {
      runId: openAttemptRun(built)?.id,
      comment: commented?.id,
    });
  }
  if (row === 3) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'more than one live thread has the new launch key', {
      comment: commented?.id,
    });
  }
  if (row === 4) return yield* finishRow({ ...run, tag }, built);
  if (row === 5) {
    const comment = restartCommentOf(built.comments ?? [], attempt);
    const thread = replacementCandidates(built)[0];
    if (comment === null || thread === undefined) {
      return reportOf(ctx, read.item, attempt, command, 'stopped', 'the replacement thread cannot be read');
    }
    return yield* finishWithThread({ ...run, tag }, comment, thread);
  }
  void by;
  return yield* resumeRow({ ...run, tag });
}

/**
 * Why the owner's restart command may not go on, or null: its repository's or the board's gap, the attempt's bounds,
 * an item run's phase, the agent's assignment and the phase. A refused command writes nothing.
 */
function ownerChecks(run: Run): string | null {
  const bounded = ownerBounds(run);
  if (bounded !== null) return bounded;
  const { read, attempt } = run;
  const item = read.item;
  const itemPhase = itemResume(item);
  if (itemPhase !== null) return itemPhase;
  const fresh = restartCommentOf(read.comments ?? [], attempt) === null;
  if (fresh) {
    const current = attemptOf(item);
    if (attempt !== current + 1) return `Attempt is ${current}, not ${attempt - 1}`;
    if (!assignedTo(item, read.agent)) return 'the agent is not assigned';
  }
  const phase = phaseUsable(item);
  if (phase !== null) return phase;
  const branches = claimedBranches(item, item.content.repository.nameWithOwner, true);
  return branches === 'ambiguous' ? 'the claimed branch is ambiguous' : null;
}

/** The owner command's gap and bounds: its repository's gap, the attempt's range and maxAttempts. */
function ownerBounds(run: Run): string | null {
  const { ctx, read, attempt } = run;
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const gap = ctx.boardGaps[0] ?? ctx.repoGaps.find((entry) => entry.repo === repo)?.gaps[0];
  if (gap !== undefined) return `the restart is skipped by the gap: ${gap}`;
  if (!Number.isInteger(attempt) || attempt < 2) return 'a restart needs a whole-number attempt of at least 2';
  const max = ctx.settings.maxAttempts;
  if (max !== null && attempt > max) return `Attempt ${attempt} is beyond maxAttempts ${max}`;
  // The raw Attempt, never the launch key's default: an empty Attempt has no attempt to restart.
  const current = item.attempt?.number ?? null;
  if (current === null) return 'Attempt is empty';
  return attempt === current || attempt === current + 1
    ? null
    : `Attempt is ${current}, so attempt ${attempt} cannot be restarted`;
}

/**
 * One restart of one item's attempt: the owner's own preconditions first, then the restart's availability and its
 * resume model, then the first row of "Restart" that holds. Each write is its own guarded step, and a refused read or
 * write stops this item with `blocked` kept and the owner's command.
 */
export function* restart(
  ctx: TickCtx,
  item: BoardItem,
  attempt: number,
  by: 'gate' | 'owner',
): Generator<Op, RestartReport, unknown> {
  const read = readOf(ctx, item);
  const command = restartCommand(ctx, item, attempt);
  if (read === undefined) {
    return reportOf(ctx, item, attempt, command, 'reported', 'the item is not in the tick read');
  }
  const run: Run = {
    ctx,
    read,
    attempt,
    by,
    command,
    tag: `restart ${issueName(item)} attempt ${attempt}`,
    // An automatic restart passes no takeover, so a competing one always refuses its run's proof.
    snapshot: by === 'owner' ? readTakeovers([...(read.comments ?? [])]).map((takeover) => takeover.id) : [],
  };
  const refused = by === 'owner' ? ownerChecks(run) : null;
  if (refused !== null) {
    const report = reportOf(ctx, item, attempt, command, 'reported', refused);
    yield* restartNotice(ctx, read, report);
    return report;
  }
  const gap = yield* availabilityGap(ctx, run.tag);
  if (gap !== null) {
    const report = reportOf(ctx, item, attempt, command, 'reported', gap);
    yield* restartNotice(ctx, read, report);
    return report;
  }
  const built = yield* restartRead(ctx, read, attempt, run.tag);
  const row = restartRow(built);
  const checked = row === 1 || row === 6 ? yield* modelAndLaunchChecks(run) : run;
  if ('reason' in checked) {
    const report = reportOf(ctx, item, attempt, command, 'reported', checked.reason);
    yield* restartNotice(ctx, read, report);
    return report;
  }
  const report = yield* actByRow(checked, built, run.tag);
  yield* restartNotice(ctx, read, report);
  return report;
}

/** The resume model and the launch-only checks of a restart that may launch, before any of its writes. */
function* modelAndLaunchChecks(run: Run): Generator<Op, Run | { reason: string }, unknown> {
  const { ctx, read, tag } = run;
  const model = yield* resumeModelGap(ctx, read, tag);
  if (model !== null) return { reason: model };
  const chosen = yield* claimedBranch(ctx, read, tag);
  if ('reason' in chosen) return chosen;
  const launch = yield* launchOnlyGap(ctx, read, chosen.branch, tag);
  return launch === null ? { ...run, branch: chosen.branch } : { reason: launch };
}

// ---- the gate ----

/** Whether the item's Run phase is one a restart may resume in. */
function phaseUsable(item: BoardItem): string | null {
  const itemRefusal = itemResume(item);
  if (itemRefusal !== null) return itemRefusal;
  const phase = item.runPhase?.name ?? '';
  return phase === '' || RESUMES.includes(phase) ? null : `Run phase is ${phase}, not plan, implement or care`;
}

/** The gate's step 6: the preconditions a restart may not go on without, or null when they all hold. */
function preconditions(read: ItemRead, item: BoardItem): string | null {
  if (item.attempt === null) return 'Attempt is empty';
  const attempt = item.attempt.number ?? Number.NaN;
  if (!Number.isInteger(attempt) || attempt < 1) return 'Attempt is not a positive whole number';
  if (!assignedTo(item, read.agent)) return 'the agent is not assigned';
  if (item.status?.name !== 'In progress') return `Status is ${item.status?.name ?? 'unset'}, not In progress`;
  const phase = phaseUsable(item);
  if (phase !== null) return phase;
  const branches = claimedBranches(item, item.content.repository.nameWithOwner, true);
  return branches === 'ambiguous' ? 'the claimed branch is ambiguous' : null;
}

/** The gate's step 1: a whole-board or repository gap skips the item with its reason. */
function gateGap(ctx: TickCtx, item: BoardItem): string | undefined {
  const repo = item.content.repository.nameWithOwner;
  return ctx.boardGaps[0] ?? ctx.repoGaps.find((entry) => entry.repo === repo)?.gaps[0];
}

/** Whether the gate stops at step 3: the owner's decision or unreadable comments explain the item, with a note. */
function gateExplained(ctx: TickCtx, read: ItemRead, item: BoardItem, command: string): boolean {
  const verdict = classify(read);
  if (verdict.row !== 1) return false;
  if (read.comments === null && verdict.runId === undefined) {
    note(ctx, `${issueName(item)}: the restart decided nothing: the issue comments could not be read`);
  } else {
    note(ctx, `${issueName(item)}: taken over by the owner, so no automatic restart; ${command}`);
  }
  return true;
}

/** The gate's step 2 and pending row: a read that failed or an unfinished run is reported and writes nothing. */
function gateReportOnly(ctx: TickCtx, item: BoardItem, attempt: number, command: string, built: RestartRead): boolean {
  const row = restartRow(built);
  if (row !== 'unknown' && row !== 2) return false;
  if (row === 'unknown') {
    note(ctx, `${issueName(item)}: the restart decided nothing: ${readFailureOf(built) ?? 'a read failed'}`);
  } else {
    reportOf(ctx, item, attempt, command, 'pending', 'an unfinished run finishes the restart', {
      runId: openAttemptRun(built)?.id,
      comment: restartCommentOf(built.comments ?? [], attempt)?.id,
    });
  }
  return true;
}

/**
 * The restart gate of "Automatic restart: gate", in its order: a board or repository gap, a takeover or owner mark, an
 * unfinished restart or run, the attempts used up, the preconditions of "Restart a task", the restart with its gap and
 * resume model, and then the restart itself. Only a fresh restart begins automatically.
 */
export function* restartGate(ctx: TickCtx, item: BoardItem): Generator<Op, void, unknown> {
  const gated = gatedItems(ctx);
  if (gated.has(item.id)) return;
  // The owner's restart request decides this item on this tick; the automatic gate leaves it to that decision.
  if (ownerNames(ctx, item)) return;
  gated.add(item.id);
  const read = readOf(ctx, item);
  if (read === undefined) return;
  const attempt = attemptOf(item) + 1;
  const command = restartCommand(ctx, item, attempt);
  const gap = gateGap(ctx, item);
  if (gap !== undefined) {
    note(ctx, `${issueName(item)}: the restart is skipped by the gap ${gap}`);
    return;
  }
  const itemPhase = itemResume(item);
  if (itemPhase !== null) {
    note(ctx, `${issueName(item)}: ${itemPhase}`);
    reportOf(ctx, item, attempt, command, 'reported', itemPhase);
    return;
  }
  // Step 3: the owner's own decision explains the item, with the owner step that follows it.
  if (gateExplained(ctx, read, item, command)) return;
  const built = yield* restartRead(ctx, read, attempt, `gate ${issueName(item)} ${attempt}`);
  if (gateReportOnly(ctx, item, attempt, command, built)) return;
  const row = restartRow(built);
  // The restart gap is read beside the stops so they can name it; the gap itself is step 7.
  const availability = yield* availabilityGap(ctx, `gate ${issueName(item)} ${attempt}`);
  if (row !== 1 || unfinishedRestartNamed(read)) {
    if (availability !== null) note(ctx, `${issueName(item)}: ${availability}`);
    yield* gatePriorRestart(ctx, read, attempt, row);
    return;
  }
  const stopped = yield* gateStopRefusal(read, `gate ${issueName(item)} ${attempt}`);
  if (stopped !== null) {
    note(ctx, `${issueName(item)}: no automatic restart: ${stopped}`);
    return;
  }
  if (yield* gateStops(ctx, read, built.item, attempt, command, availability)) return;
  if (availability !== null) {
    note(ctx, `${issueName(item)}: the restart is not made: ${availability}`);
    yield* restartNotice(ctx, read, reportOf(ctx, item, attempt, command, 'reported', availability));
    return;
  }
  yield* restart(ctx, item, attempt, 'gate');
}

/** The gate's steps 5 and 6: the attempts-used-up stop first, then the preconditions, each reporting the gap too. */
function* gateStops(
  ctx: TickCtx,
  read: ItemRead,
  item: BoardItem,
  attempt: number,
  command: string,
  availability: string | null,
): Generator<Op, boolean, unknown> {
  const exhausted = exhaustedReason(item, ctx.settings.maxAttempts);
  const held = exhausted === null ? preconditions(read, item) : null;
  let outcome: 'written' | 'refused';
  if (exhausted !== null) {
    // The stop's own recheck of the run: a paused run that resumed or got a retry, or a running run whose thread
    // works again, is never cancelled.
    outcome = yield* stopExhausted(ctx, item);
  } else if (held !== null) {
    outcome = yield* writeStop(ctx, item, held, command, 'Restart');
  } else {
    return false;
  }
  if (availability !== null) note(ctx, `${issueName(item)}: ${availability}`);
  if (outcome === 'written') {
    yield* restartNotice(ctx, read, reportOf(ctx, item, attempt, command, 'stopped', exhausted ?? held ?? ''));
  } else {
    note(ctx, `${issueName(item)}: the stop was refused on the fresh read or write`);
  }
  return true;
}

/** Gate step 4: a restart comment forbids another automatic restart, regardless of later gate checks. */
function* gatePriorRestart(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  row: RestartRow,
): Generator<Op, void, unknown> {
  if (unfinishedRestartNamed(read)) return yield* unfinishedRestart(ctx, read);
  const { item } = read;
  const command = restartCommand(ctx, item, attempt);
  note(ctx, `${issueName(item)}: only a fresh restart begins automatically; ${command}`);
  const comment = restartCommentOf(read.comments ?? [], attempt);
  const meta = { comment: comment?.id };
  if (comment === null || hasBlocked(item)) {
    if (row === 4) reportOf(ctx, item, attempt, command, 'already', `attempt ${attempt} was already restarted`, meta);
    return;
  }
  const reason = `the restart of attempt ${attempt} exists, so no second restart begins`;
  if ((yield* oncePerAttemptStop(ctx, read, reason, command)) === 'written') {
    yield* restartNotice(ctx, read, reportOf(ctx, item, attempt, command, 'stopped', reason, meta));
  } else {
    note(ctx, `${issueName(item)}: the once-per-attempt stop was refused on the fresh read or write`);
  }
}

/** Rejudge a stuck thread at the stop's writes, not just at the initial gate decision. */
async function stillStuck(ctx: TickCtx, read: ItemRead, item: BoardItem): Promise<boolean> {
  const id = (item.runThread?.text ?? '').trim();
  if (id === '' || hasBlocked(item) || item.attempt?.number !== read.item.attempt?.number) return false;
  const thread = await threadShow(ctx.deps.t3, id);
  return judgeStuck({ ...read, item, thread }, ctx.deps.now()) === 'dead';
}

/** The once-per-attempt stop is Repair for a dead claim, Restart for a live but stuck or failed thread. */
function* oncePerAttemptStop(
  ctx: TickCtx,
  read: ItemRead,
  reason: string,
  command: string,
): Generator<Op, 'written' | 'refused', unknown> {
  if (reasonOf(ctx, read, 'gate') === 'dead') return yield* writeStop(ctx, read.item, reason, command, 'Repair');
  return yield* writeStop(ctx, read.item, reason, command, 'Restart', {
    canWrite: (item) => stillStuck(ctx, read, item),
  });
}

// ---- Stuck and the unfinished restart ----

/** The attempt an unfinished restart names: the board's Attempt or the one after it. */
function unfinishedAttempt(read: ItemRead): number {
  const current = attemptOf(read.item);
  return restartCommentOf(read.comments ?? [], current + 1) !== null ? current + 1 : current;
}

/**
 * One unfinished restart found at the tick's beginning: only reported, with the command that resumes it. When the
 * label is gone and the item is dead or stuck, the stop "once per attempt" requires is written, guarded.
 */
function* unfinishedRestart(ctx: TickCtx, read: ItemRead): Generator<Op, void, unknown> {
  if (read.comments === null) return;
  const attempt = unfinishedAttempt(read);
  const command = restartCommand(ctx, read.item, attempt);
  note(ctx, `${issueName(read.item)}: the restart of attempt ${attempt} is unfinished; ${command}`);
  if (hasBlocked(read.item) || ctx.stuck(read.item) !== 'dead') return;
  yield* oncePerAttemptStop(ctx, read, `the restart of attempt ${attempt} is unfinished`, command);
}

/** Whether a restart of the board's Attempt or the one after it is written and not completed. */
function unfinishedRestartNamed(read: ItemRead): boolean {
  const comments = read.comments ?? [];
  const current = attemptOf(read.item);
  return [current, current + 1].some((n) => restartCommentOf(comments, n) !== null && !completedRestart(comments, n));
}

/** Whether Stuck judges the item: claimed, open, in Run phase plan or implement, and without a foreign label. */
function inStuckScope(read: ItemRead): boolean {
  const item = read.item;
  if (item.content.state !== 'OPEN' || item.isArchived) return false;
  if (hasBlocked(item) && !restartLabelOwned(read)) return false;
  return item.runPhase?.name === 'plan' || item.runPhase?.name === 'implement';
}

/** Row 2 of "Protections": a run of the current attempt still open and in an agent turn. */
function* openRunStuck(ctx: TickCtx, read: ItemRead): Generator<Op, void, unknown> {
  const open = openRun(read);
  if (open === null || open.status !== 'running') return;
  if (inStuckScope(read) && ctx.stuck(read.item) === 'dead') yield* ctx.gate(read.item);
}

/** Rows 4 and 5: the ended-run rules decide first, and a live thread they leave alone is Stuck's. */
function* endedThreadStuck(ctx: TickCtx, read: ItemRead): Generator<Op, void, unknown> {
  if (judgeEnded(read, ctx.deps.now()) !== 'nothing') return;
  if (!inStuckScope(read)) return;
  if (ctx.stuck(read.item) === 'dead') yield* ctx.gate(read.item);
}

/** One item of the board, by the row of "Protections" that holds and Stuck's own judgement. */
function* stuckOne(ctx: TickCtx, read: ItemRead): Generator<Op, void, unknown> {
  const item = read.item;
  if (item.content.state !== 'OPEN') return;
  const row = classify(read).row;
  if (row === 1) return;
  if (row === 3) return yield* unfinishedRestart(ctx, read);
  if (row === 2) return yield* openRunStuck(ctx, read);
  yield* endedThreadStuck(ctx, read);
}

/** Whether the item is the one a restart request names, whatever the case of its repository. */
function namesItem(item: BoardItem, repo: string, issue: number): boolean {
  return item.content.repository.nameWithOwner.toLowerCase() === repo.toLowerCase() && item.content.number === issue;
}

/** Whether this hand tick's owner restart request names the item. */
function ownerNames(ctx: TickCtx, item: BoardItem): boolean {
  const hint = ownerRestart(ctx);
  return hint !== null && namesItem(item, hint.repo, hint.issue);
}

/** The owner's restart request of a hand tick, or null for every other tick. */
function ownerRestart(ctx: TickCtx): { repo: string; issue: number; attempt: number } | null {
  return ctx.input.trigger === 'hand' && ctx.input.restart !== undefined ? ctx.input.restart : null;
}

/**
 * Stuck's phase: the owner's restart request first, then every claimed item in Run phase plan or implement judged with
 * the fixed 60 minute limit, the unfinished restarts reported, and every dead item sent through the restart gate.
 */
export function* stuckAndRestart(ctx: TickCtx): Generator<Op, void, unknown> {
  const handled = new Set<string>();
  const hint = ownerRestart(ctx);
  if (hint !== null) {
    const read = ctx.items.find((entry) => namesItem(entry.item, hint.repo, hint.issue));
    if (read === undefined) {
      note(ctx, `${hint.repo}#${hint.issue}: the owner's restart finds no claimed item on the board`);
    } else {
      yield* restart(ctx, read.item, hint.attempt, 'owner');
      handled.add(read.item.id);
    }
  }
  for (const read of ctx.items) {
    if (handled.has(read.item.id)) continue;
    yield* stuckOne(ctx, read);
  }
}
