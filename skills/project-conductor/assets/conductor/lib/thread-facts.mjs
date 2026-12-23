// Generated from modules/execution/src/conductor/lib/thread-facts.mts by scripts/build.mts. Do not edit.
import { itemKind } from './admission.mjs';
import { readRepo, remoteHead } from './board.mjs';
import { CommandError } from './github.mjs';
import { attemptOf, claimedBranch, foreignReason, launchKeyOf, runThreadOf, threadGone } from './items.mjs';
import { applyIn } from './messages.mjs';
import { openWork } from './open-work.mjs';
import { checkPlan } from './plan-check.mjs';
import { readCare } from './pr.mjs';
import { readProjectEntry } from './projects.mjs';
import { taskPulls } from './pulls.mjs';
import { threadShow } from './server.mjs';
import { isIdle } from './thread-table.mjs';

/** How many messages are searched for an apply instruction that was sent already. */
const MESSAGES = 100;

/** What the pull request reads and writes of a task need; a repository that cannot be read throws. */
async function workOf(ctx, store, item, branch) {
  const repo = item.content.repository.nameWithOwner;
  const [canonical, project] = await Promise.all([
    readRepo(ctx.deps.gh, repo),
    readProjectEntry(ctx.deps, store, repo),
  ]);
  if ('unreadable' in canonical || canonical.defaultBranch === null) throw new CommandError(`${repo} cannot be read`);
  if (project === null) throw new CommandError(`no verified T3 project for ${repo}`);
  return {
    board: ctx.board.ref.url,
    projectId: ctx.board.ref.id,
    fields: ctx.board.fields,
    runPhase: item.runPhase?.name ?? null,
    repo,
    issue: item.content.number,
    attempt: attemptOf(item),
    agent: ctx.agent,
    branch,
    defaultBranch: canonical.defaultBranch,
    project,
  };
}

/** The open pull request of the claimed branch in full; a failed read is `unknown` and hides no other fact. */
async function pullOf(deps, work, pulls) {
  const own = pulls.find((pull) => pull.headRefName === work.branch);
  if (own === undefined) return 'none';
  try {
    const read = await readCare(deps, { facts: work, url: own.url, runId: `tick-${work.issue}-${work.attempt}` });
    return read.state === 'open' ? read : 'none';
  } catch {
    return 'unknown';
  }
}

/** Reads what only a task in `plan` with an idle thread needs: the apply instruction, then the plan. */
async function addPlan(deps, facts, work, key) {
  facts.applySent = applyIn((await threadShow(deps.t3, facts.id, MESSAGES)).messages, key);
  if (!facts.applySent && facts.pull === 'none') facts.plan = await checkPlan(deps, work, null);
}

const shownOf = ({ thread }) => (thread !== null && 'thread' in thread ? thread.thread : null);

/** The facts without the open work of the worktree, which is read only once these are known. */
async function readClaim(ctx, store, claim) {
  const { deps } = ctx;
  const { item } = claim;
  const thread = claim.thread;
  const repo = item.content.repository.nameWithOwner;
  const shown = shownOf(claim);
  const live = thread.kind === 'live' && !threadGone(item, thread);
  const facts = {
    item: itemKind(item),
    runPhase: item.runPhase?.name ?? null,
    id: runThreadOf(item),
    thread,
    applySent: false,
    foreign: live ? await foreignReason(deps, store, item, shown) : null,
  };
  const branch = claimedBranch(item, repo) ?? shown?.branch ?? null;
  const head = branch === null ? null : await remoteHead(deps.gh, repo, branch);
  const read = { facts, work: null, pulls: [], head, lastActivityAt: shown?.lastActivityAt ?? null };
  if (facts.item !== null || facts.foreign !== null) return read;
  facts.pull = 'none';
  if (branch === null) return read;
  const work = await workOf(ctx, store, item, branch);
  const pulls = await taskPulls(deps, work, shown);
  facts.pull = await pullOf(deps, work, pulls);
  if (live && facts.runPhase === 'plan' && isIdle(shown)) await addPlan(deps, facts, work, launchKeyOf(item));
  return { ...read, work, pulls };
}

/** Whether the worktree of the thread may hold the work: an own, idle thread that was not stopped and has no pull request. */
function mayHoldWork({ facts }, shown) {
  const { thread, foreign, pull } = facts;
  if (shown === null || thread.kind !== 'live' || foreign !== null) return false;
  return isIdle(shown) && shown.newestTurn !== 'stopped' && (pull === 'none' || pull === undefined);
}

/** Everything the thread table and the pull request steps read about one claim. A failed read throws. */
export async function readFacts(ctx, store, claim) {
  const read = await readClaim(ctx, store, claim);
  const shown = shownOf(claim);
  if (mayHoldWork(read, shown)) {
    read.facts.open = await openWork(ctx.deps, shown.worktreePath, launchKeyOf(claim.item));
  }
  return read;
}
