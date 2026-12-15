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
  removeAgent,
  removeLabel,
  rereadIssue,
  setNumber,
  setOption,
  setText,
} from './board.mts';
import { claimedBranches } from './claim.mts';
import { cancelWith } from './cancel.mts';
import { classify, launchOf, openRun } from './classify.mts';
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
  StepOutcome,
  ThreadShow,
  TickCtx,
} from './conductor.types.mts';
import { judgeEnded } from './ended.mts';
import { CommandError } from './github.mts';
import { keeper, keeperFolder, keeperModel, organize } from './keeper.mts';
import { loadTemplates } from './messages.mts';
import { resolveCell } from './models.mts';
import { attempt as attemptOp, awaitEnd, isFailure, sleep, startRun } from './ops.mts';
import { ensureBlocked, notify, readTakeovers } from './owner.mts';
import { stillOurs } from './preflight.mts';
import { readProjectEntry } from './projects.mts';
import { readInUse } from './ready.mts';
import { attemptOf, blockedLabel, isPlanningItem, issueName, readThreadState } from './repair.mts';
import { parseWorktrees, restartLabelDecision } from './restart-run.mts';
import { boardKey, branchName, canonicalBoard, launchKey, restartKey } from './run-key.mts';
import { TASK_WORKFLOW, threadShow } from './server.mts';
import { exhaustedReason, stopExhausted, writeStop } from './stop.mts';
import { judgeStuck } from './stuck.mts';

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

/** Whether an unfinished run of `attempt` exists; only a restart run can carry an attempt above 1. */
function openAttemptRun(read: RestartRead): boolean {
  return read.runs.some((run) => UNFINISHED.includes(run.status) && launchOf(run)?.attempt === read.attempt);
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
  if (read.comments === null || read.labelEvents === null) return 'unknown';
  if (!Array.isArray(read.search) || read.named === 'unknown') return 'unknown';
  if (openAttemptRun(read)) return 2;
  if (restartCommentOf(read.comments, read.attempt) === null) return 1;
  const candidates = replacementCandidates(read);
  if (advanced(read) && candidates.length > 1) return 3;
  if (completedRestart(read.comments, read.attempt)) return 4;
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

/** The restart's reads made again after the old run ended: the item, its comments, its thread and the search. */
function* freshRestartRead(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  tag: string,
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
  const searchNow = yield* searchThreads(ctx, repo, key, tag);
  const named = yield* namedThread(ctx, fresh, `${tag} thread`);
  return {
    item: fresh,
    attempt,
    comments: isFailure(readCommentsNow) ? null : readCommentsNow,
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

/** Whether the item's one-page read shows `blocked`, whatever its case. */
function hasBlocked(item: BoardItem): boolean {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/** Step 1: the label `blocked`, added once the fresh item is still the claim the restart read. */
function* addBlockedStep(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step1`,
    (fresh) => (assignedTo(fresh, read.agent) && fresh.content.state === 'OPEN' ? 'write' : 'refuse'),
    async () => {
      await ensureBlocked(ctx.deps, repo);
      await addLabel(ctx.deps, repo, issue, BLOCKED);
    },
    () => readBack(ctx.deps.gh, itemRef(ctx, item), hasBlocked, 'blocked'),
  );
}

/** Step 2: the agent's restart comment for the attempt, once, naming the old thread and the reason. */
function* restartCommentStep(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  reason: string,
  tag: string,
): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  const previous = (item.runThread?.text ?? '').trim();
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step2`,
    (fresh) => (assignedTo(fresh, read.agent) ? 'write' : 'refuse'),
    async () => {
      const templates = await loadTemplates(ctx.deps.readFile, ctx.deps.templatesDir);
      const text = renderRestartComment(templates['restart-comment'], attempt, previous, reason);
      await postComment(ctx.deps, repo, issue, text);
    },
    async () => {
      const comments = await readComments(ctx.deps, repo, issue);
      if (comments === null || restartCommentOf(comments, attempt) === null) {
        throw new CommandError('the restart comment could not be read back');
      }
    },
  );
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
  if (read.thread === 'missing' || read.thread === 'archived') return 'dead';
  if (judgeStuck(read, ctx.deps.now()) === 'dead') return 'stuck';
  return 'error';
}

/** Step 4: the agent removed from the assignees. */
function* unassignStep(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step4`,
    (fresh) => (assignedTo(fresh, read.agent) ? 'write' : 'skip'),
    () => removeAgent(ctx.deps.gh, repo, issue, read.agent),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => !assignedTo(shown, read.agent), 'assignee'),
  );
}

/** Step 5: "Run thread" cleared, once it still holds the value the restart read. */
function* clearThreadStep(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, StepOutcome, unknown> {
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
function* setAttemptStep(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  tag: string,
): Generator<Op, StepOutcome, unknown> {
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

/** Step 7: Run phase kept, and set to plan only when it is empty. */
function* keepPhaseStep(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step7`,
    (fresh) => (fresh.runPhase === null ? 'write' : 'skip'),
    () => setOption(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.runPhase, ids.plan),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => shown.runPhase?.name === 'plan', 'run-phase'),
  );
}

/** Step 8: Status "In progress". */
function* setStatusStep(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step8`,
    (fresh) => (fresh.status?.name === 'In progress' ? 'skip' : 'write'),
    () => setOption(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.status, ids.inProgress),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => shown.status?.name === 'In progress', 'status'),
  );
}

/** Step 9: the agent assigned again. */
function* assignStep(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step9`,
    (fresh) => (assignedTo(fresh, read.agent) ? 'skip' : 'write'),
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

/** Step 10: the branch kept, or linked as the claim links one when there is none. */
function* branchStep(ctx: TickCtx, read: ItemRead, branch: string, tag: string): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  if (item.content.linkedBranches.nodes.length > 0) return 'skipped';
  const facts = yield* attemptOp(`${tag} step10 repo`, () => repoFacts(ctx, item));
  if (isFailure(facts) || facts === null) return 'failed';
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step10`,
    (fresh) => (fresh.content.linkedBranches.nodes.length > 0 ? 'skip' : 'write'),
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

/** Polls the thread once a minute until it no longer reports `running`, or `minutes` have passed. */
function* waitNotRunning(
  ctx: TickCtx,
  threadId: string,
  tag: string,
  minutes: number,
): Generator<Op, boolean, unknown> {
  for (let i = 0; i <= minutes; i++) {
    const shown = yield* attemptOp(`${tag}-${i}`, () => threadShow(ctx.deps.t3, threadId));
    if (isFailure(shown)) return false;
    if (shown.status !== 'running') return true;
    if (i < minutes) yield* sleep({ name: `${tag}-sleep-${i}`, duration: POLL });
  }
  return false;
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

/** The old run cancelled with purpose `restart`, then waited for; false when it did not end. */
function* endOldRun(
  ctx: TickCtx,
  read: ItemRead,
  tag: string,
): Generator<Op, { cancelled: boolean; ended: boolean }, unknown> {
  const open = openRun(read);
  if (open === null) return { cancelled: false, ended: true };
  const cancelled = yield* cancelWith(`${tag} cancel`, open.id, 'restart', ctx.deps.nonce(), (io) =>
    oldRunHolds(ctx, io, open.id),
  );
  if (!cancelled) return { cancelled: false, ended: false };
  const ended = yield* awaitEnd(`${tag} wait`, { runId: open.id, minutes: MAX_POLLS });
  return { cancelled: true, ended };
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

/**
 * The wait of step 3 for a thread that still runs: the interrupt turn first when there is no unfinished run to end
 * it and this step cancelled none, then another wait of the same ten minutes.
 */
function* quietOldThread(
  ctx: TickCtx,
  read: ItemRead,
  previous: string,
  cancelled: boolean,
  tag: string,
): Generator<Op, { ok: true } | { ok: false; reason: string }, unknown> {
  if (yield* waitNotRunning(ctx, previous, `${tag} poll`, MAX_POLLS)) return { ok: true };
  if (cancelled || openRun(read) !== null) {
    return { ok: false, reason: `the old thread ${previous} is still running` };
  }
  if (!(yield* interruptThread(ctx, previous, `${tag} interrupt`))) {
    return { ok: false, reason: `the old thread ${previous} could not be interrupted` };
  }
  return (yield* waitNotRunning(ctx, previous, `${tag} after`, MAX_POLLS))
    ? { ok: true }
    : { ok: false, reason: `the old thread ${previous} is still running after the interrupt` };
}

/**
 * Step 3: the old thread stopped and archived, its worktree found, and the old run cancelled and waited for. A thread
 * still running with no unfinished run to end it, and none cancelled here, is interrupted first and waited for.
 */
function* oldThreadStep(
  ctx: TickCtx,
  read: ItemRead,
  comment: IssueComment | null,
  branch: string,
  tag: string,
): Generator<Op, OldStop, unknown> {
  const previous = comment === null ? (read.item.runThread?.text ?? '').trim() : (previousOf(comment.body) ?? '');
  const old = yield* readOldThread(ctx, read, previous, tag);
  if (!old.ok) return old;
  const worktree = yield* findWorktree(ctx, read, branch, old.live, tag);
  if (old.live === null) return { ok: true, previous: previous === '' ? null : previous, worktree };
  const ended = yield* endOldRun(ctx, read, tag);
  if (!ended.ended) return { ok: false, reason: `the old run did not end within ${MAX_POLLS} minutes` };
  const quiet = yield* quietOldThread(ctx, read, previous, ended.cancelled, tag);
  if (!quiet.ok) return quiet;
  const archived = yield* organize(ctx, previous, 'archive');
  if (isFailure(archived)) return { ok: false, reason: `the old thread could not be archived: ${archived.failed}` };
  if (archived === 'undone') return { ok: false, reason: `the old thread ${previous} could not be archived` };
  return { ok: true, previous, worktree };
}

/** Steps 4 to 10, each skipped when its state already holds; `includeUnassign` is false once Attempt is `n`. */
function* resetSteps(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  tag: string,
  includeUnassign: boolean,
): Generator<Op, StepOutcome, unknown> {
  const steps: (() => Generator<Op, StepOutcome, unknown>)[] = [];
  if (includeUnassign) steps.push(() => unassignStep(ctx, read, tag));
  steps.push(
    () => clearThreadStep(ctx, read, tag),
    () => setAttemptStep(ctx, read, attempt, tag),
    () => keepPhaseStep(ctx, read, tag),
    () => setStatusStep(ctx, read, tag),
    () => assignStep(ctx, read, tag),
  );
  for (const step of steps) {
    if ((yield* step()) === 'failed') return 'failed';
  }
  return 'written';
}

// ---- admission, the gap and the report ----

/** The slot count of the restart, leaving out the item and its old run: `ok`, `full`, or `unknown` on a failed read. */
function* admission(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, 'ok' | 'full' | 'unknown', unknown> {
  const open = openRun(read);
  const board = canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url;
  const value = yield* attemptOp(`${tag} admission`, async (io) => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return 'unknown';
    const used = await readInUse(ctx.deps, io, board, [], { item: read.item.id, runId: open?.id });
    return used < (ctx.settings.maxParallel ?? 1) ? 'ok' : 'full';
  });
  return isFailure(value) ? 'unknown' : value;
}

/** Why no restart may begin: the keeper folder, `model.switch` or the resume model is missing. */
function* restartGap(ctx: TickCtx, read: ItemRead, tag: string): Generator<Op, string | null, unknown> {
  const subject = `${tag} gap ${boardKey(ctx.board.ref.url)}`;
  const folder = yield* keeperFolder(ctx, subject);
  if (isFailure(folder)) return `the keeper folder could not be checked: ${folder.failed}`;
  if ('gap' in folder) return 'no keeper project: install --project <folder>';
  const model = yield* keeperModel(ctx, subject);
  if (isFailure(model)) return `model.switch could not be resolved: ${model.failed}`;
  if ('gap' in model) return 'no switch model: name model.switch in the board readme block';
  const phase = read.item.runPhase?.name ?? '';
  const role = phase === 'implement' || phase === 'care' ? 'implement' : 'plan';
  const resolved = yield* attemptOp(`${subject} resume-model`, () =>
    resolveCell(role, ctx.settings.model[role], ctx.deps.readFile, ctx.deps.t3Home),
  );
  if (isFailure(resolved)) return `the ${role} model could not be resolved: ${resolved.failed}`;
  return resolved.ok ? null : `${role} model: ${resolved.gap}`;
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
  extra: { thread?: string; runId?: string; previousThread?: string } = {},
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

/** The board thread's notice of one restart: `restart` when it went on, `failed-restart` when it did not. */
function* restartNotice(ctx: TickCtx, read: ItemRead, report: RestartReport): Generator<Op, void, unknown> {
  const sent = report.outcome === 'restarted' || report.outcome === 'finished';
  if (!sent && report.outcome !== 'stopped' && report.outcome !== 'no-slot') return;
  const reason = sent ? 'restart' : 'failed-restart';
  const runId = report.runId ?? openRun(read)?.id ?? read.records.at(-1)?.runId;
  if (runId === undefined) return;
  const values = {
    repo: read.item.content.repository.nameWithOwner,
    issue: String(read.item.content.number),
    attempt: String(report.attempt),
    need: sent ? 'nothing, the restart went on' : report.command,
    textQuoted: report.reason ?? report.outcome,
  };
  yield* attemptOp(`restart notice ${report.issue} ${report.attempt} ${boardKey(ctx.board.ref.url)}`, (io) =>
    notify(ctx.deps, io.store, ctx.board.ref.url, runId, reason, values),
  );
}

// ---- the writes of rows 4 and 5, and the launch ----

/** The "Run thread" write of a reused replacement, guarded by a fresh read. */
function* writeThreadStep(
  ctx: TickCtx,
  read: ItemRead,
  thread: string,
  tag: string,
): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const ids = fieldIds(ctx);
  if (ids === null) return 'failed';
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} run-thread`,
    (fresh) => {
      const now = fresh.runThread?.text ?? '';
      if (now === thread) return 'skip';
      return now === '' ? 'write' : 'refuse';
    },
    () => setText(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, ids.runThread, thread),
    () => readBack(ctx.deps.gh, itemRef(ctx, item), (shown) => (shown.runThread?.text ?? '') === thread, 'run-thread'),
  );
}

/** The completion comment of step 13, once per attempt, guarded by a fresh read of the issue's comments. */
function* completionStep(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  thread: string,
  tag: string,
): Generator<Op, StepOutcome, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const issue = item.content.number;
  return yield* guardedWrite(
    ctx,
    read,
    `${tag} step13`,
    () => 'write',
    async () => {
      const comments = await readComments(ctx.deps, repo, issue);
      if (comments === null) throw new CommandError('the issue comments cannot be read');
      if (completedRestart(comments, attempt)) return;
      const templates = await loadTemplates(ctx.deps.readFile, ctx.deps.templatesDir);
      const text = templates['restart-done']
        .replaceAll('{{attempt}}', String(attempt))
        .replaceAll('{{threadId}}', thread)
        .trimEnd();
      await postComment(ctx.deps, repo, issue, text);
    },
    async () => {
      const comments = await readComments(ctx.deps, repo, issue);
      if (comments === null || !completedRestart(comments, attempt)) {
        throw new CommandError('the completion comment could not be read back');
      }
    },
  );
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
 * comment and no newer stop or unanswered question keeps it. The decision is recorded, by the very comment's id.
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
  const verdict = yield* attemptOp(`${tag} read`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return 'kept';
    const [comments, labels, events] = await Promise.all([
      readComments(ctx.deps, repo, issue),
      readAllLabels(ctx.deps.gh, repo, issue),
      readLabelEvents(ctx.deps, repo, issue),
    ]);
    const comment = comments?.find((c) => c.id === commentId);
    if (comment === undefined) return 'kept';
    return restartLabelDecision({ comments, labels, events }, comment, read.agent) === 'remove' ? 'remove' : 'kept';
  });
  if (isFailure(verdict) || verdict !== 'remove') return yield* recordDecision(ctx, item, commentId, 'kept');
  const removed = yield* attemptOp(`${tag} remove`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) return 'kept';
    try {
      await removeLabel(ctx.deps, repo, issue, BLOCKED);
      return 'removed';
    } catch {
      return 'kept';
    }
  });
  return yield* recordDecision(ctx, item, commentId, isFailure(removed) ? 'kept' : removed);
}

/** The replacement thread recorded and the restart finished: "Run thread", the completion comment and the decision. */
function* reuseRow(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  command: string,
  comment: IssueComment,
  thread: string,
  tag: string,
): Generator<Op, RestartReport, unknown> {
  if ((yield* writeThreadStep(ctx, read, thread, tag)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'Run thread could not be written', { thread });
  }
  if ((yield* completionStep(ctx, read, attempt, thread, tag)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the completion comment could not be posted', {
      thread,
    });
  }
  const decision = yield* labelDecision(ctx, read.item, comment.id);
  return reportOf(ctx, read.item, attempt, command, 'finished', `the label ${decision}`, { thread });
}

/** Row 4: only "finish" — the label decision when the recorded replacement is live and the label is still set. */
function* finishRow(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  command: string,
): Generator<Op, RestartReport, unknown> {
  const item = read.item;
  const comment = restartCommentOf(read.comments ?? [], attempt);
  const named = read.thread;
  const key = launchKey(item.content.repository.nameWithOwner, item.content.number, attempt);
  const live = typeof named === 'object' && named !== null && !named.archived && !named.settled && named.title === key;
  if (comment === null || !live || (item.runThread?.text ?? '') !== named.id) {
    return reportOf(ctx, item, attempt, command, 'already', `attempt ${attempt} was already restarted`);
  }
  if (!hasBlocked(item)) return reportOf(ctx, item, attempt, command, 'already', 'the restart is finished');
  const decision = yield* labelDecision(ctx, item, comment.id);
  return reportOf(ctx, item, attempt, command, 'finished', `the label ${decision}`, { thread: named.id });
}

/** The restart run's key: the comment's restart key with the next try. */
function nextTry(read: Pick<RestartRead, 'item' | 'runs'>, commentId: number, attempt: number): number {
  const repo = read.item.content.repository.nameWithOwner;
  const base = `${launchKey(repo, read.item.content.number, attempt)} restart ${commentId} try `;
  return read.runs.filter((run) => run.key.startsWith(base)).length + 1;
}

/** The restart run's payload: the resume phase, the restart comment and the worktree step 3 found. */
function restartPayload(
  ctx: TickCtx,
  read: RestartRead,
  commentId: number,
  branch: string,
  worktree: string | null,
  by: 'gate' | 'owner',
  project: string,
): RestartInput {
  const item = read.item;
  const payload: RestartInput = {
    board: canonicalBoard(ctx.board.ref.url)?.url ?? ctx.board.ref.url,
    repo: item.content.repository.nameWithOwner,
    issue: item.content.number,
    attempt: read.attempt,
    project,
    resume: (item.runPhase?.name ?? 'plan') as RestartInput['resume'],
    restart: commentId,
    branch,
    admittedBy: ctx.runId,
  };
  if (worktree !== null) payload.worktree = worktree;
  if (by === 'owner') {
    const seen = readTakeovers([...(read.comments ?? [])]).map((takeover) => takeover.id);
    if (seen.length > 0) payload.takeoversSeen = seen;
  }
  return payload;
}

/** Step 11: the restart run started under the comment's next try, with the resume phase and the worktree found. */
function* launch(
  ctx: TickCtx,
  read: RestartRead,
  command: string,
  commentId: number,
  branch: string,
  worktree: string | null,
  by: 'gate' | 'owner',
  project: string,
): Generator<Op, RestartReport, unknown> {
  const item = read.item;
  const payload = restartPayload(ctx, read, commentId, branch, worktree, by, project);
  const key = restartKey(
    item.content.repository.nameWithOwner,
    item.content.number,
    read.attempt,
    commentId,
    nextTry(read, commentId, read.attempt),
  );
  const answer = yield* startRun(`restart start ${issueName(item)} ${read.attempt} ${boardKey(ctx.board.ref.url)}`, {
    workflow: TASK_WORKFLOW,
    payload,
    key,
    subject: `https://github.com/${item.content.repository.nameWithOwner}/issues/${item.content.number}`,
  });
  if (isFailure(answer)) return reportOf(ctx, item, read.attempt, command, 'stopped', answer.failed);
  return reportOf(ctx, item, read.attempt, command, 'restarted', undefined, {
    runId: answer.runId,
    previousThread: (item.runThread?.text ?? '') || undefined,
  });
}

/** The project folder of the item's repository, or why the launch cannot start. */
function* projectOfRepo(ctx: TickCtx, repo: string, tag: string): Generator<Op, string | null, unknown> {
  const entry = yield* attemptOp(`${tag} project`, (io) => readProjectEntry(ctx.deps, io.store, repo));
  return isFailure(entry) ? null : entry;
}

/** Once the claim is reset: the search for a replacement, then the launch, or the finish with the one found. */
function* afterReset(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  by: 'gate' | 'owner',
  command: string,
  branch: string,
  worktree: string | null,
  tag: string,
): Generator<Op, RestartReport, unknown> {
  const fresh = yield* freshRestartRead(ctx, read, attempt, `${tag} after`);
  if ('unknown' in fresh) return reportOf(ctx, read.item, attempt, command, 'stopped', fresh.unknown);
  const comment = restartCommentOf(fresh.comments ?? [], attempt);
  if (comment === null) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the restart comment is not on the issue');
  }
  const candidates = replacementCandidates(fresh);
  if (candidates.length > 1) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'several live threads have the new launch key');
  }
  if (candidates.length === 1) {
    return yield* finishWithThread(
      ctx,
      { ...read, item: fresh.item, comments: fresh.comments },
      attempt,
      command,
      comment,
      candidates[0]!,
    );
  }
  const repo = fresh.item.content.repository.nameWithOwner;
  const project = yield* projectOfRepo(ctx, repo, `${tag} launch`);
  if (project === null) {
    return reportOf(ctx, read.item, attempt, command, 'reported', 'no verified T3 project for the repository');
  }
  return yield* launch(ctx, fresh, command, comment.id, branch, worktree, by, project);
}

/** A replacement found: "Run thread", the completion comment and the label decision, and no run launched. */
function* finishWithThread(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  command: string,
  comment: IssueComment,
  thread: string,
): Generator<Op, RestartReport, unknown> {
  const tag = `restart ${issueName(read.item)} attempt ${attempt} finish`;
  return yield* reuseRow(ctx, read, attempt, command, comment, thread, tag);
}

/** Row 6: the steps of 3 to 10 that do not hold yet, then step 11's launch or a replacement it finds. */
function* resumeRow(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  by: 'gate' | 'owner',
  command: string,
  tag: string,
): Generator<Op, RestartReport, unknown> {
  const admitted = yield* admission(ctx, read, tag);
  if (admitted === 'full') return reportOf(ctx, read.item, attempt, command, 'no-slot', 'no free slot');
  if (admitted === 'unknown')
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the slot count could not be read');
  const chosen = yield* claimedBranch(ctx, read, tag);
  if ('reason' in chosen) return reportOf(ctx, read.item, attempt, command, 'stopped', chosen.reason);
  const comment = restartCommentOf(read.comments ?? [], attempt);
  const old = yield* oldThreadStep(ctx, read, comment, chosen.branch, tag);
  if (!old.ok) return reportOf(ctx, read.item, attempt, command, 'stopped', old.reason);
  const includeUnassign = !searchesNow(read, attempt);
  if ((yield* resetSteps(ctx, read, attempt, tag, includeUnassign)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'a restart write was refused', {
      previousThread: old.previous ?? undefined,
    });
  }
  if ((yield* branchStep(ctx, read, chosen.branch, tag)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the claimed branch could not be linked');
  }
  return yield* afterReset(ctx, read, attempt, by, command, chosen.branch, old.worktree, tag);
}

/** Row 1: admission, steps 1 and 2, then the row the written restart comment now holds. */
function* freshRow(
  ctx: TickCtx,
  read: ItemRead,
  attempt: number,
  by: 'gate' | 'owner',
  command: string,
  tag: string,
): Generator<Op, RestartReport, unknown> {
  const admitted = yield* admission(ctx, read, tag);
  if (admitted === 'full') return reportOf(ctx, read.item, attempt, command, 'no-slot', 'no free slot');
  if (admitted === 'unknown')
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the slot count could not be read');
  if ((yield* addBlockedStep(ctx, read, tag)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the label blocked could not be added');
  }
  if ((yield* restartCommentStep(ctx, read, attempt, reasonOf(ctx, read, by), tag)) === 'failed') {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'the restart comment could not be posted');
  }
  const again = yield* freshRestartRead(ctx, read, attempt, `${tag} again`);
  if ('unknown' in again) return reportOf(ctx, read.item, attempt, command, 'stopped', again.unknown);
  return yield* actByRow(ctx, read, again, by, command, `${tag} again`);
}

/** The first row of "Restart" that holds for `built`, and its action. */
function* actByRow(
  ctx: TickCtx,
  read: ItemRead,
  built: RestartRead,
  by: 'gate' | 'owner',
  command: string,
  tag: string,
): Generator<Op, RestartReport, unknown> {
  const attempt = built.attempt;
  const row = restartRow(built);
  if (row === 'unknown')
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'a read of the restart decided nothing');
  if (row === 1) {
    if (tag.endsWith(' again')) {
      return reportOf(ctx, read.item, attempt, command, 'stopped', 'the restart comment did not reach the issue');
    }
    return yield* freshRow(ctx, read, attempt, by, command, tag);
  }
  if (row === 2) return reportOf(ctx, read.item, attempt, command, 'pending', 'an unfinished run finishes the restart');
  if (row === 3) {
    return reportOf(ctx, read.item, attempt, command, 'stopped', 'more than one live thread has the new launch key');
  }
  if (row === 4) return yield* finishRow(ctx, read, attempt, command);
  if (row === 5) {
    const comment = restartCommentOf(read.comments ?? [], attempt);
    const thread = replacementCandidates(built)[0];
    if (comment === null || thread === undefined) {
      return reportOf(ctx, read.item, attempt, command, 'stopped', 'the replacement thread cannot be read');
    }
    return yield* finishWithThread(ctx, read, attempt, command, comment, thread);
  }
  return yield* resumeRow(ctx, read, attempt, by, command, tag);
}

/**
 * One restart of one item's next attempt: the restart gap first, then the first row of "Restart" that holds. Each write
 * is its own guarded step, and a refused read or write stops this item with `blocked` kept and the owner's command.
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
  const tag = `restart ${issueName(item)} attempt ${attempt}`;
  const gap = yield* restartGap(ctx, read, tag);
  if (gap !== null) return reportOf(ctx, item, attempt, command, 'reported', gap);
  const built = yield* restartRead(ctx, read, attempt, tag);
  return yield* actByRow(ctx, read, built, by, command, tag);
}

// ---- the gate ----

/** Whether the item's Run phase is one a restart may resume in. */
function phaseUsable(item: BoardItem): string | null {
  const phase = item.runPhase?.name ?? '';
  return phase === '' || RESUMES.includes(phase) ? null : `Run phase is ${phase}, not plan, implement or care`;
}

/** The gate's step 6: the preconditions a restart may not go on without, or null when they all hold. */
function preconditions(read: ItemRead): string | null {
  const item = read.item;
  if (item.attempt === null) return 'Attempt is empty';
  if (!assignedTo(item, read.agent)) return 'the agent is not assigned';
  const phase = phaseUsable(item);
  if (phase !== null) return phase;
  const branches = claimedBranches(item, item.content.repository.nameWithOwner, true);
  return branches === 'ambiguous' ? 'the claimed branch is ambiguous' : null;
}

/**
 * The restart gate of "Automatic restart: gate", in its order: a board or repository gap, a takeover or owner mark,
 * anything but a fresh restart, the attempts used up, the preconditions of "Restart a task", the restart gap with the
 * resume model, and then the restart itself.
 */
export function* restartGate(ctx: TickCtx, item: BoardItem): Generator<Op, void, unknown> {
  const read = readOf(ctx, item);
  if (read === undefined) return;
  const attempt = attemptOf(item) + 1;
  const command = restartCommand(ctx, item, attempt);
  const repo = item.content.repository.nameWithOwner;
  const gap = ctx.boardGaps[0] ?? ctx.repoGaps.find((entry) => entry.repo === repo)?.gaps[0];
  if (gap !== undefined) {
    note(ctx, `${issueName(item)}: the restart is skipped by the gap ${gap}`);
    return;
  }
  if (classify(read).row === 1) return;
  if (unfinishedRestartNamed(read)) {
    note(ctx, `${issueName(item)}: an unfinished restart comes first; ${command}`);
    return;
  }
  const built = yield* restartRead(ctx, read, attempt, `gate ${issueName(item)} ${attempt}`);
  if (restartRow(built) !== 1) {
    note(ctx, `${issueName(item)}: only a fresh restart begins automatically; ${command}`);
    return;
  }
  const exhausted = exhaustedReason(item, ctx.settings.maxAttempts);
  if (exhausted !== null) {
    // The stop's own recheck of the run's pause: a run that resumed or got a retry is never cancelled.
    yield* stopExhausted(ctx, item);
    reportOf(ctx, item, attempt, command, 'stopped', exhausted);
    return;
  }
  const held = preconditions(read);
  if (held !== null) {
    yield* writeStop(ctx, item, held, command, 'Restart');
    reportOf(ctx, item, attempt, command, 'stopped', held);
    return;
  }
  const report = yield* restart(ctx, item, attempt, 'gate');
  yield* restartNotice(ctx, read, report);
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
  if (blockedLabel(read.item) || ctx.stuck(read.item) !== 'dead') return;
  yield* writeStop(ctx, read.item, `the restart of attempt ${attempt} is unfinished`, command, 'Restart');
}

/** Whether a restart of the board's Attempt or the one after it is written and not completed. */
function unfinishedRestartNamed(read: ItemRead): boolean {
  const comments = read.comments ?? [];
  const current = attemptOf(read.item);
  return [current, current + 1].some((n) => restartCommentOf(comments, n) !== null && !completedRestart(comments, n));
}

/** Whether Stuck judges the item: claimed, open, in Run phase plan or implement, and without an owner label. */
function inStuckScope(read: ItemRead): boolean {
  const item = read.item;
  if (item.content.state !== 'OPEN' || item.isArchived) return false;
  if (blockedLabel(item)) return false;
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
  if (isPlanningItem(item)) {
    if (row !== 3) note(ctx, `${issueName(item)}: skipped by Stuck: its run does not run planning or plan items`);
    return;
  }
  if (row === 3) return yield* unfinishedRestart(ctx, read);
  if (row === 2) return yield* openRunStuck(ctx, read);
  yield* endedThreadStuck(ctx, read);
}

/** Whether the item is the one a restart request names, whatever the case of its repository. */
function namesItem(item: BoardItem, repo: string, issue: number): boolean {
  return item.content.repository.nameWithOwner.toLowerCase() === repo.toLowerCase() && item.content.number === issue;
}

/** The owner's restart request of a hand tick, or null for every other tick. */
function ownerRestart(ctx: TickCtx): { repo: string; issue: number; attempt: number } | null {
  return ctx.input.trigger === 'hand' && ctx.input.restart !== undefined ? ctx.input.restart : null;
}

/**
 * Stuck's phase: the owner's restart request first, then every claimed item in Run phase plan or implement judged with
 * the fixed 60 minute limit, the unfinished restarts reported, and every dead item sent through the restart gate. A
 * claimed planning item is only reported as skipped.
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
