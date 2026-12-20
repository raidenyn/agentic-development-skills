// Generated from src/conductor/lib/board.mts by scripts/build.mts. Do not edit.
import { CommandError, decodeGraphql, decodeJson, fail, isForbidden, isNotFound } from './github.mjs';
import { threadsTitled } from './server.mjs';

const BOARD_URL = /^https:\/\/github\.com\/(users|orgs)\/([^/\s]+)\/projects\/(\d+)(?:\/views\/\d+)?\/?$/;
const CHANGE_FILE = /^openspec\/changes\/([^/]+)\/.+/;
const EDIT_PAGE = 100;
const ITEM_PAGE = 20;
const BOARD_PAGE = 100;
const COMPARE_FILES = 300;
const COMMENTS_PAGE = 100;
const EVENTS_PAGE = 100;
const HOOK_PAGE = 100;
const MILESTONES_PAGE = 100;
const COMMENT_ID = /#issuecomment-(\d+)\s*$/;

/** The GraphQL fragments of a board item; the board read and the reread share them, so both return the same shape. */
export const FRAGMENTS = `
fragment Value on ProjectV2ItemFieldValue {
  ... on ProjectV2ItemFieldSingleSelectValue { name updatedAt }
  ... on ProjectV2ItemFieldTextValue { text }
  ... on ProjectV2ItemFieldNumberValue { number }
}
fragment RunFields on ProjectV2Item {
  id type isArchived
  status: fieldValueByName(name: "Status") { ...Value }
  phase: fieldValueByName(name: "Phase") { ...Value }
  runPhase: fieldValueByName(name: "Run phase") { ...Value }
  attempt: fieldValueByName(name: "Attempt") { ...Value }
  runThread: fieldValueByName(name: "Run thread") { ...Value }
}
fragment IssueFacts on Issue {
  id number title state closedAt body
  repository { nameWithOwner owner { login } }
  milestone { number state }
  author { login }
  assignees(first: 10) { totalCount nodes { login } }
  labels(first: 20) { totalCount nodes { name } }
  blockedBy(first: 50) { totalCount nodes { number state stateReason } }
  linkedBranches(first: 10) { totalCount nodes { ref { name } } }
  closedByPullRequestsReferences(first: 10, includeClosedPrs: true) {
    totalCount nodes { number isCrossRepository headRefName headRepository { nameWithOwner } authorAssociation author { login } mergedAt } }
  userContentEdits(first: ${EDIT_PAGE}) { totalCount nodes { editor { login } deletedAt } }
}
`;

const REREAD = `
query($owner: String!, $name: String!, $n: Int!) {
  repository(owner: $owner, name: $name) { issue(number: $n) {
    __typename ...IssueFacts
    userContentEdits(first: ${EDIT_PAGE}) { nodes { id } }
    projectItems(first: ${ITEM_PAGE}) { totalCount nodes { project { id } ...RunFields } }
  } }
}
`;

function readmeQuery(root) {
  return `query($login: String!, $number: Int!) { owner: ${root}(login: $login) { projectV2(number: $number) { readme } } }`;
}

/** `https://github.com/users/<u>/projects/<n>` or `/orgs/<o>/projects/<n>`, optionally with a view path; anything else throws. */
export function parseBoardUrl(url) {
  const m = BOARD_URL.exec(url);
  if (m === null) throw new CommandError(`not a GitHub Project board URL: ${url.slice(0, 100)}`);
  return { root: m[1] === 'users' ? 'user' : 'organization', login: m[2], number: Number(m[3]) };
}

function splitRepo(repo) {
  const [owner, name, extra] = repo.split('/');
  if (!owner || !name || extra !== undefined) throw new CommandError(`not a repository: ${repo.slice(0, 100)}`);
  return [owner, name];
}

/** One project item in the shape of the board read: the item fields, and the issue as its content. */
function toItem(node, issue, editIds) {
  const { projectItems: _items, ...facts } = issue;
  const { project: _project, ...fields } = node;
  const edits = { totalCount: facts.userContentEdits.totalCount, nodes: facts.userContentEdits.nodes.map(stripEditId) };
  const content = { ...facts, userContentEdits: edits, editIds };
  return { ...fields, content };
}

function stripEditId(edit) {
  return { editor: edit.editor, deletedAt: edit.deletedAt };
}

/** Each body edit built from its own node: its id, its editor's login or null, and whether it was deleted. */
function bodyEdits(nodes) {
  return nodes.map((e) => ({
    id: String(e.id),
    editor: typeof e.editor?.login === 'string' ? e.editor.login : null,
    deleted: e.deletedAt !== null && e.deletedAt !== undefined,
  }));
}

/** The issue's items on this board, the issue's facts as their content, and its edits newest first. */
export async function rereadIssue(gh, repo, issue, projectId) {
  const name = 'gh api graphql';
  const [owner, repoName] = splitRepo(repo);
  const args = [
    'api',
    'graphql',
    '-f',
    `query=${REREAD}${FRAGMENTS}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${repoName}`,
  ];
  const data = decodeGraphql(name, await gh([...args, '-F', `n=${issue}`]));
  const found = data.repository?.issue;
  if (found === null || found === undefined) throw new CommandError(`${name}: the issue was not found`);
  const { totalCount, nodes } = found.projectItems;
  if (totalCount !== nodes.length) {
    throw new CommandError(`${name}: the issue sits on ${totalCount} boards, ${nodes.length} were read`);
  }
  const editNodes = found.userContentEdits.nodes;
  const editIds = editNodes.map((e) => String(e.id));
  const edits = bodyEdits(editNodes);
  const editsComplete = found.userContentEdits.totalCount === editNodes.length;
  const items = nodes.filter((n) => n.project.id === projectId).map((n) => toItem(n, found, editIds));
  return { items, editIds, edits, editsComplete };
}

const RUN_PHASE_GAP =
  "Add the option to the board's field `Run phase`, or run the onboarding procedure of project-conductor.";
const OPTION_GAPS = [
  ['Status', 'Ready', "Add the option `Ready` to the board's Status field, spelled exactly so."],
  ['Status', 'In progress', "Add the option `In progress` to the board's Status field, spelled exactly so."],
  ['Run phase', 'plan', RUN_PHASE_GAP],
  ['Run phase', 'implement', RUN_PHASE_GAP],
  ['Run phase', 'care', RUN_PHASE_GAP],
];
const FIELD_GAPS = [
  ['Phase', 'Add the single select field `Phase` to the board.'],
  ['Attempt', 'Add the field to the board, or run the onboarding procedure of project-conductor.'],
  ['Run thread', 'Add the field to the board, or run the onboarding procedure of project-conductor.'],
];
const NO_ACCESS = 'Give the agent account access to the board, with the `project` token scope.';
const NO_ACCESS_ANSWERS = [
  /Could not resolve to a ProjectV2 /,
  /Could not resolve to an? (?:User|Organization) /,
  /missing required scopes/,
  /not been granted the required scopes/,
  /INSUFFICIENT_SCOPES/,
  /Resource not accessible by/,
];

/** Exit 1 with an answer that names a board the token cannot see or a missing scope; any other failure is not a business state. */
function isNoAccess(r) {
  return r.code === 1 && !r.timedOut && NO_ACCESS_ANSWERS.some((p) => p.test(r.stderr));
}

const byName = (fields, name) => fields.find((f) => f.name === name);
const optionId = (fields, name, option) => byName(fields, name)?.options?.find((o) => o.name === option)?.id;

function fieldGaps(fields) {
  const options = OPTION_GAPS.filter(([f, o]) => optionId(fields, f, o) === undefined).map(
    ([f, o, text]) => `${text} (missing option ${f} / ${o})`,
  );
  const missing = FIELD_GAPS.filter(([f]) => byName(fields, f) === undefined).map(
    ([f, text]) => `${text} (missing field ${f})`,
  );
  return [...options, ...missing];
}

function toFieldIds(fields) {
  return {
    status: byName(fields, 'Status').id,
    ready: optionId(fields, 'Status', 'Ready'),
    inProgress: optionId(fields, 'Status', 'In progress'),
    runPhase: byName(fields, 'Run phase').id,
    plan: optionId(fields, 'Run phase', 'plan'),
    implement: optionId(fields, 'Run phase', 'implement'),
    care: optionId(fields, 'Run phase', 'care'),
    attempt: byName(fields, 'Attempt').id,
    runThread: byName(fields, 'Run thread').id,
  };
}

/*
 * The id and the fields are queries of their own: `gh project view` and `gh project field-list` also fetch the board's
 * items with every field value, so one field list costs about 100 rate limit points and these queries cost 1.
 */
function boardQuery(root, selection) {
  return `query($login: String!, $number: Int!) { owner: ${root}(login: $login) { projectV2(number: $number) { ${selection} } } }`;
}

const FIELDS_SELECTION =
  'fields(first: 100) { nodes { ... on ProjectV2Field { id name } ... on ProjectV2IterationField { id name } ... on ProjectV2SingleSelectField { id name options { id name } } } }';

function queryBoard(gh, query, login, number) {
  return gh(['api', 'graphql', '-f', `query=${query}`, '-f', `login=${login}`, '-F', `number=${number}`]);
}

function boardOf(name, r) {
  const board = decodeGraphql(name, r).owner?.projectV2;
  if (board === null || board === undefined) throw new CommandError(`${name}: the board was not found`);
  return board;
}

async function readFields(gh, root, login, number) {
  const name = 'gh api graphql (board fields)';
  const r = await queryBoard(gh, boardQuery(root, FIELDS_SELECTION), login, number);
  if (isNoAccess(r)) return { gap: `${NO_ACCESS} (${name}: exit ${r.code})` };
  const fields = boardOf(name, r).fields?.nodes;
  if (!Array.isArray(fields)) throw new CommandError(`${name}: unexpected answer`);
  const gaps = fieldGaps(fields);
  return gaps.length > 0 ? { gap: gaps.join('\n') } : toFieldIds(fields);
}

async function readProjectId(gh, root, login, number) {
  const name = 'gh api graphql (board id)';
  const r = await queryBoard(gh, boardQuery(root, 'id'), login, number);
  if (r.code !== 0) fail(name, r);
  const id = boardOf(name, r).id;
  if (typeof id !== 'string' || id === '') throw new CommandError(`${name}: exit 0: no project id`);
  return id;
}

async function readReadme(gh, root, login, number) {
  const name = 'gh api graphql';
  const args = ['api', 'graphql', '-f', `query=${readmeQuery(root)}`, '-f', `login=${login}`, '-F', `number=${number}`];
  const board = decodeGraphql(name, await gh(args)).owner?.projectV2;
  if (board === null || board === undefined) throw new CommandError(`${name}: the board was not found`);
  return typeof board.readme === 'string' ? board.readme : '';
}

const README_BY_ID = 'query($project: ID!) { node(id: $project) { ... on ProjectV2 { readme } } }';

/** The board readme by the project node id, as the guards read it from the claim facts. */
export async function readReadmeById(gh, projectId) {
  const name = 'gh api graphql';
  const args = ['api', 'graphql', '-f', `query=${README_BY_ID}`, '-f', `project=${projectId}`];
  const board = decodeGraphql(name, await gh(args)).node;
  if (board === null || board === undefined) throw new CommandError(`${name}: the board was not found`);
  return typeof board.readme === 'string' ? board.readme : '';
}

/** The board's node id and its readme: what a notice's fresh read and the takeover guard need. */
export async function readBoardHead(gh, board) {
  const { root, login, number } = parseBoardUrl(board);
  const projectId = await readProjectId(gh, root, login, number);
  return { projectId, readme: await readReadme(gh, root, login, number) };
}

/** The board's node id, its readme and its run fields; a missing field or option is a `gap` with the wording of Preflight. */
export async function readBoard(gh, board) {
  const { root, login, number } = parseBoardUrl(board);
  const projectId = await readProjectId(gh, root, login, number);
  const readme = await readReadme(gh, root, login, number);
  return { projectId, readme, fields: await readFields(gh, root, login, number) };
}

/** The query of the board read: the readme and one page of items with every fact the tick judges. */
function boardItemsQuery(root) {
  return `query($login: String!, $number: Int!, $cursor: String) {
  owner: ${root}(login: $login) { projectV2(number: $number) {
    readme
    items(first: ${BOARD_PAGE}, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { ...RunFields
        content { __typename
          ... on Issue { ...IssueFacts }
          ... on PullRequest { number repository { nameWithOwner } } } }
    }
  } }
}${FRAGMENTS}`;
}

/** One item of a board page, or null for a pull request or draft item, which is never a task. */
function toBoardItem(node) {
  const content = node?.content;
  if (content?.__typename !== 'Issue') return null;
  const { __typename: _type, ...facts } = content;
  return {
    id: String(node.id),
    type: String(node.type),
    isArchived: node.isArchived === true,
    status: node.status ?? null,
    phase: node.phase ?? null,
    runPhase: node.runPhase ?? null,
    attempt: node.attempt ?? null,
    runThread: node.runThread ?? null,
    content: { ...facts, editIds: [] },
  };
}

/** One item that is not an issue, with the identity a report names it by; a draft item has no repository or number. */
function toBoardOther(node) {
  const content = node?.content;
  const repo = content?.repository?.nameWithOwner;
  return {
    id: String(node.id),
    type: String(node.type),
    isArchived: node.isArchived === true,
    repo: typeof repo === 'string' ? repo : null,
    number: typeof content?.number === 'number' ? content.number : null,
  };
}

/** The cursor of the next page, or null when the board ends; a page that claims more without one throws. */
function nextCursor(name, pageInfo) {
  if (pageInfo?.hasNextPage !== true) return null;
  const cursor = pageInfo.endCursor;
  if (typeof cursor !== 'string' || cursor === '') throw new CommandError(`${name}: the next page has no cursor`);
  return cursor;
}

/** One page of the board read: its items and other items, its readme and the cursor of the next page. */
async function readBoardPage(gh, root, login, number, cursor) {
  const name = 'gh api graphql';
  const args = [
    'api',
    'graphql',
    '-f',
    `query=${boardItemsQuery(root)}`,
    '-f',
    `login=${login}`,
    '-F',
    `number=${number}`,
  ];
  const page = cursor === undefined ? args : [...args, '-f', `cursor=${cursor}`];
  const project = decodeGraphql(name, await gh(page)).owner?.projectV2;
  if (project === null || project === undefined) throw new CommandError(`${name}: the board was not found`);
  if (!Array.isArray(project.items?.nodes)) throw new CommandError(`${name}: unexpected answer`);
  // GitHub may answer a hole in a page as null; a null node holds no item to read or report.
  const nodes = project.items.nodes.filter((n) => typeof n === 'object' && n !== null);
  const items = nodes.map(toBoardItem).filter((i) => i !== null);
  const others = nodes.filter((n) => n?.content?.__typename !== 'Issue').map(toBoardOther);
  return {
    items,
    others,
    readme: typeof project.readme === 'string' ? project.readme : '',
    cursor: nextCursor(name, project.items.pageInfo),
  };
}

/** The nested lists of an item that the board read cuts at a page. */
const CONNECTIONS = [
  'assignees',
  'labels',
  'blockedBy',
  'linkedBranches',
  'closedByPullRequestsReferences',
  'userContentEdits',
];

/** True when a nested list of the item holds more entries than the read returned. */
function itemTruncated(item) {
  return CONNECTIONS.some((key) => {
    const list = item.content[key];
    const nodes = Array.isArray(list?.nodes) ? list.nodes.length : 0;
    return typeof list?.totalCount === 'number' && list.totalCount > nodes;
  });
}

/** The milestones the items hold, by repository: each number with the state the item's fragment gives it. */
function itemMilestones(items) {
  const held = new Map();
  for (const item of items) {
    const milestone = item.content.milestone;
    if (!milestone) continue;
    const repo = item.content.repository.nameWithOwner;
    const numbers = held.get(repo) ?? new Map();
    numbers.set(milestone.number, milestone.state);
    held.set(repo, numbers);
  }
  return held;
}

/** The titles of one repository's milestones by number, every page; a 404 is no title. */
async function readMilestoneTitles(gh, repo) {
  const name = 'gh api repos/milestones';
  const titles = new Map();
  for (let page = 1; ; page += 1) {
    const path = `repos/${repo}/milestones?state=all&per_page=${MILESTONES_PAGE}&page=${page}`;
    const r = await gh(['api', path]);
    if (isNotFound(r)) return titles;
    const body = decodeJson(name, r);
    if (!Array.isArray(body)) throw new CommandError(`${name}: unexpected answer`);
    for (const m of body) titles.set(Number(m?.number), String(m?.title ?? ''));
    if (body.length < MILESTONES_PAGE) return titles;
  }
}

/** The milestones that hold an item of the board, each once with its title; an unrelated milestone is not one. */
async function readMilestones(gh, items) {
  const milestones = [];
  for (const [repo, numbers] of itemMilestones(items)) {
    const titles = await readMilestoneTitles(gh, repo);
    for (const [number, state] of numbers) {
      milestones.push({ title: titles.get(number) ?? '', open: String(state).toUpperCase() === 'OPEN' });
    }
  }
  return milestones;
}

/**
 * Every page of the board in one paged query, with its readme, fields, items and the non-issue items, and the
 * milestones those items hold; `truncated` says a nested list of some item was cut.
 */
export async function readBoardItems(deps, board) {
  const { root, login, number } = parseBoardUrl(board);
  const projectId = await readProjectId(deps.gh, root, login, number);
  const first = await readBoardPage(deps.gh, root, login, number);
  const items = [...first.items];
  const others = [...first.others];
  let cursor = first.cursor;
  while (cursor !== null) {
    const page = await readBoardPage(deps.gh, root, login, number, cursor);
    items.push(...page.items);
    others.push(...page.others);
    cursor = page.cursor;
  }
  const fields = await readFields(deps.gh, root, login, number);
  return {
    ref: { url: board, id: projectId, owner: login, number },
    readme: first.readme,
    fields,
    items,
    others,
    milestones: await readMilestones(deps.gh, items),
    truncated: items.some(itemTruncated),
  };
}

/** The repository as GitHub spells it, or `{ unreadable: true }` on 404. */
export async function readRepo(gh, repo) {
  const name = 'gh api repos';
  const r = await gh(['api', `repos/${repo}`]);
  if (isNotFound(r)) return { unreadable: true };
  const body = decodeJson(name, r);
  if (typeof body?.full_name !== 'string' || typeof body.owner?.login !== 'string') {
    throw new CommandError(`${name}: unexpected answer`);
  }
  return {
    nameWithOwner: body.full_name,
    defaultBranch: typeof body.default_branch === 'string' ? body.default_branch : null,
    push: body.permissions?.push === true,
    owner: body.owner.login,
  };
}

/** The login of the account `gh` is signed in as. */
export async function agentLogin(gh) {
  const name = 'gh api user';
  const r = await gh(['api', 'user', '--jq', '.login']);
  if (r.code !== 0) fail(name, r);
  const login = r.stdout.trim();
  if (login === '') throw new CommandError(`${name}: exit 0: no login`);
  return login;
}

// ---- issue comments, label events and labels ----

/** One comment of `gh api`, reduced to the fields a record is read from. */
function toComment(raw) {
  const id = Number(raw?.id);
  if (!Number.isInteger(id)) return null;
  return {
    id,
    author: String(raw?.user?.login ?? ''),
    body: String(raw?.body ?? ''),
    createdAt: String(raw?.created_at ?? ''),
  };
}

const LABELS = `query($owner: String!, $name: String!, $n: Int!, $cursor: String) {
  repository(owner: $owner, name: $name) { issue(number: $n) {
    labels(first: 100, after: $cursor) {
      totalCount pageInfo { hasNextPage endCursor } nodes { name } } } }
}`;

/**
 * Every label of the issue, every page: the guard's full read for an item whose one-page board read may hide a label.
 * Null when the read fails or a page claims more without a cursor, so the caller can refuse rather than guess.
 */
export async function readAllLabels(gh, repo, issue) {
  const name = 'gh api graphql';
  const [owner, repoName] = splitRepo(repo);
  const names = [];
  let cursor = null;
  for (;;) {
    const args = ['api', 'graphql', '-f', `query=${LABELS}`, '-f', `owner=${owner}`, '-f', `name=${repoName}`];
    const page = cursor === null ? args : [...args, '-f', `cursor=${cursor}`];
    const labels = decodeGraphql(name, await gh([...page, '-F', `n=${issue}`])).repository?.issue?.labels;
    if (!Array.isArray(labels?.nodes)) return null;
    names.push(...labels.nodes.map((node) => String(node.name)));
    if (labels.pageInfo?.hasNextPage !== true) return names;
    if (typeof labels.pageInfo.endCursor !== 'string' || labels.pageInfo.endCursor === '') return null;
    cursor = labels.pageInfo.endCursor;
  }
}

/** The issue's comments, every page, or null when a page cannot be read or is not a list. */
export async function readComments(deps, repo, issue) {
  const comments = [];
  for (let page = 1; ; page += 1) {
    const r = await deps.gh(['api', `repos/${repo}/issues/${issue}/comments?per_page=${COMMENTS_PAGE}&page=${page}`]);
    if (r.code !== 0) return null;
    let body;
    try {
      body = JSON.parse(r.stdout);
    } catch {
      return null;
    }
    if (!Array.isArray(body)) return null;
    comments.push(...body.map(toComment).filter((c) => c !== null));
    if (body.length < COMMENTS_PAGE) return comments;
  }
}

/** Posts one comment on the issue and returns its id; a refusal throws, so the caller decides what a failed write means. */
export async function postComment(deps, repo, issue, body) {
  const name = 'gh issue comment';
  const r = await deps.gh(['issue', 'comment', String(issue), '--repo', repo, '--body-file', '-'], { input: body });
  if (r.code !== 0) fail(name, r);
  const id = COMMENT_ID.exec(r.stdout.trim())?.[1];
  if (id === undefined) throw new CommandError(`${name}: exit 0: no comment id`);
  return Number(id);
}

/** One label event of the issue's list, or null for another kind of event. */
function toLabelEvent(raw) {
  const action = raw?.event;
  if (action !== 'labeled' && action !== 'unlabeled') return null;
  return {
    actor: String(raw?.actor?.login ?? ''),
    label: String(raw?.label?.name ?? ''),
    action,
    createdAt: String(raw?.created_at ?? ''),
  };
}

/** The issue's label events, or null when they cannot be read or a full page may hide more. */
export async function readLabelEvents(deps, repo, issue) {
  const r = await deps.gh(['api', `repos/${repo}/issues/${issue}/events?per_page=${EVENTS_PAGE}`]);
  if (r.code !== 0) return null;
  let body;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(body) || body.length >= EVENTS_PAGE) return null;
  return body.map(toLabelEvent).filter((e) => e !== null);
}

/** `gh issue edit <n> --repo <repo> --add-label <label>`. */
export function addLabel(deps, repo, issue, label) {
  return write(deps.gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--add-label', label]);
}

/** `gh issue edit <n> --repo <repo> --remove-label <label>`. */
export function removeLabel(deps, repo, issue, label) {
  return write(deps.gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--remove-label', label]);
}

/** `gh label create <label> --repo <repo>` with its colour and description; the caller creates a label only after reading that it is missing. */
export function createLabel(deps, repo, label, look = {}) {
  const args = ['label', 'create', label, '--repo', repo];
  if (look.color !== undefined) args.push('--color', look.color);
  if (look.description !== undefined) args.push('--description', look.description);
  return write(deps.gh, 'gh label create', args);
}

// ---- repository hooks ----

/** One hook of `gh api`, reduced to the fields the trigger check reads. */
function toHook(raw) {
  return {
    id: Number(raw?.id),
    name: String(raw?.name ?? ''),
    active: raw?.active === true,
    events: Array.isArray(raw?.events) ? raw.events.map(String) : [],
    url: String(raw?.config?.url ?? ''),
    contentType: String(raw?.config?.content_type ?? ''),
  };
}

/** The repository's hooks, or `forbidden` when the token may not read them. */
export async function readHooks(deps, repo) {
  const name = 'gh api repos/hooks';
  const r = await deps.gh(['api', `repos/${repo}/hooks?per_page=${HOOK_PAGE}`]);
  if (isForbidden(r)) return 'forbidden';
  const body = decodeJson(name, r);
  if (!Array.isArray(body)) throw new CommandError(`${name}: unexpected answer`);
  return body.map(toHook);
}

/** The JSON body of a hook create or update; the secret travels in the body, never in the arguments. */
function hookBody(hook) {
  const config = { url: hook.url, content_type: hook.contentType };
  if (hook.secret !== undefined) config.secret = hook.secret;
  return { name: hook.name || 'web', active: hook.active, events: [...hook.events], config };
}

/** Creates or updates a repository hook; `forbidden` when the token may not write it. */
export async function writeHook(deps, repo, hook) {
  const method = hook.id === null ? 'POST' : 'PATCH';
  const path = hook.id === null ? `repos/${repo}/hooks` : `repos/${repo}/hooks/${hook.id}`;
  const args = ['api', '-X', method, path, '--input', '-'];
  const r = await deps.gh(args, { input: JSON.stringify(hookBody(hook)) });
  if (isForbidden(r)) return 'forbidden';
  if (r.code !== 0) fail('gh api repos/hooks', r);
  return 'ok';
}

/** The sha a branch points to on the remote, or null on 404. */
export async function remoteHead(gh, repo, branch) {
  const name = 'gh api git/ref';
  const r = await gh(['api', `repos/${repo}/git/ref/heads/${branch}`]);
  if (isNotFound(r)) return null;
  const sha = decodeJson(name, r)?.object?.sha;
  if (typeof sha !== 'string') throw new CommandError(`${name}: exit 0: no sha`);
  return sha;
}

/**
 * How far `head` is ahead of `base`, and the change folders `openspec/changes/<name>/` (not `archive/`) with an added file.
 * `per_page` pages the commits only: the first page lists the changed files, up to 300 for the whole comparison, so a list
 * of 300 may be cut and `filesComplete` is false.
 */
export async function compareChanges(gh, repo, base, head) {
  const name = 'gh api compare';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/compare/${base}...${head}?per_page=100`]));
  if (typeof body?.ahead_by !== 'number') throw new CommandError(`${name}: exit 0: no ahead_by`);
  const files = Array.isArray(body.files) ? body.files : [];
  const folders = files
    .filter((f) => f.status === 'added')
    .map((f) => CHANGE_FILE.exec(f.filename)?.[1])
    .filter((folder) => folder !== undefined && folder !== 'archive');
  return {
    aheadBy: body.ahead_by,
    addedChangeFolders: [...new Set(folders)],
    filesComplete: files.length < COMPARE_FILES,
  };
}

/** Ids of the active threads of the project folder titled exactly `key`. */
export function launchKeyThreads(t3, folder, key) {
  return threadsTitled(t3, folder, key);
}

async function write(gh, name, args) {
  const r = await gh(args);
  if (r.code !== 0) fail(name, r);
}

/** `gh issue edit <n> --repo <repo> --add-assignee <agent>`. */
export function assignAgent(gh, repo, issue, agent) {
  return write(gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--add-assignee', agent]);
}

/** `gh issue edit <n> --repo <repo> --remove-assignee <agent>`. */
export function removeAgent(gh, repo, issue, agent) {
  return write(gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--remove-assignee', agent]);
}

function editField(gh, facts, fieldId, value) {
  const head = ['project', 'item-edit', '--id', facts.itemId, '--project-id', facts.projectId, '--field-id', fieldId];
  return write(gh, 'gh project item-edit', [...head, ...value]);
}

/** Sets a single select field to one of its options. */
export function setOption(gh, facts, fieldId, optionId) {
  return editField(gh, facts, fieldId, ['--single-select-option-id', optionId]);
}

/** Sets a number field. */
export function setNumber(gh, facts, fieldId, n) {
  return editField(gh, facts, fieldId, ['--number', String(n)]);
}

/** Sets a text field. */
export function setText(gh, facts, fieldId, text) {
  return editField(gh, facts, fieldId, ['--text', text]);
}

/** Clears a field. */
export function clearField(gh, facts, fieldId) {
  return editField(gh, facts, fieldId, ['--clear']);
}

const LINKED_BRANCH = `mutation($issue: ID!, $oid: GitObjectID!, $name: String!) {
  createLinkedBranch(input: {issueId: $issue, oid: $oid, name: $name}) { linkedBranch { id } }
}`;

/**
 * Creates the task branch at the default branch's head and links it to the issue. `createLinkedBranch` needs no local
 * git: `gh issue develop` creates the branch, then fails outside a git checkout when it fetches it.
 */
export async function createBranch(gh, facts) {
  const { repo, issueId, branch, defaultBranch } = facts;
  const oid = await remoteHead(gh, repo, defaultBranch);
  if (oid === null) throw new CommandError(`gh api git/ref: ${defaultBranch} not found`);
  const name = 'gh api graphql createLinkedBranch';
  const args = ['api', 'graphql', '-f', `query=${LINKED_BRANCH}`, '-f', `issue=${issueId}`, '-f', `oid=${oid}`];
  const r = await gh([...args, '-f', `name=${branch}`]);
  if (r.code !== 0) fail(name, r);
  const data = decodeGraphql(name, r);
  if (data?.createLinkedBranch?.linkedBranch == null) throw new CommandError(`${name}: no linked branch`);
}

/** Deletes the remote branch, which drops its link to the issue. */
export function deleteBranch(gh, facts) {
  return write(gh, 'gh api delete branch', [
    'api',
    '-X',
    'DELETE',
    `repos/${facts.repo}/git/refs/heads/${facts.branch}`,
  ]);
}

/** Rereads the item and returns it when `expect` holds; otherwise throws `read-back <what> failed`. */
export async function readBack(gh, facts, expect, what) {
  const { items } = await rereadIssue(gh, facts.repo, facts.issue, facts.projectId);
  const item = items[0];
  if (items.length !== 1 || item === undefined || !expect(item)) throw new CommandError(`read-back ${what} failed`);
  return item;
}
