// Generated from modules/execution/src/conductor/lib/claim.mts by scripts/build.mts. Do not edit.
import { createHash } from 'node:crypto';
import { ADMISSION_ROLES, itemKind, overflowNames, takenReasons, trustReason } from './admission.mjs';
import {
  agentLogin,
  assignAgent,
  createBranch,
  launchKeyThreads,
  readBack,
  readBoard,
  readBoardItems,
  readReadmeById,
  readRepo,
  rereadIssue,
  setNumber,
  setOption,
  setText,
} from './board.mjs';
import { fail } from './github.mjs';
import { leftBranchReason, localBranch } from './launch.mjs';
import { resolveCell } from './models.mjs';
import { countInProgress } from './ready.mjs';
import { branchName, launchKey } from './run-key.mjs';
import { runLine } from './run-kind.mjs';
import { environmentId } from './server.mjs';
import { gapMessage, maxParallelOf, namesServer, parseSettings } from './settings.mjs';
import {
  expectedSnapshot,
  GUARD_FIELDS,
  holds,
  linkedNames,
  show,
  snapshotOf,
  sortedSet,
  transitionSpec,
} from './snapshot.mjs';

const TASK_KEY = /^<!-- task: [a-z0-9-]+\/[a-z0-9-]+\/[0-9]+ -->$/;
const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const BODY_CHANGED = 'the issue body changed since the look';
/** The reason of a start refused because the board is full. */
export const NO_SLOT = 'no free slot';

/** Whether `url` names `github.com/<repo>`: host and path only, case ignored; credentials are dropped. */
export function originMatches(url, repo) {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/\s]*@)?([^/:\s]+)[:/](.+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m !== null && m[1].toLowerCase() === 'github.com' && m[2].toLowerCase() === repo.toLowerCase();
}

const NO_ORIGIN_ANSWERS = [/No such remote/, /not a git repository/, /cannot change to/];

/** Whether the folder's origin names the repository; a folder with no origin does not, and any other git failure throws. */
async function originOf(deps, folder, repo) {
  const r = await deps.git(['-C', folder, 'remote', 'get-url', 'origin']);
  if (r.code === 0) return originMatches(r.stdout, repo);
  if (r.code !== null && !r.timedOut && NO_ORIGIN_ANSWERS.some((p) => p.test(r.stderr))) return false;
  fail('git remote get-url', r);
}

async function threadsOf(deps, folder, key) {
  try {
    return await launchKeyThreads(deps.t3, folder, key);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** The look's reads without the thread search and the models. The origin URL never leaves it: only whether it names the repository. */
async function readAdmission(deps, input) {
  const { board, repo, issue, project } = input;
  const [boardRead, env, canonical, agent, matches] = await Promise.all([
    readBoard(deps.gh, board),
    environmentId(deps.readFile, deps.t3Home),
    readRepo(deps.gh, repo),
    agentLogin(deps.gh),
    originOf(deps, project, repo),
  ]);
  const { items, editIds, edits, editsComplete } = await rereadIssue(deps.gh, repo, issue, boardRead.projectId);
  return {
    settings: parseSettings(boardRead.readme),
    environmentId: env,
    items,
    editIds,
    edits,
    editsComplete,
    repo: canonical,
    agent,
    fields: boardRead.fields,
    projectId: boardRead.projectId,
    originMatches: matches,
  };
}

/** Every read of the look: the admission reads, then the models and the launch key's threads. */
export async function readLook(deps, input) {
  const base = await readAdmission(deps, input);
  const settings = base.settings.settings;
  const cell = (role) => resolveCell(role, settings.model[role], deps.readFile, deps.t3Home);
  const [plan, implement, threads] = await Promise.all([
    cell('plan'),
    cell('implement'),
    threadsOf(deps, input.project, launchKey(input.repo, input.issue, input.attempt)),
  ]);
  return { ...base, models: { plan, implement }, threads };
}

const itemOf = (r) => (r.items.length === 1 ? r.items[0] : undefined);
const firstLine = (body) => (body.split('\n')[0] ?? '').replace(/\r$/, '');
const phaseOf = (item) => item.phase?.name ?? null;

function checkSettings(r) {
  const gap = r.settings.gaps[0];
  if (gap !== undefined) return `settings gap: ${gapMessage(gap)}`;
  if (!namesServer(r.settings.settings, r.environmentId)) {
    return `the board names another conductor: ${r.settings.settings.conductor ?? 'none'}`;
  }
  return null;
}

function checkItemKind(r) {
  const item = itemOf(r);
  if (item === undefined)
    return r.items.length === 0 ? 'item not on the board' : 'issue sits on the board more than once';
  if (item.isArchived) return 'item archived';
  if (item.content.state !== 'OPEN') return 'issue is closed';
  const line = firstLine(item.content.body);
  if (!TASK_KEY.test(line) && !PLAN_KEY.test(line)) return 'no task key on the first line';
  return null;
}

function checkBlockers(r) {
  const open = itemOf(r).content.blockedBy.nodes.filter((b) => b.state === 'OPEN');
  return open.length > 0 ? `blocker open: ${open.map((b) => `#${b.number}`).join(', ')}` : null;
}

function checkReady(r, input) {
  const status = itemOf(r).status;
  if (status?.name !== 'Ready') return 'Status is not Ready';
  return status.updatedAt === input.ready ? null : `ready stamp changed: ${status.updatedAt}`;
}

function checkOverflow(r) {
  const over = overflowNames(itemOf(r));
  return over.length > 0 ? `overflow: ${over.join(',')}` : null;
}

function checkTaken(r) {
  const taken = takenReasons(itemOf(r), false);
  return taken.length > 0 ? `taken: ${taken.join(',')}` : null;
}

function checkTrust(r) {
  return trustReason(itemOf(r), r.agent);
}

function checkRunLine(r) {
  const item = itemOf(r);
  return itemKind(item) !== null && runLine(item.content.body) === null ? 'no run line on the second line' : null;
}

function checkRepository(r, input) {
  if ('unreadable' in r.repo) return `repository unreadable: ${input.repo}`;
  if (r.repo.nameWithOwner !== input.repo)
    return `repository spelled ${input.repo}, not ${r.repo.nameWithOwner} as GitHub has it`;
  if (r.repo.defaultBranch === null) return 'no default branch';
  return r.repo.push ? null : 'no push permission';
}

function checkFields(r) {
  return 'gap' in r.fields ? `field gap: ${r.fields.gap}` : null;
}

function checkOrigin(r, input) {
  return r.originMatches ? null : `origin does not name github.com/${input.repo}`;
}

const BASE_CHECKS = [
  checkSettings,
  checkItemKind,
  checkBlockers,
  checkReady,
  checkOverflow,
  checkTaken,
  checkTrust,
  checkRunLine,
  checkRepository,
  checkFields,
  checkOrigin,
];

function firstFailure(read, input) {
  for (const check of BASE_CHECKS) {
    const failed = check(read, input);
    if (failed !== null) return failed;
  }
  return null;
}

function modelGap(r) {
  for (const role of ADMISSION_ROLES) {
    const outcome = r.models[role];
    if (!outcome.ok) return `${role} model: ${outcome.gap}`;
  }
  return null;
}

function threadGap(r, input) {
  if (!Array.isArray(r.threads)) return `thread search failed: ${r.threads.error}`;
  return r.threads.length > 0 ? `taken: thread ${launchKey(input.repo, input.issue, input.attempt)}` : null;
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function factsOf(r, input) {
  const item = itemOf(r);
  const repo = r.repo;
  const phase = phaseOf(item);
  const branch = branchName({
    number: item.content.number,
    title: item.content.title,
    body: item.content.body,
    phase,
  });
  const kind = itemKind(item);
  return {
    itemId: item.id,
    issueId: item.content.id,
    projectId: r.projectId,
    repo: repo.nameWithOwner,
    owner: repo.owner,
    issue: input.issue,
    attempt: input.attempt,
    agent: r.agent,
    defaultBranch: repo.defaultBranch,
    branch,
    launchKey: launchKey(input.repo, input.issue, input.attempt),
    project: input.project,
    ...(kind === null ? {} : { item: kind, skill: runLine(item.content.body) }),
    fields: r.fields,
    revision: { bodySha256: sha256(item.content.body), lastEditId: r.editIds[0] ?? null },
    before: snapshotOf(item, linkedNames(item)),
  };
}

/** The look's decision: the first failing check as `reason`, or the claim facts alone (no body, no edit history). */
export function judgeLook(read, input) {
  const reason = firstFailure(read, input) ?? modelGap(read) ?? threadGap(read, input);
  return reason === null ? { ok: true, facts: factsOf(read, input) } : { ok: false, reason };
}

/** The claimed branch (design D6, the branch field after the pull request), or `'ambiguous'`. */
export function claimedBranches(item, repo, branchDone) {
  const linked = linkedNames(item);
  if (linked.length > 0) return linked;
  if (!branchDone) return [];
  const closing = item.content.closedByPullRequestsReferences;
  if (closing.totalCount > closing.nodes.length) return 'ambiguous';
  const own = closing.nodes.filter((p) => !p.isCrossRepository && p.headRepository?.nameWithOwner === repo);
  const heads = sortedSet(own.map((p) => p.headRefName));
  return heads.length > 1 ? 'ambiguous' : heads;
}

/** The board, the issue and the readme read again, judged against the facts with the writes made so far. */
async function freshReason(deps, facts, done, closedOk = false) {
  const [readme, env, { items, editIds }] = await Promise.all([
    readReadmeById(deps.gh, facts.projectId),
    environmentId(deps.readFile, deps.t3Home),
    rereadIssue(deps.gh, facts.repo, facts.issue, facts.projectId),
  ]);
  const item = items[0];
  if (items.length !== 1 || item === undefined) return 'the issue is not on the board exactly once';
  return (
    checkSettings({ settings: parseSettings(readme), environmentId: env }) ??
    identityReason(item, editIds, facts, closedOk) ??
    fieldReason(snapshotOf(item, linkedNames(item)), expectedSnapshot(facts, done), item.content.state !== 'OPEN')
  );
}

function identityReason(item, editIds, facts, closedOk) {
  if (item.id !== facts.itemId || item.content.id !== facts.issueId) return 'not the claimed item';
  if (item.isArchived) return 'item archived';
  if (item.content.state !== 'OPEN' && !closedOk) return 'issue is closed';
  const same = sha256(item.content.body) === facts.revision.bodySha256;
  return same && (editIds[0] ?? null) === facts.revision.lastEditId ? null : BODY_CHANGED;
}

/** The first claim field that is not at the value the earlier writes left; a closed issue's Status is GitHub's to move. */
function fieldReason(actual, expected, closed) {
  for (const [field, label] of GUARD_FIELDS) {
    if (closed && field === 'status') continue;
    if (holds(field, actual, expected[field], expected.statusStamp)) continue;
    return `${label} is ${show(actual[field])}, expected ${show(expected[field])}`;
  }
  return null;
}

const WRITES = {
  assign: (gh, f) => assignAgent(gh, f.repo, f.issue, f.agent),
  status: (gh, f) => setOption(gh, f, f.fields.status, f.fields.inProgress),
  attempt: (gh, f) => setNumber(gh, f, f.fields.attempt, f.attempt),
  phase: (gh, f) => setOption(gh, f, f.fields.runPhase, f.fields.plan),
  branch: (gh, f) => createBranch(gh, f),
};
/** The claim writes in the order conductor-rules' "Claim order" fixes. */
const ORDER = ['assign', 'status', 'attempt', 'phase', 'branch'];
/** Every claim write as done: what the board shows before the thread is recorded. */
const CLAIMED = ORDER.map((t) => ({ t }));

async function readWritten(deps, facts, spec) {
  const made = (item) => holds(spec.field, snapshotOf(item, linkedNames(item)), spec.target, null);
  await readBack(deps.gh, facts, made, spec.t);
}

/** Makes the claim writes, each on its own fresh read; the reason of the first that may not be made, or null. */
async function writeClaim(deps, facts) {
  const done = [];
  for (const t of ORDER) {
    const reason = await freshReason(deps, facts, done);
    if (reason !== null) return reason;
    await WRITES[t](deps.gh, facts);
    await readWritten(deps, facts, transitionSpec(t, facts));
    done.push({ t });
  }
  return null;
}

/** Whether every slot of the board is in use, on a fresh read. */
async function boardFull(deps, board, settings) {
  const { items } = await readBoardItems(deps, board);
  return countInProgress(items) >= maxParallelOf(settings);
}

/**
 * Looks at the item and claims it: every check first, then a free slot, then a branch name that is free on this
 * machine, then the five writes. A failed read or write throws; what was written stays, and Repair decides about it.
 */
export async function claimItem(deps, input) {
  const read = await readLook(deps, input);
  const judged = judgeLook(read, input);
  if (!judged.ok) return { ok: false, end: 'stopped', reason: judged.reason };
  const { facts } = judged;
  const settings = read.settings.settings;
  if (await boardFull(deps, input.board, settings)) return { ok: false, end: 'skipped', reason: NO_SLOT };
  const left = leftBranchReason(facts.branch, await localBranch(deps, facts.project, facts.branch));
  if (left !== null) return { ok: false, end: 'stopped', reason: left, leftBranch: facts.branch };
  const reason = await writeClaim(deps, facts);
  if (reason !== null) return { ok: false, end: 'stopped', reason };
  const plan = read.models.plan;
  return { ok: true, facts, settings, plan: plan.value };
}

/** Writes the opened thread to "Run thread" while the claim stands; the reason it was refused, or null. */
export async function recordThread(deps, facts, thread) {
  // An item run may close its issue in the seconds after its thread started.
  const reason = await freshReason(deps, facts, CLAIMED, facts.item !== undefined);
  if (reason !== null) return reason;
  await setText(deps.gh, facts, facts.fields.runThread, thread);
  await readWritten(deps, facts, transitionSpec('run-thread', facts, thread));
  return null;
}
