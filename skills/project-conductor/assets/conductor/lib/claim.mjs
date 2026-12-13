// Generated from src/conductor/lib/claim.mts by scripts/build.mts. Do not edit.
import { createHash } from 'node:crypto';
import { agentLogin, launchKeyThreads, readBoard, readRepo, rereadIssue } from './board.mjs';
import { launchKey, branchName } from './run-key.mjs';
import { resolveCell } from './models.mjs';
import { environmentId } from './server.mjs';
import { gapMessage, namesServer, parseSettings } from './settings.mjs';

const TASK_KEY = /^<!-- task: [a-z0-9-]+\/[a-z0-9-]+\/[0-9]+ -->$/;
const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const TRUSTED_ASSOCIATIONS = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const OVERFLOW_LISTS = ['assignees', 'labels', 'blockedBy', 'linkedBranches', 'closedByPullRequestsReferences'];
const BODY_CHANGED = 'the issue body changed since the look';

/** Whether `url` names `github.com/<repo>`: host and path only, case ignored; credentials are dropped. */
export function originMatches(url, repo) {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/\s]*@)?([^/:\s]+)[:/](.+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m !== null && m[1].toLowerCase() === 'github.com' && m[2].toLowerCase() === repo.toLowerCase();
}

async function originOf(deps, folder, repo) {
  const r = await deps.git(['-C', folder, 'remote', 'get-url', 'origin']);
  return r.code === 0 && originMatches(r.stdout, repo);
}

async function threadsOf(deps, folder, key) {
  try {
    return await launchKeyThreads(deps.t3, folder, key);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Every read of the look. The origin URL never leaves it: only whether it names the repository. */
export async function readLook(deps, input) {
  const { board, repo, issue, attempt, project } = input;
  const [boardRead, env, canonical, agent, matches] = await Promise.all([
    readBoard(deps.gh, board),
    environmentId(deps.readFile, deps.t3Home),
    readRepo(deps.gh, repo),
    agentLogin(deps.gh),
    originOf(deps, project, repo),
  ]);
  const settings = parseSettings(boardRead.readme);
  const { items, editIds } = await rereadIssue(deps.gh, repo, issue, boardRead.projectId);
  const cell = (role) => resolveCell(role, settings.settings.model[role], deps.readFile, deps.t3Home);
  const [plan, implement, switcher, threads] = await Promise.all([
    cell('plan'),
    cell('implement'),
    cell('switch'),
    threadsOf(deps, project, launchKey(repo, issue, attempt)),
  ]);
  return {
    settings,
    environmentId: env,
    items,
    editIds,
    repo: canonical,
    agent,
    fields: boardRead.fields,
    projectId: boardRead.projectId,
    originMatches: matches,
    models: { plan, implement, switch: switcher },
    threads,
  };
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

function checkPhase(r) {
  const item = itemOf(r);
  if (phaseOf(item) === 'Outline') return 'Phase Outline';
  if (phaseOf(item) === 'Planning') return 'Phase Planning';
  if (PLAN_KEY.test(firstLine(item.content.body))) return 'plan item';
  const content = { number: item.content.number, title: item.content.title, body: item.content.body };
  return branchName({ ...content, phase: phaseOf(item) }) === null ? `no branch type for Phase ${phaseOf(item)}` : null;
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
  const c = itemOf(r).content;
  const over = OVERFLOW_LISTS.filter((name) => c[name].totalCount > c[name].nodes.length);
  return over.length > 0 ? `overflow: ${over.join(',')}` : null;
}

function takenBy(item) {
  const c = item.content;
  const set = (v) =>
    v !== null && (v.name ?? v.text ?? v.number) !== undefined && String(v.name ?? v.text ?? v.number) !== '';
  const closing = c.closedByPullRequestsReferences.nodes.some(
    (p) => !p.isCrossRepository || TRUSTED_ASSOCIATIONS.includes(p.authorAssociation),
  );
  const flags = [
    [c.assignees.totalCount > 0, 'assignee'],
    [set(item.runThread), 'run-thread'],
    [set(item.attempt), 'attempt'],
    [set(item.runPhase), 'run-phase'],
    [c.linkedBranches.totalCount > 0, 'branch'],
    [closing, 'pr'],
  ];
  return flags.filter(([on]) => on).map(([, name]) => name);
}

function checkTaken(r) {
  const taken = takenBy(itemOf(r));
  return taken.length > 0 ? `taken: ${taken.join(',')}` : null;
}

function checkTrust(r) {
  const c = itemOf(r).content;
  const edits = c.userContentEdits;
  if (edits.totalCount !== edits.nodes.length) return 'untrusted: edit history incomplete';
  if (edits.nodes.some((e) => e.deletedAt !== null)) return 'untrusted: deleted edit';
  const logins = [c.author?.login ?? null, ...edits.nodes.map((e) => e.editor?.login ?? null)];
  if (logins.includes(null)) return 'untrusted: edit by an unidentified account';
  const stranger = logins.find((l) => l !== r.agent && l !== c.repository.owner.login);
  return stranger === undefined ? null : `untrusted: ${stranger}`;
}

function checkRepository(r, input) {
  if ('unreadable' in r.repo) return `repository unreadable: ${input.repo}`;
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
  checkPhase,
  checkBlockers,
  checkReady,
  checkOverflow,
  checkTaken,
  checkTrust,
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
  for (const role of ['plan', 'implement', 'switch']) {
    const outcome = r.models[role];
    if (!outcome.ok) return `${role} model: ${outcome.gap}`;
  }
  return null;
}

function threadGap(r, input) {
  if (!Array.isArray(r.threads)) return `thread search failed: ${r.threads.error}`;
  return r.threads.length > 0 ? `taken: thread ${launchKey(input.repo, input.issue, input.attempt)}` : null;
}

function snapshotOf(item) {
  const c = item.content;
  return {
    assignees: c.assignees.nodes.map((a) => a.login),
    status: item.status?.name ?? null,
    statusStamp: item.status?.updatedAt ?? null,
    attempt: item.attempt?.number ?? null,
    runPhase: item.runPhase?.name ?? null,
    runThread: item.runThread?.text ?? null,
    branches: c.linkedBranches.nodes.flatMap((b) => (b.ref === null ? [] : [b.ref.name])),
  };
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
    fields: r.fields,
    revision: { bodySha256: sha256(item.content.body), lastEditId: r.editIds[0] ?? null },
    before: snapshotOf(item),
  };
}

/** The look's decision: the first failing check as `reason`, or the claim facts alone (no body, no edit history). */
export function judgeLook(read, input) {
  const reason = firstFailure(read, input) ?? modelGap(read) ?? threadGap(read, input);
  return reason === null ? { ok: true, facts: factsOf(read, input) } : { ok: false, reason };
}

/** The look's checks again, without the thread search and the models, and the issue revision must equal the facts. */
export function admission(read, input, facts) {
  const failed = firstFailure(read, input);
  if (failed !== null) return failed;
  const same = sha256(itemOf(read).content.body) === facts.revision.bodySha256;
  return same && (read.editIds[0] ?? null) === facts.revision.lastEditId ? null : BODY_CHANGED;
}
