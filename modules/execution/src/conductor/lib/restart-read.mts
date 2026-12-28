import { itemKind, itemResume, trustReason } from './admission.mts';
import { launchKeyThreads, readRepo, remoteHead } from './board.mts';
import { readChange } from './change-folder.mts';
import { claimedBranches } from './claim.mts';
import { freshItem } from './fresh-claim.mts';
import { type FreeInput, keptWorktree, readLocal } from './free-branch.mts';
import { CommandError, decodeJson } from './github.mts';
import { attemptOf, foreignReason, issueName, launchKeyOf, runThreadOf, threadGone } from './items.mts';
import { resolveCell } from './models.mts';
import { readProject } from './projects.mts';
import { branchName, launchKey } from './run-key.mts';
import { readThread } from './server.mts';
import { readTried, stateKey } from './states.mts';
import { isIdle } from './thread-table.mts';
import { holdNotice } from './notices.mts';
import type {
  BoardItem,
  Deps,
  ItemKind,
  PullFacts,
  RepoProject,
  Resolved,
  RestartHint,
  RestartPlan,
  Store,
  ThreadRead,
  ThreadShow,
  TickCtx,
} from './conductor.types.mts';

export type RestartCtx = Pick<TickCtx, 'deps' | 'board' | 'settings' | 'agent'>;

/** Ends the reads: nothing was written yet, so a refusal is only its reason. */
function refuse(reason: string): never {
  throw new Error(reason);
}

/** The owner's command for one attempt of an item. */
export function restartCommand(board: string, item: BoardItem, attempt: number): string {
  return `cli.mjs restart --board ${board} ${issueName(item)} attempt ${attempt}`;
}

/** The hinted item of the board, whatever the letter case of its repository. */
export function hintedItem(ctx: Pick<TickCtx, 'board'>, hint: RestartHint): BoardItem | undefined {
  const name = `${hint.repo}#${hint.issue}`.toLowerCase();
  return ctx.board.items.find((item) => issueName(item).toLowerCase() === name);
}

/** The item read fresh, when it is a claim of the agent that a restart may touch. */
async function readItem(ctx: RestartCtx, hint: RestartHint): Promise<BoardItem> {
  if (!Number.isInteger(hint.attempt) || hint.attempt < 2) refuse('the attempt must be a whole number of 2 or more');
  const listed = hintedItem(ctx, hint) ?? refuse('the issue is not on the board');
  const { repository, number } = listed.content;
  const claim = { projectId: ctx.board.ref.id, repo: repository.nameWithOwner, issue: number, agent: ctx.agent };
  const fresh = await freshItem(ctx.deps, claim);
  if (!fresh.ok) refuse(fresh.reason);
  const { item } = fresh;
  const untrusted = trustReason(item, ctx.agent);
  return untrusted === null ? item : refuse(untrusted);
}

/** The repository's default branch and its one T3 project. */
async function readPlace(
  deps: Deps,
  store: Store,
  repo: string,
): Promise<{ defaultBranch: string; project: RepoProject }> {
  const [canonical, project] = await Promise.all([readRepo(deps.gh, repo), readProject(deps, store, repo)]);
  if ('unreadable' in canonical) return refuse(`the repository ${repo} cannot be read`);
  if (canonical.defaultBranch === null) return refuse(`the repository ${repo} has no default branch`);
  if (!canonical.push) return refuse(`the agent has no push permission for ${repo}`);
  if (project === null) return refuse(`no verified T3 project for ${repo}`);
  return { defaultBranch: canonical.defaultBranch, project };
}

/** The claimed branch: the one linked, else the head of the closing pull requests of the repository; null for none. */
function claimed(item: BoardItem): string | null {
  const { linkedBranches, repository } = item.content;
  const step = 'leave one linked branch for the task';
  if (linkedBranches.totalCount > linkedBranches.nodes.length)
    refuse(`the issue has too many linked branches: ${step}`);
  const names = claimedBranches(item, repository.nameWithOwner, true);
  if (names === 'ambiguous') refuse(`pull requests from several branches close the issue: ${step}`);
  if (names.length > 1) refuse(`the issue has several linked branches: ${names.join(', ')}: ${step}`);
  return names[0] ?? null;
}

/** What the thread does that no message may interrupt; null when it is idle. */
export function doing(thread: ThreadShow): string | null {
  if (isIdle(thread)) return null;
  if (thread.pendingRequestCount > 0) return "waits for the owner's answer";
  return thread.activeRunId === null ? 'has background work' : 'still runs a turn';
}

async function readOld(deps: Deps, item: BoardItem): Promise<ThreadRead | null> {
  const id = runThreadOf(item);
  if (id === '') return null;
  const thread = await readThread(deps.t3, id);
  return thread.kind === 'unknown' ? refuse(`the thread ${id} could not be read: ${thread.detail}`) : thread;
}

const shownOf = (thread: ThreadRead | null): ThreadShow | null =>
  thread !== null && 'thread' in thread ? thread.thread : null;

/**
 * Whether the hinted attempt is the next one, or the one a restart that broke off already wrote. Any other is refused
 * with the command that would do.
 */
function checkAttempt(ctx: RestartCtx, item: BoardItem, hint: RestartHint, gone: boolean, title: string | null): void {
  const now = attemptOf(item);
  if (hint.attempt === now + 1) return;
  if (hint.attempt === now && !(gone && title === launchKeyOf(item))) return;
  const command = restartCommand(ctx.board.ref.url, item, now + 1);
  refuse(`"Attempt" is ${now}, so the next restart is attempt ${now + 1}: ${command}`);
}

/** Refuses when a live thread that "Run thread" does not name has the launch key of the attempt before. */
async function checkOther(deps: Deps, item: BoardItem, project: string): Promise<void> {
  const key = launchKeyOf(item);
  const others = (await launchKeyThreads(deps.t3, project, key)).filter((id) => id !== runThreadOf(item));
  if (others.length > 0) {
    refuse(`the thread ${others.join(', ')} is titled ${key} too: write the task's thread to "Run thread"`);
  }
}

/** How many same-repository pull requests come from the branch, and how many of them are open. */
async function readPulls(deps: Deps, repo: string, branch: string): Promise<{ total: number; open: number }> {
  const name = 'gh pr list';
  const args = ['pr', 'list', '--repo', repo, '--head', branch, '--state', 'all'];
  const list = decodeJson(name, await deps.gh([...args, '--json', 'number,state,headRepository']));
  if (!Array.isArray(list)) throw new CommandError(`${name}: exit 0: the answer is not a list`);
  const mine = list.filter((pull) => String(pull?.headRepository?.nameWithOwner ?? '') === repo);
  return { total: mine.length, open: mine.filter((pull) => pull.state === 'OPEN').length };
}

/** Where the new thread goes on: the branch, its remote head and, past the plan, the change to implement. */
interface Resume {
  role: 'plan' | 'implement';
  branch: string;
  head: string | null;
  target: { head: string; change: string; folder: string } | null;
}

async function resumePlan(deps: Deps, item: BoardItem, named: string | null): Promise<Resume> {
  const { number, title, body, repository } = item.content;
  const branch = named ?? branchName({ number, title, body, phase: item.phase?.name ?? null });
  const head = await remoteHead(deps.gh, repository.nameWithOwner, branch);
  if (named === null && head !== null) {
    refuse(`the branch ${branch} exists and is not linked to the issue: link it, or delete it`);
  }
  return { role: 'plan', branch, head, target: null };
}

async function resumeWork(
  deps: Deps,
  repo: string,
  defaultBranch: string,
  phase: string,
  branch: string | null,
): Promise<Resume> {
  if (branch === null) return refuse(`the issue has no claimed branch to resume in ${phase}`);
  const head = await remoteHead(deps.gh, repo, branch);
  if (head === null) return refuse(`the branch ${branch} has no remote head to resume in ${phase}`);
  const { total, open } = await readPulls(deps, repo, branch);
  if (total > 0 && open === 0) refuse(`the branch ${branch} has pull requests and none is open`);
  if (total === 0 && phase === 'care') refuse(`the item is in care and its branch ${branch} has no pull request`);
  const change = await readChange(deps, { repo, defaultBranch }, head);
  if (!change.ok) return refuse(change.reason);
  return { role: 'implement', branch, head, target: { head, change: change.change, folder: change.folder } };
}

function resume(deps: Deps, item: BoardItem, defaultBranch: string, branch: string | null): Promise<Resume> {
  const wrong = itemResume(item);
  if (wrong !== null) refuse(wrong);
  const phase = item.runPhase?.name ?? '';
  if (phase === '' || phase === 'plan') return resumePlan(deps, item, branch);
  if (phase !== 'implement' && phase !== 'care') refuse(`"Run phase" is ${phase}: no attempt resumes there`);
  return resumeWork(deps, item.content.repository.nameWithOwner, defaultBranch, phase, branch);
}

async function modelOf(ctx: RestartCtx, role: Resume['role']): Promise<Resolved> {
  const found = await resolveCell(role, ctx.settings.model[role], ctx.deps.readFile, ctx.deps.t3Home);
  return found.ok ? found.value : refuse(found.gap);
}

function factsOf(ctx: RestartCtx, item: BoardItem, attempt: number, place: Omit<FreeInput, 'pushed' | 'item'>) {
  const facts: PullFacts = {
    board: ctx.board.ref.url,
    projectId: ctx.board.ref.id,
    fields: ctx.board.fields,
    runPhase: item.runPhase?.name ?? null,
    repo: item.content.repository.nameWithOwner,
    issue: item.content.number,
    attempt,
    agent: ctx.agent,
    ...place,
  };
  return facts;
}

/** What a restart needs when the board names no skill for the item's kind. */
function skillGap(kind: ItemKind): string {
  const { reason, need } = holdNotice('no-skill', kind);
  return `${reason}: ${need}`;
}

/** The replacement of a thread that is gone, with everything read that can still refuse it. */
async function planReplace(
  ctx: RestartCtx,
  store: Store,
  item: BoardItem,
  attempt: number,
  place: { defaultBranch: string; project: string; named: string | null },
): Promise<RestartPlan> {
  const { deps } = ctx;
  const { defaultBranch, project, named } = place;
  const { role, branch, head, target } = await resume(deps, item, defaultBranch, named);
  const model = await modelOf(ctx, role);
  const kind = itemKind(item);
  const skill = kind === null ? null : ctx.settings.skill[kind];
  if (kind !== null && skill === null) refuse(skillGap(kind));
  const free: FreeInput = { project, branch, defaultBranch, pushed: head !== null, item: kind !== null };
  const local = await readLocal(deps, free);
  const facts = factsOf(ctx, item, attempt, { project, branch, defaultBranch });
  const kept = kind === null ? null : keptWorktree(await readTried(store, stateKey(facts.repo, facts.issue)));
  return {
    do: 'replace',
    itemId: item.id,
    issueId: item.content.id,
    kind,
    skill,
    facts,
    old: runThreadOf(item) || null,
    attemptSet: attemptOf(item) === attempt,
    model,
    target,
    free,
    createBranch: head === null,
    oldWorktree: kind === null ? null : (local.worktree?.path ?? kept),
  };
}

async function decide(ctx: RestartCtx, store: Store, hint: RestartHint): Promise<RestartPlan> {
  const { deps } = ctx;
  const item = await readItem(ctx, hint);
  const named = claimed(item);
  const { defaultBranch, project } = await readPlace(deps, store, item.content.repository.nameWithOwner);
  const thread = await readOld(deps, item);
  const shown = shownOf(thread);
  const gone = thread === null || threadGone(item, thread);
  if (!gone) {
    const foreign = foreignReason(item, shown!, project);
    if (foreign !== null) refuse(`${foreign}: write the id of the task's own thread to "Run thread"`);
  }
  checkAttempt(ctx, item, hint, gone, shown?.title ?? null);
  if (hint.attempt === attemptOf(item) + 1) await checkOther(deps, item, project.folder);
  if (!gone) return { do: 'continue', item, thread: runThreadOf(item), busy: doing(shown!) };
  const busy = shown === null ? null : doing(shown);
  if (busy !== null) refuse(`the old thread ${shown!.id} ${busy}: end that first`);
  return planReplace(ctx, store, item, hint.attempt, { defaultBranch, project: project.folder, named });
}

/** What the owner's restart comes to, from reads alone; a read that fails refuses it like a condition that does. */
export async function planRestart(ctx: RestartCtx, store: Store, hint: RestartHint): Promise<RestartPlan> {
  try {
    return await decide(ctx, store, hint);
  } catch (error) {
    return { do: 'refuse', reason: error instanceof Error ? error.message : String(error) };
  }
}

/** The launch key of the attempt the plan makes. */
export const planKey = ({ facts }: { facts: PullFacts }): string => launchKey(facts.repo, facts.issue, facts.attempt);
