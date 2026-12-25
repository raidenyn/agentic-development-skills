// Generated from modules/execution/src/conductor/lib/repair.mts by scripts/build.mts. Do not edit.
import {
  clearField,
  compareChanges,
  deleteBranch,
  readBack,
  readRepo,
  remoteHead,
  removeAgent,
  rereadIssue,
  setOption,
  setText,
} from './board.mjs';
import { fail } from './github.mjs';
import {
  assignedTo,
  attemptOf,
  claimedBranch,
  hasTraces,
  inWork,
  issueName,
  runThreadOf,
  searchThread,
  threadGone,
} from './items.mjs';
import { leftBranchReason, localBranch } from './launch.mjs';
import { linkedNames } from './snapshot.mjs';
import { restartNeed, tellOwner } from './notices.mjs';
import { attempt, isFailure } from './ops.mjs';
import { stillOurs } from './preflight.mjs';
import { readProjectEntry } from './projects.mjs';
import { boardKey } from './run-key.mjs';

/** Why a write is refused: the board stopped naming this server after the phase decided. */
const NAMES_OTHER_SERVER = 'the board no longer names this server';
/** Why a write is refused: a fresh read shows its target field already written, so the write is someone else's. */
const NO_LONGER_NEEDED = 'the write is no longer needed on the fresh read';
/** What a claim is called whose branch or pull request holds work that no thread owns. */
const WORK = 'work without a thread';

/** The item as the board holds it now, for a write's own check; a missing or duplicated item is no item. */
async function rereadOne(ctx, item) {
  const { items } = await rereadIssue(
    ctx.deps.gh,
    item.content.repository.nameWithOwner,
    item.content.number,
    ctx.board.ref.id,
  );
  return items.length === 1 ? items[0] : null;
}

/** Whether a connection's list was cut: a page holds fewer nodes than the total the read counts. */
function overflow(connection) {
  return connection.totalCount > connection.nodes.length;
}

/** The subject every step of one item's Repair carries: the phase's name, kept apart from Settle's steps. */
function repairSubject(ctx, item) {
  return `repair ${issueName(item)} ${boardKey(ctx.board.ref.url)}`;
}

/** What Repair decided for one claim; a null result is an item another phase judges. */

/**
 * Repair: the agent's claims whose thread was never recorded, or whose recorded one is gone. It records the thread the
 * launch key finds, releases a claim that has nothing, and tells the owner about everything else.
 */
export function* repair(ctx) {
  const results = [];
  for (const claim of ctx.claimed) {
    const { item, thread } = claim;
    if (item.content.state !== 'OPEN') continue;
    if (thread !== null && !threadGone(item, thread) && thread.kind !== 'unknown') continue;
    const decided = yield* thread === null && !hasTraces(item) ? untraced(ctx, item) : repairClaim(ctx, claim);
    if (decided === null) continue;
    const result = { issue: issueName(item), ...decided };
    results.push(result);
    ctx.notes = [...(ctx.notes ?? []), `repair ${result.issue}: ${result.action}: ${result.detail}`];
  }
  return results;
}

/** One notice about a claim nothing may be written for. */
function* tell(ctx, item, notice) {
  yield* tellOwner(ctx, 'repair', item, { attempt: attemptOf(item), thread: runThreadOf(item) || null, ...notice });
  return { action: 'notice', detail: notice.text };
}

/**
 * Whether the conductor's assignment is all there is: a Ready issue with no claim, no branch and no pull request of its
 * repository. A list cut at its page counts as holding one.
 */
function onlyAssigned(item) {
  const { linkedBranches, closedByPullRequestsReferences: closing } = item.content;
  if (item.status?.name !== 'Ready' || hasTraces(item) || runThreadOf(item) !== '') return false;
  if (overflow(linkedBranches) || overflow(closing)) return false;
  return linkedNames(item).length === 0 && !closing.nodes.some((pr) => !pr.isCrossRepository);
}

/**
 * An issue assigned to the agent that shows no claim. A claim that broke off at its first write, or a release at its
 * last, leaves it Ready: the agent is taken off. Any other one is a person's, who works on it by hand: nothing is
 * written, searched or sent for it.
 */
function* untraced(ctx, item) {
  if (!onlyAssigned(item)) return { action: 'report-only', detail: 'the item shows no claim' };
  const entry = unassignWrite(ctx, item);
  const write = { ...entry, still: (fresh) => onlyAssigned(fresh) && entry.still(fresh) };
  const done = yield* attempt(`${repairSubject(ctx, item)} unassign`, () =>
    guardedRelease(ctx, item, write, null, null),
  );
  if (isFailure(done)) return { action: 'failed', detail: `the write unassign failed: ${done.failed}` };
  return { action: 'released', detail: 'the agent was taken off the assignees' };
}

/** The claim's launch key decides: its one thread, no thread, or a doubt. */
function* repairClaim(ctx, claim) {
  const { item, thread } = claim;
  if (thread?.kind === 'unknown' && !threadGone(item, thread)) return { action: 'unknown', detail: thread.detail };
  const linked = item.content.linkedBranches;
  if (overflow(linked)) return { action: 'unknown', detail: 'the linked branches overflow their page' };
  const names = linked.nodes.flatMap((branch) => (branch.ref === null ? [] : [branch.ref.name]));
  if (names.length > 1) return yield* unclear(ctx, item, `several linked branches: ${names.join(', ')}`);
  const old = thread !== null && 'thread' in thread ? thread.thread.branch : null;
  const branch = claimedBranch(item, item.content.repository.nameWithOwner) ?? old;
  const found = yield* attempt(`${repairSubject(ctx, item)} search`, (io) =>
    searchThread(ctx.deps, io.store, item, branch),
  );
  if (isFailure(found)) return { action: 'unknown', detail: found.failed };
  if (found.kind === 'one') return yield* recordThread(ctx, item, found.thread.id);
  if (found.kind === 'unclear') return yield* unclear(ctx, item, found.reason);
  if (found.kind === 'no-project') return { action: 'report-only', detail: found.reason };
  if (found.kind === 'unknown') return { action: 'unknown', detail: found.reason };
  // A recorded thread that is gone was a real one: its claim is the thread table's, and is never released.
  return thread === null ? yield* noThread(ctx, item, names[0] ?? null) : null;
}

/** A doubt only the owner can settle. */
function* unclear(ctx, item, why) {
  return yield* tell(ctx, item, {
    key: `repair ${why}`,
    reason: 'the thread of the task is not clear',
    need: 'leave one thread and one linked branch for the task, or write the id of its thread to "Run thread"',
    text: why,
  });
}

/** The one match is written to "Run thread" and read back, while the item is still in work. */
function* recordThread(ctx, item, threadId) {
  if (!inWork(item)) return { action: 'report-only', detail: `its thread ${threadId} is not recorded` };
  const fields = ctx.board.fields;
  if ('gap' in fields) return { action: 'unknown', detail: fields.gap };
  const ref = { repo: item.content.repository.nameWithOwner, issue: item.content.number, projectId: ctx.board.ref.id };
  const written = yield* attempt(`${repairSubject(ctx, item)} record`, async () => {
    if (!(await stillOurs(ctx.deps, ctx.board.ref.id))) throw new Error(NAMES_OTHER_SERVER);
    // The write's own check: a "Run thread" someone else wrote stays theirs, and so does an item the owner moved.
    const fresh = await rereadOne(ctx, item);
    if (fresh === null || runThreadOf(fresh) !== runThreadOf(item) || !inWork(fresh)) {
      throw new Error(NO_LONGER_NEEDED);
    }
    await setText(ctx.deps.gh, { itemId: item.id, projectId: ctx.board.ref.id }, fields.runThread, threadId);
    await readBack(ctx.deps.gh, ref, (shown) => runThreadOf(shown) === threadId, 'run-thread');
    return true;
  });
  return isFailure(written) ? { action: 'failed', detail: written.failed } : { action: 'recorded', detail: threadId };
}

/** No thread was ever recorded or found: the branch and its pull requests decide between a release and work. */
function* noThread(ctx, item, branch) {
  if (branch === null) {
    const closing = item.content.closedByPullRequestsReferences;
    if (closing.nodes.some((pr) => !pr.isCrossRepository)) return yield* work(ctx, item);
    // A cut closing list cannot establish that no pull request closes the issue: a release could delete its work.
    if (overflow(closing)) return { action: 'unknown', detail: 'the closing pull requests overflow their page' };
    return yield* release(ctx, item, null);
  }
  const verdict = yield* branchVerdict(ctx, item, branch);
  if (verdict.kind === 'work') return yield* work(ctx, item);
  if (verdict.kind !== 'clear') return { action: verdict.kind, detail: verdict.detail };
  const left = yield* attempt(`${repairSubject(ctx, item)} local`, async (io) => {
    const project = await readProjectEntry(ctx.deps, io.store, item.content.repository.nameWithOwner);
    if (project === null) throw new Error('the T3 project of the repository is gone');
    return { reason: leftBranchReason(branch, await localBranch(ctx.deps, project, branch)) };
  });
  if (isFailure(left)) return { action: 'unknown', detail: left.failed };
  if (left.reason === null) return yield* release(ctx, item, branch, verdict.head);
  // A start opens a thread only when the branch is not here: its thread may live under a title the owner changed.
  return yield* tell(ctx, item, {
    key: `unrecorded ${branch}`,
    reason: 'the thread of the task was never recorded',
    need: 'write the id of its thread to "Run thread" or give it back its title; when there is no such thread, remove the worktree and the local branch',
    text: left.reason,
  });
}

/** Work that no thread owns is kept; only an item in progress is the agent's to ask about. */
function* work(ctx, item) {
  if (!inWork(item)) return { action: 'report-only', detail: WORK };
  const { repository, number } = item.content;
  return yield* tell(ctx, item, {
    key: WORK,
    reason: WORK,
    need: restartNeed(ctx.board.ref.url, repository.nameWithOwner, number, attemptOf(item) + 1),
    text: WORK,
  });
}

/** What the branch checks decided for one linked branch: clear, with work, or why nothing may be decided. */

/** The two branch checks of a release: commits beyond the default branch, and pull requests from the branch. */
function* branchVerdict(ctx, item, branch) {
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
      : yield* attempt(`${subject} compare`, () => compareChanges(ctx.deps.gh, repo, facts.defaultBranch, branch));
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
async function countPulls(gh, repo, owner, branch) {
  const r = await gh(['api', `repos/${repo}/pulls?state=all&head=${owner}:${branch}`]);
  if (r.code !== 0) fail('gh api pulls', r);
  let body;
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

/** The last write of a release: the agent leaves the assignees, and nobody else does. */
function unassignWrite(ctx, item) {
  const repo = item.content.repository.nameWithOwner;
  const ref = { repo, issue: item.content.number, projectId: ctx.board.ref.id };
  return {
    what: 'unassign',
    needed: assignedTo(item, ctx.agent),
    // The agent still among the same assignees; someone else's assignment is no target of this release.
    still: (fresh) =>
      assignedTo(fresh, ctx.agent) && fresh.content.assignees.nodes.length === item.content.assignees.nodes.length,
    write: () => removeAgent(ctx.deps.gh, repo, item.content.number, ctx.agent),
    back: () => readBack(ctx.deps.gh, ref, (shown) => !assignedTo(shown, ctx.agent), 'assignee'),
  };
}

/**
 * The release writes of the item's claim, in the spec's order, each skipped when the item already holds its target.
 * "Attempt" is cleared after Status, so an item in work that shows no claim is never one of a broken-off release.
 */
function releaseWrites(ctx, item, branch, head = null) {
  const fields = ctx.board.fields;
  if ('gap' in fields) return [];
  const repo = item.content.repository.nameWithOwner;
  const ref = { repo, issue: item.content.number, projectId: ctx.board.ref.id };
  const itemRef = { itemId: item.id, projectId: ctx.board.ref.id };
  const at = (field) => () => readBack(ctx.deps.gh, ref, (shown) => shown[field] === null, field);
  return [
    {
      what: 'delete branch',
      // A branch whose head the decision could not read, or that is already gone, is no branch to delete.
      needed: branch !== null && head !== null,
      still: (fresh) =>
        (fresh.attempt?.number ?? null) === (item.attempt?.number ?? null) &&
        fresh.content.linkedBranches.nodes.some((b) => b.ref?.name === branch),
      write: () => deleteBranch(ctx.deps.gh, { repo, branch: branch }),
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
      what: 'Status Ready',
      needed: inWork(item),
      still: (fresh) => fresh.status?.name === item.status?.name && fresh.status?.updatedAt === item.status?.updatedAt,
      write: () => setOption(ctx.deps.gh, itemRef, fields.status, fields.ready),
      back: () => readBack(ctx.deps.gh, ref, (shown) => shown.status?.name === 'Ready', 'status'),
    },
    {
      what: 'clear Run phase',
      needed: item.runPhase !== null,
      still: (fresh) => fresh.runPhase?.name === item.runPhase?.name,
      write: () => clearField(ctx.deps.gh, itemRef, fields.runPhase),
      back: at('runPhase'),
    },
    {
      what: 'clear Attempt',
      needed: item.attempt !== null,
      still: (fresh) => (fresh.attempt?.number ?? null) === (item.attempt?.number ?? null),
      write: () => clearField(ctx.deps.gh, itemRef, fields.attempt),
      back: at('attempt'),
    },
    unassignWrite(ctx, item),
  ];
}

/** The claimed branch is empty, so the claim is undone in the release order, each write read back. */
function* release(ctx, item, branch, head = null) {
  if ('gap' in ctx.board.fields) return { action: 'unknown', detail: ctx.board.fields.gap };
  for (const entry of releaseWrites(ctx, item, branch, head)) {
    if (!entry.needed) continue;
    const done = yield* attempt(`${repairSubject(ctx, item)} release ${entry.what}`, () =>
      guardedRelease(ctx, item, entry, branch, head),
    );
    if (isFailure(done)) return { action: 'failed', detail: `the release write ${entry.what} failed: ${done.failed}` };
  }
  return { action: 'released', detail: 'released' };
}

/**
 * One release write behind its own fresh checks: the board still ours, the field still at the value the release
 * decided on, and a branch still at the head the decision read.
 */
async function guardedRelease(ctx, item, entry, branch, head) {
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
