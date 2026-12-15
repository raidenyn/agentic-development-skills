import {
  clearField,
  compareChanges,
  deleteBranch,
  launchKeyThreads,
  readBack,
  readRepo,
  remoteHead,
  removeAgent,
  rereadIssue,
  setOption,
  setText,
} from './board.mts';
import { classify, threadMissing } from './classify.mts';
import { judgeEnded, judgedRun } from './ended.mts';
import { fail } from './github.mts';
import { attempt, isFailure } from './ops.mts';
import { stillOurs } from './preflight.mts';
import { readProjectEntry } from './projects.mts';
import { launchKey, boardKey } from './run-key.mts';
import { threadShow } from './server.mts';
import { writeStop } from './stop.mts';
import type {
  BoardItem,
  Caller,
  ItemRead,
  Op,
  RepairResult,
  StoreFailure,
  ThreadShow,
  TickCtx,
} from './conductor.types.mts';

/** The whole first line of a task key. */
const TASK_KEY = /^<!-- task: [a-z0-9-]+\/[a-z0-9-]+\/[0-9]+ -->$/;
/** The whole first line of a plan marker. */
const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
/** The label that keeps an item out of Repair. */
const BLOCKED = 'blocked';
/** Why a write is refused: the board stopped naming this server after the phase decided. */
const NAMES_OTHER_SERVER = 'the board no longer names this server';
/** Why a write is refused: a fresh read shows its target field already written, so the write is someone else's. */
const NO_LONGER_NEEDED = 'the write is no longer needed on the fresh read';
/** The launch-key search's page size; an answer this full may hide more matches. */
const SEARCH_LIMIT = 50;

/** The item as the board holds it now, for a write's own check; a missing or duplicated item is no item. */
async function rereadOne(ctx: TickCtx, item: BoardItem): Promise<BoardItem | null> {
  const { items } = await rereadIssue(
    ctx.deps.gh,
    item.content.repository.nameWithOwner,
    item.content.number,
    ctx.board.ref.id,
  );
  return items.length === 1 ? items[0]! : null;
}

/** Whether the write it guarded still has to be made: the fresh item's "Run thread" is still empty. */
async function threadStillEmpty(ctx: TickCtx, item: BoardItem): Promise<boolean> {
  const fresh = await rereadOne(ctx, item);
  return fresh !== null && (fresh.runThread?.text ?? '') === '';
}

/** The item's repository and issue, `<repo>#<n>`, as every report names it. */
export function issueName(item: BoardItem): string {
  return `${item.content.repository.nameWithOwner}#${item.content.number}`;
}

/** The whole number of the board's Attempt, or 1 when it is empty, as the launch key reads it. */
export function attemptOf(item: BoardItem): number {
  return Math.trunc(item.attempt?.number ?? 1);
}

/** The launch key `<repo>#<n> attempt <Attempt, or 1 when empty>`. */
export function launchKeyOf(item: BoardItem): string {
  return launchKey(item.content.repository.nameWithOwner, item.content.number, attemptOf(item));
}

/** Whether the whole first line of the issue is a task key or a plan marker. */
export function keyed(item: BoardItem): boolean {
  const line = (item.content.body.split('\n')[0] ?? '').replace(/\r$/, '');
  return TASK_KEY.test(line) || PLAN_KEY.test(line);
}

/** Whether the item is a plan item: its whole first line is a plan marker. */
export function isPlanItem(item: BoardItem): boolean {
  return PLAN_KEY.test((item.content.body.split('\n')[0] ?? '').replace(/\r$/, ''));
}

/** Whether the item is an item run: a plan item, or an item whose Phase is Planning. */
export function isPlanningItem(item: BoardItem): boolean {
  return isPlanItem(item) || item.phase?.name === 'Planning';
}

/** Whether the item carries the label `blocked`, whatever its case. */
export function blockedLabel(item: BoardItem): boolean {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

/** Whether a connection's list was cut: a page holds fewer nodes than the total the read counts. */
export function overflow(connection: { totalCount: number; nodes: unknown[] }): boolean {
  return connection.totalCount > connection.nodes.length;
}

/** The subject every step of one item's Repair carries: the phase's name, kept apart from Settle's steps. */
function repairSubject(ctx: TickCtx, item: BoardItem): string {
  return `repair ${issueName(item)} ${boardKey(ctx.board.ref.url)}`;
}

/** The item's Run thread text, or an empty string. */
function runThreadOf(item: BoardItem): string {
  return (item.runThread?.text ?? '').trim();
}

/** Whether the agent is among the item's assignees. */
function assignedTo(item: BoardItem, agent: string): boolean {
  return item.content.assignees.nodes.some((node) => node.login === agent);
}

/** What one thread read answered. */
export type ThreadRead =
  | { kind: 'live' | 'archived'; thread: ThreadShow }
  | { kind: 'missing' }
  | { kind: 'unknown'; detail: string };

/**
 * `t3 thread show` for one id: a live or archived thread, `missing` only for T3's own "not found" of this whole id,
 * and `unknown` for every other failure, so a read error never reads as a dead thread.
 */
export function* readThreadState(ctx: TickCtx, id: string, subject: string): Generator<Op, ThreadRead, unknown> {
  const shown = yield* attempt(subject, () => threadShow(ctx.deps.t3, id));
  if (isFailure(shown)) {
    return threadMissing(shown.failed, id) ? { kind: 'missing' } : { kind: 'unknown', detail: shown.failed };
  }
  return { kind: shown.archived ? 'archived' : 'live', thread: shown };
}

/** The repository's verified T3 project folder, or the reason the item can only be reported. */
type ProjectRead = { folder: string } | { gap: string } | StoreFailure;

/** The stored project entry of a repository, verified in code; a missing entry is reported, never guessed. */
function* projectFolder(ctx: TickCtx, repo: string, subject: string): Generator<Op, ProjectRead, unknown> {
  const folder = yield* attempt(`${subject} entry`, (io) => readProjectEntry(ctx.deps, io.store, repo));
  if (isFailure(folder)) return folder;
  if (folder === null) {
    return {
      gap: `no verified T3 project for ${repo}: the project phase records it, and the next tick repairs this item`,
    };
  }
  return { folder };
}

/** What Repair's exact launch-key search found: one thread, none, several, or no answer to decide on. */
export type LaunchSearch =
  | { kind: 'one'; thread: string }
  | { kind: 'none' }
  | { kind: 'ambiguous'; detail: string }
  | { kind: 'unknown'; detail: string }
  | { kind: 'no-project'; detail: string };

/**
 * The threads of one repository's T3 project titled exactly with the launch key: one, none, several, or the reason
 * nothing may be chosen. A failed read, a full page and several matches are `unknown` and `ambiguous` respectively.
 */
export function* launchSearch(
  ctx: TickCtx,
  repo: string,
  key: string,
  subject: string,
): Generator<Op, LaunchSearch, unknown> {
  const project = yield* projectFolder(ctx, repo, subject);
  if (isFailure(project)) return { kind: 'unknown', detail: project.failed };
  if ('gap' in project) return { kind: 'no-project', detail: project.gap };
  const found = yield* attempt(`${subject} search`, () => launchKeyThreads(ctx.deps.t3, project.folder, key));
  if (isFailure(found)) return { kind: 'unknown', detail: found.failed };
  if (found.length >= SEARCH_LIMIT) return { kind: 'unknown', detail: `${SEARCH_LIMIT} matches` };
  if (found.length > 1)
    return { kind: 'ambiguous', detail: `several threads have the launch key ${key}: ${found.join(' ')}` };
  if (found.length === 1) return { kind: 'one', thread: found[0]! };
  return { kind: 'none' };
}

/** Whether the item still belongs in Repair's scope: the agent assigned it, or its Run thread is set. */
function inScope(item: BoardItem, agent: string): boolean {
  return assignedTo(item, agent) || runThreadOf(item) !== '';
}

/**
 * Repair: today's rules over the item's claims, one line per item it judged. Items of an unfinished run, an unfinished
 * restart and a protected record are left to the owner table, Stuck and the gate (the classifier's rows 1 to 3), and an
 * item with no task key or plan marker is not touched at all.
 */
export function* repair(ctx: TickCtx): Generator<Op, RepairResult[], unknown> {
  const results: RepairResult[] = [];
  for (const read of ctx.items) {
    const result = yield* repairOne(ctx, read);
    if (result !== null) results.push(result);
  }
  return results;
}

/** One item's line, or null when Repair's scope leaves the item untouched and unlisted. */
function* repairOne(ctx: TickCtx, read: ItemRead): Generator<Op, RepairResult | null, unknown> {
  const item = read.item;
  // Repair's scope is the board's open issues: a closed claim is Settle's, and is never released or restarted here.
  if (item.content.state !== 'OPEN') return null;
  if (!keyed(item)) return null;
  const issue = issueName(item);
  // A labelled issue is skipped and listed whatever its run: its label waits for the owner.
  if (overflow(item.content.labels)) return { issue, action: 'unknown', detail: 'the labels overflow their page' };
  if (blockedLabel(item)) return { issue, action: 'skipped', detail: BLOCKED };
  if (!inScope(item, read.agent)) {
    if (!overflow(item.content.assignees)) return null;
    // An assignee list cut by its page may hide the agent: Repair judges nothing on it.
    return { issue, action: 'unknown', detail: 'the assignees overflow their page' };
  }
  // Rows 1 to 3 are the protections', the run's and the restart's to decide, never Repair's.
  const row = classify(read).row;
  if (row !== 4 && row !== 5) return null;
  return yield* repairClaim(ctx, read);
}

/** The launch key of the item's set thread or, without one, the exact search of the repository's project. */
function* repairClaim(ctx: TickCtx, read: ItemRead): Generator<Op, RepairResult, unknown> {
  const key = launchKeyOf(read.item);
  const named = runThreadOf(read.item);
  const issue = issueName(read.item);
  if (named === '') return yield* searchClaim(ctx, read, key);
  const found = yield* readThreadState(ctx, named, `${repairSubject(ctx, read.item)} thread`);
  if (found.kind === 'unknown') return { issue, action: 'unknown', detail: found.detail };
  if (found.kind === 'missing') return yield* dead(ctx, read, `Run thread ${named} is missing`);
  if (found.thread.title !== key) {
    return yield* stopped(ctx, read, `Run thread ${named} is titled ${found.thread.title}, not ${key}`);
  }
  return found.kind === 'archived'
    ? yield* dead(ctx, read, `Run thread ${named} is archived`)
    : { issue, action: 'ok' };
}

/** The empty "Run thread": the one exact match, the claim's release or work, or the item's stop. */
function* searchClaim(ctx: TickCtx, read: ItemRead, key: string): Generator<Op, RepairResult, unknown> {
  const item = read.item;
  const issue = issueName(item);
  const found = yield* launchSearch(ctx, item.content.repository.nameWithOwner, key, repairSubject(ctx, item));
  switch (found.kind) {
    case 'unknown':
      return { issue, action: 'unknown', detail: found.detail };
    case 'no-project':
      return { issue, action: 'report-only', detail: found.detail };
    case 'ambiguous':
      return yield* stopped(ctx, read, found.detail);
    case 'one':
      return yield* recordThread(ctx, read, found.thread);
    case 'none':
      return yield* noThread(ctx, read);
  }
}

/** Row 9: the one exact match is written to "Run thread" and read back; no thread is launched here. */
function* recordThread(ctx: TickCtx, read: ItemRead, threadId: string): Generator<Op, RepairResult, unknown> {
  const item = read.item;
  const issue = issueName(item);
  const fields = ctx.board.fields;
  if ('gap' in fields) return { issue, action: 'unknown', detail: fields.gap };
  const ref = { repo: item.content.repository.nameWithOwner, issue: item.content.number, projectId: ctx.board.ref.id };
  const written = yield* attempt(`${repairSubject(ctx, item)} record`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) throw new Error(NAMES_OTHER_SERVER);
    // The write's own check of its target field: a "Run thread" someone else wrote stays theirs.
    if (!(await threadStillEmpty(ctx, item))) throw new Error(NO_LONGER_NEEDED);
    await setText(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, fields.runThread, threadId);
    await readBack(ctx.deps.gh, ref, (shown) => (shown.runThread?.text ?? '') === threadId, 'run-thread');
    return true;
  });
  return isFailure(written)
    ? { issue, action: 'failed', detail: written.failed }
    : { issue, action: 'recorded', detail: threadId };
}

/** Rows 10 to 12: no thread, so the branch and its pull requests decide between a release and dead work. */
function* noThread(ctx: TickCtx, read: ItemRead): Generator<Op, RepairResult, unknown> {
  const item = read.item;
  const issue = issueName(item);
  const linked = item.content.linkedBranches;
  if (overflow(linked)) return { issue, action: 'unknown', detail: 'the linked branches overflow their page' };
  const names = linked.nodes.flatMap((branch) => (branch.ref === null ? [] : [branch.ref.name]));
  if (names.length > 1) return yield* stopped(ctx, read, `several linked branches: ${names.join(' ')}`);
  if (names.length === 0) {
    const closing = item.content.closedByPullRequestsReferences;
    if (closing.nodes.some((pr) => !pr.isCrossRepository)) return yield* dead(ctx, read, 'work without a thread');
    // A cut closing list cannot establish that no pull request closes the issue: a release could delete its work.
    if (overflow(closing)) return { issue, action: 'unknown', detail: 'the closing pull requests overflow their page' };
    return yield* release(ctx, read, null);
  }
  const verdict = yield* branchVerdict(ctx, read, names[0]!);
  if (verdict.kind === 'unknown' || verdict.kind === 'report-only')
    return { issue, action: verdict.kind, detail: verdict.detail };
  if (verdict.kind === 'work') return yield* dead(ctx, read, 'work without a thread');
  return yield* release(ctx, read, names[0]!, verdict.head);
}

/** What the branch checks decided for one linked branch: clear, with work, or why nothing may be decided. */
type BranchVerdict =
  | { kind: 'clear'; head: string | null }
  | { kind: 'work' }
  | { kind: 'unknown'; detail: string }
  | { kind: 'report-only'; detail: string };

/** The two branch checks of a release: commits beyond the default branch, and pull requests from the branch. */
function* branchVerdict(ctx: TickCtx, read: ItemRead, branch: string): Generator<Op, BranchVerdict, unknown> {
  const item = read.item;
  const repo = item.content.repository.nameWithOwner;
  const subject = repairSubject(ctx, item);
  const facts = yield* attempt(`${subject} repository`, () => readRepo(ctx.deps.gh, repo));
  if (isFailure(facts)) return { kind: 'unknown', detail: facts.failed };
  if ('unreadable' in facts) return { kind: 'report-only', detail: `the repository ${repo} cannot be read` };
  if (facts.defaultBranch === null)
    return { kind: 'report-only', detail: `the repository ${repo} has no default branch` };
  // The head is read before the comparison, so a push between the two is a moved branch the delete refuses, never
  // the accepted baseline; a branch that is already gone is no branch to delete at all.
  const head = yield* attempt(`${subject} head`, () => remoteHead(ctx.deps.gh, repo, branch));
  if (isFailure(head)) return { kind: 'unknown', detail: head.failed };
  const compare =
    head === null
      ? { aheadBy: 0 }
      : yield* attempt(`${subject} compare`, () => compareChanges(ctx.deps.gh, repo, facts.defaultBranch!, branch));
  if (isFailure(compare)) return { kind: 'unknown', detail: compare.failed };
  // A deleted ref can still be the source of a pull request.
  const pulls = yield* attempt(`${subject} pulls`, () =>
    countPulls(ctx.deps.gh, repo, item.content.repository.owner.login, branch),
  );
  if (isFailure(pulls)) return { kind: 'unknown', detail: pulls.failed };
  if (compare.aheadBy > 0 || pulls > 0) return { kind: 'work' };
  return { kind: 'clear', head };
}

/** How many pull requests, in any state, come from `owner:branch`. */
async function countPulls(gh: Caller, repo: string, owner: string, branch: string): Promise<number> {
  const r = await gh(['api', `repos/${repo}/pulls?state=all&head=${owner}:${branch}`]);
  if (r.code !== 0) fail('gh api pulls', r);
  let body: unknown;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    throw new Error('gh api pulls: exit 0: output is not JSON');
  }
  if (!Array.isArray(body)) throw new Error('gh api pulls: exit 0: the answer is not a list');
  return body.length;
}

/**
 * One release write: what it does, whether the item still needs it, the read-back that confirms it, and the check
 * that the field still holds the very value the release decided on.
 */
interface ReleaseWrite {
  what: string;
  needed: boolean;
  /** Whether the fresh item still holds the value this write means to clear or delete. */
  still: (fresh: BoardItem) => boolean;
  write: () => Promise<unknown>;
  back: () => Promise<unknown>;
}

/** The release writes of the item's claim, in the spec's order, each skipped when the item already holds its target. */
function releaseWrites(
  ctx: TickCtx,
  read: ItemRead,
  branch: string | null,
  head: string | null = null,
): ReleaseWrite[] {
  const item = read.item;
  const fields = ctx.board.fields;
  if ('gap' in fields) return [];
  const repo = item.content.repository.nameWithOwner;
  const ref = { repo, issue: item.content.number, projectId: ctx.board.ref.id };
  const itemRef = { itemId: item.id, projectId: ctx.board.ref.id };
  const at = (field: 'runPhase' | 'attempt' | 'runThread', value: boolean) => () =>
    readBack(ctx.deps.gh, ref, (shown) => (shown[field] === null) === value, field);
  return [
    {
      what: 'delete branch',
      // A branch whose head the decision could not read, or that is already gone, is no branch to delete.
      needed: branch !== null && head !== null,
      still: (fresh) => branch !== null && fresh.content.linkedBranches.nodes.some((b) => b.ref?.name === branch),
      write: () => deleteBranch(ctx.deps.gh, { repo, branch: branch! }),
      back: async () => {
        await readBack(
          ctx.deps.gh,
          ref,
          (shown) => !shown.content.linkedBranches.nodes.some((b) => b.ref?.name === branch),
          'branch',
        );
      },
    },
    {
      what: 'clear Run phase',
      needed: item.runPhase !== null,
      still: (fresh) => fresh.runPhase?.name === item.runPhase?.name,
      write: () => clearField(ctx.deps.gh, itemRef, fields.runPhase),
      back: at('runPhase', true),
    },
    {
      what: 'clear Attempt',
      needed: item.attempt !== null,
      still: (fresh) => (fresh.attempt?.number ?? null) === (item.attempt?.number ?? null),
      write: () => clearField(ctx.deps.gh, itemRef, fields.attempt),
      back: at('attempt', true),
    },
    {
      what: 'Status Ready',
      needed: item.status?.name === 'In progress',
      still: (fresh) => fresh.status?.name === item.status?.name && fresh.status?.updatedAt === item.status?.updatedAt,
      write: () => setOption(ctx.deps.gh, itemRef, fields.status, fields.ready),
      back: () => readBack(ctx.deps.gh, ref, (shown) => shown.status?.name === 'Ready', 'status'),
    },
    {
      what: 'clear Run thread',
      needed: item.runThread !== null,
      still: (fresh) => (fresh.runThread?.text ?? null) === (item.runThread?.text ?? null),
      write: () => clearField(ctx.deps.gh, itemRef, fields.runThread),
      back: at('runThread', true),
    },
    {
      what: 'unassign',
      needed: assignedTo(item, read.agent),
      // The agent still among the same assignees; someone else's assignment is no target of this release.
      still: (fresh) =>
        assignedTo(fresh, read.agent) && fresh.content.assignees.nodes.length === item.content.assignees.nodes.length,
      write: () => removeAgent(ctx.deps.gh, repo, item.content.number, read.agent),
      back: () =>
        readBack(
          ctx.deps.gh,
          ref,
          (shown) => !shown.content.assignees.nodes.some((a) => a.login === read.agent),
          'assignee',
        ),
    },
  ];
}

/** Row 11: the claimed branch is empty, so the claim is undone in the release order, each write read back. */
function* release(
  ctx: TickCtx,
  read: ItemRead,
  branch: string | null,
  head: string | null = null,
): Generator<Op, RepairResult, unknown> {
  const item = read.item;
  const issue = issueName(item);
  if ('gap' in ctx.board.fields) return { issue, action: 'unknown', detail: ctx.board.fields.gap };
  for (const entry of releaseWrites(ctx, read, branch, head)) {
    if (!entry.needed) continue;
    const done = yield* attempt(`${repairSubject(ctx, item)} release ${entry.what}`, () =>
      guardedRelease(ctx, read, entry, branch, head),
    );
    if (isFailure(done))
      return { issue, action: 'failed', detail: `the release write ${entry.what} failed: ${done.failed}` };
  }
  return { issue, action: 'released', detail: 'released' };
}

/**
 * One release write behind its own fresh checks: the board still ours, the field still at the value the release
 * decided on, and a branch still at the head the decision read.
 */
async function guardedRelease(
  ctx: TickCtx,
  read: ItemRead,
  entry: ReleaseWrite,
  branch: string | null,
  head: string | null,
): Promise<true> {
  const item = read.item;
  if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) throw new Error(NAMES_OTHER_SERVER);
  const fresh = await rereadOne(ctx, item);
  if (fresh === null || runThreadOf(fresh) !== runThreadOf(item) || !entry.still(fresh)) {
    throw new Error(NO_LONGER_NEEDED);
  }
  if (entry.what === 'delete branch' && branch !== null) {
    // The branch may have moved since the decision: only the head it read is the empty branch to delete.
    const moved = await remoteHead(ctx.deps.gh, item.content.repository.nameWithOwner, branch);
    if (head === null || moved !== head) throw new Error(NO_LONGER_NEEDED);
  }
  await entry.write();
  await entry.back();
  return true;
}

/**
 * A dead item: an item run is reported and left. An ended run's verdict is applied first, so an owner's stop, an
 * unreadable stop or an item the owner moved off "In progress" or unassigned never goes to the restart gate; only a
 * dead verdict does, and every other item goes to the gate, which writes its stop.
 */
function* dead(ctx: TickCtx, read: ItemRead, why: string): Generator<Op, RepairResult, unknown> {
  const issue = issueName(read.item);
  if (isPlanningItem(read.item)) return { issue, action: 'skipped', detail: 'item-run' };
  const judged = judgedRun(read);
  if (judged !== null) {
    const verdict = judgeEnded(read, ctx.deps.now());
    const dead = verdict === 'gate' || (verdict === 'stuck' && ctx.stuck(read.item) === 'dead');
    if (!dead) return { issue, action: 'skipped', detail: why };
  }
  yield* ctx.gate(read.item);
  return { issue, action: 'dead', detail: why };
}

/** A stopped item: the label and Repair's comment, or a failed report when the writes did not take. */
function* stopped(ctx: TickCtx, read: ItemRead, reason: string): Generator<Op, RepairResult, unknown> {
  const issue = issueName(read.item);
  const outcome = yield* writeStop(ctx, read.item, reason);
  return { issue, action: outcome === 'written' ? 'stopped' : 'failed', detail: reason };
}
