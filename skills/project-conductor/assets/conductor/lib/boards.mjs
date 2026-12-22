// Generated from modules/execution/src/conductor/lib/boards.mts by scripts/build.mts. Do not edit.
import { CommandError, decodeGraphql, fail, isNotFound, redact } from './github.mjs';
import { canonicalBoard } from './run-key.mjs';

const NAME = 'gh api graphql';
const PAGE = 100;
const PAGE_INFO = 'pageInfo { hasNextPage endCursor }';
// `ProjectV2.owner` is a `ProjectV2Owner`, which does not expose `login` itself: only User and Organization do, so the
// selection goes through their inline fragments. GitHub refuses the whole query otherwise.
const OWNER = 'owner { __typename ... on User { login } ... on Organization { login } }';
const FRAGMENT = `fragment BoardRef on ProjectV2 { id number url closed ${OWNER} }`;

const VIEWER_BOARDS = `query($cursor: String) {
  viewer { login boards: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { ...BoardRef } } }
}${FRAGMENT}`;

const VIEWER_ORGS = `query($cursor: String) {
  viewer { organizations(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { login } } }
}`;

const ORG_BOARDS = `query($login: String!, $cursor: String) {
  org: organization(login: $login) { boards: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { ...BoardRef } } }
}${FRAGMENT}`;

const VIEWER_REPOS = `query($cursor: String) {
  viewer { repositories(first: ${PAGE}, after: $cursor, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) { ${PAGE_INFO} nodes { nameWithOwner owner { __typename login } } } }
}`;

const REPO_BOARDS = `query($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) { boards: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { ...BoardRef } } }
}${FRAGMENT}`;

const VIEWER = `query { viewer { login } }`;

const ORG_MEMBER = `query($login: String!) { organization(login: $login) { login viewerIsAMember } }`;

/** One repository as the targeted discoverability check reads it: its owner, the agent's permission and its boards. */
const REPO_ACCESS = `query($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    viewerPermission
    ${OWNER}
    access: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { number closed ${OWNER} } }
  }
}`;

const USER_BOARDS = `query($login: String!, $cursor: String) {
  owner: user(login: $login) { boards: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { ...BoardRef } } }
}${FRAGMENT}`;

const OWNER_ORG_BOARDS = `query($login: String!, $cursor: String) {
  owner: organization(login: $login) { boards: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { ...BoardRef } } }
}${FRAGMENT}`;

/** One GraphQL list page: its nodes and whether another page follows. */

/** Every page of one GraphQL list, following its cursor until the last page; a page without one throws. */
async function collect(deps, query, extra, pick) {
  const found = [];
  let cursor = null;
  for (;;) {
    const args = ['api', 'graphql', '-f', `query=${query}`, ...extra];
    const data = decodeGraphql(NAME, await deps.gh(cursor === null ? args : [...args, '-f', `cursor=${cursor}`]));
    const page = pick(data);
    if (page === undefined || !Array.isArray(page.nodes)) throw new CommandError(`${NAME}: unexpected answer`);
    found.push(...page.nodes);
    if (page.pageInfo?.hasNextPage !== true) return found;
    const next = page.pageInfo.endCursor;
    if (typeof next !== 'string' || next === '') throw new CommandError(`${NAME}: the next page has no cursor`);
    cursor = next;
  }
}

/** One open `ProjectV2` node as a board; a closed board or a node without the fields a board needs is skipped. */
function refOf(node) {
  const id = node?.id;
  const number = node?.number;
  const login = node?.owner?.login;
  if (node?.closed === true) return null;
  if (typeof id !== 'string' || typeof number !== 'number' || typeof login !== 'string') return null;
  const kind = node.owner.__typename === 'Organization' ? 'orgs' : 'users';
  const url =
    typeof node.url === 'string' && node.url !== ''
      ? node.url
      : `https://github.com/${kind}/${login.toLowerCase()}/projects/${number}`;
  return { url, id, owner: login, number };
}

/** Adds each board of a page once, by its node id. */
function addBoards(found, nodes) {
  for (const node of nodes) {
    const ref = refOf(node);
    if (ref !== null && !found.has(ref.id)) found.set(ref.id, ref);
  }
}

/** The logins of the viewer's organizations. */
async function orgLogins(deps) {
  const nodes = await collect(deps, VIEWER_ORGS, [], (data) => data.viewer?.organizations);
  const logins = [];
  for (const node of nodes) {
    const login = node?.login;
    if (typeof login === 'string') logins.push(login);
  }
  return logins;
}

/** One repository the agent can reach, with its owner's kind and login, as the discovery query reads it. */

/** The repositories the agent can reach; `viewer.repositories` is asked once and paged. */
async function reachableRepos(deps) {
  const nodes = await collect(deps, VIEWER_REPOS, [], (data) => data.viewer?.repositories);
  const repos = [];
  for (const node of nodes) {
    const nameWithOwner = node?.nameWithOwner;
    const login = node?.owner?.login;
    if (typeof nameWithOwner !== 'string' || typeof login !== 'string') continue;
    const [owner, name, extra] = nameWithOwner.split('/');
    if (!owner || !name || extra !== undefined) continue;
    repos.push({ owner, name, kind: node.owner.__typename === 'Organization' ? 'organization' : 'user' });
  }
  return repos;
}

/** The boards of one owner, by the owner's kind; the repository owners are asked once each. */
async function ownerBoardsOf(deps, login, kind) {
  const query = kind === 'organization' ? OWNER_ORG_BOARDS : USER_BOARDS;
  return collect(deps, query, ['-f', `login=${login}`], (data) => data.owner?.boards);
}

/**
 * Every candidate board of design D4, each once and every page: the viewer's own boards, its organizations' boards,
 * and for each repository the agent can reach its linked boards and its owner's boards. Nothing is cached.
 */
export async function listBoards(deps) {
  const found = new Map();
  addBoards(found, await collect(deps, VIEWER_BOARDS, [], (data) => data.viewer?.boards));
  for (const login of await orgLogins(deps)) {
    addBoards(found, await collect(deps, ORG_BOARDS, ['-f', `login=${login}`], (data) => data.org?.boards));
  }
  const repos = await reachableRepos(deps);
  for (const repo of repos) {
    const extra = ['-f', `owner=${repo.owner}`, '-f', `name=${repo.name}`];
    addBoards(found, await collect(deps, REPO_BOARDS, extra, (data) => data.repository?.boards));
  }
  const owners = new Map();
  for (const repo of repos) owners.set(`${repo.kind}:${repo.owner}`, { login: repo.owner, kind: repo.kind });
  for (const owner of owners.values()) addBoards(found, await ownerBoardsOf(deps, owner.login, owner.kind));
  return [...found.values()].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}

/** One board's `closed` flag, by its owner and number. */
const BOARD_CLOSED = `query($login: String!, $number: Int!) {
  board: %ROOT%(login: $login) { projectV2(number: $number) { closed } }
}`;

/** Whether the named board is closed, read by its owner and number; discovery lists only open boards. */
async function boardClosed(deps, board) {
  const root = canonicalBoard(board.url)?.kind === 'orgs' ? 'organization' : 'user';
  const query = BOARD_CLOSED.replace('%ROOT%', root);
  const data = decodeGraphql(
    NAME,
    await deps.gh([
      'api',
      'graphql',
      '-f',
      `query=${query}`,
      '-f',
      `login=${board.owner}`,
      '-F',
      `number=${board.number}`,
    ]),
  );
  return data?.board?.projectV2?.closed === true;
}

/** The viewer's own login, in one small query. */
async function viewerLogin(deps) {
  const data = decodeGraphql(NAME, await deps.gh(['api', 'graphql', '-f', `query=${VIEWER}`]));
  const login = data?.viewer?.login;
  if (typeof login !== 'string') throw new CommandError(`${NAME}: exit 0: no viewer login`);
  return login;
}

/** The parsed body of one GraphQL answer, whether or not `gh` exited 0: a GraphQL error comes with exit 1 as well. */
function graphqlBody(r) {
  try {
    const body = JSON.parse(r.stdout);
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

/** Whether every GraphQL error of an answer is the organization lookup's own `NOT_FOUND`: no such organization. */
function organizationMissing(errors) {
  return (
    errors.length > 0 &&
    errors.every(
      (error) =>
        error?.type === 'NOT_FOUND' &&
        Array.isArray(error.path) &&
        error.path.length === 1 &&
        error.path[0] === 'organization',
    )
  );
}

/** The messages of a GraphQL error answer, for the failure line of a query that is not about a missing organization. */
function errorText(errors) {
  return errors.map((error) => String(error?.message ?? error?.type ?? 'error')).join('; ');
}

/**
 * Whether the viewer belongs to the organization `login`: only a member's organizations' boards are discovered, so a
 * publicly visible organization the viewer is not in proves nothing. The lookup's own `NOT_FOUND` — a login that names
 * no organization, such as a personal account — is `false`; an authorization, rate-limit or other failure, and a command
 * that fails without an answer, throw, so a report is never made from a failed query.
 */
async function orgMember(deps, login) {
  const r = await deps.gh(['api', 'graphql', '-f', `query=${ORG_MEMBER}`, '-f', `login=${login}`]);
  const body = graphqlBody(r);
  if (body === null) fail(NAME, r);
  const errors = Array.isArray(body.errors) ? body.errors : [];
  if (errors.length > 0) {
    if (organizationMissing(errors)) return false;
    throw new CommandError(`${NAME}: the organization lookup failed: ${redact(errorText(errors))}`);
  }
  if (r.code !== 0) fail(NAME, r);
  return body.data?.organization?.viewerIsAMember === true;
}

/** The owner login a repository node prints, or null when the answer holds none. */
function nodeOwner(node) {
  const login = node?.owner?.login;
  return typeof login === 'string' ? login : null;
}

/** One repository as the targeted check reads it: its owner, the agent's permission on it, and the boards it links. */

/** One page's `linked` boards, appended to `into`. */
function addLinked(into, nodes) {
  for (const node of nodes) {
    if (node?.closed === true) continue;
    if (typeof node?.number === 'number') into.push({ owner: nodeOwner(node), number: node.number });
  }
}

/** One access page's owner, permission and linked boards; null when the page names no owner. */
function readAccess(repository) {
  const owner = nodeOwner(repository);
  if (owner === null) return null;
  const page = repository.access;
  if (!Array.isArray(page?.nodes)) throw new CommandError(`${NAME}: unexpected answer`);
  const linked = [];
  addLinked(linked, page.nodes);
  return { owner, permission: String(repository.viewerPermission ?? 'NONE'), linked };
}

/** The cursor of the next access page, or null at the end; a page that claims more without one throws. */
function nextAccess(repository) {
  const pageInfo = repository?.access?.pageInfo;
  if (pageInfo?.hasNextPage !== true) return null;
  const next = pageInfo.endCursor;
  if (typeof next !== 'string' || next === '') throw new CommandError(`${NAME}: the next page has no cursor`);
  return next;
}

/**
 * One repository, in one targeted query and every page of it: the boards it links, its owner and whether the agent may
 * see it. A repository the token cannot see is null, as GitHub answers 404, and never an error of the tick.
 */
async function repoAccess(deps, repo) {
  const [owner, name, extra] = repo.split('/');
  if (!owner || !name || extra !== undefined) return null;
  const args = ['api', 'graphql', '-f', `query=${REPO_ACCESS}`, '-f', `owner=${owner}`, '-f', `name=${name}`];
  const linked = [];
  let head = null;
  let cursor = null;
  for (;;) {
    const r = await deps.gh(cursor === null ? args : [...args, '-f', `cursor=${cursor}`]);
    if (isNotFound(r)) return null;
    const repository = decodeGraphql(NAME, r)?.repository;
    const page = repository == null ? null : readAccess(repository);
    if (page === null) return null;
    head ??= { owner: page.owner, permission: page.permission };
    linked.push(...page.linked);
    cursor = nextAccess(repository);
    if (cursor === null) return { ...head, linked };
  }
}

/**
 * Whether discovery does not list `board`, asked of the named board only: a hand tick runs no discovery. The answer comes
 * from three targeted checks, no account-wide enumeration: the board is the viewer's own, it is one of its
 * organization's, or one of the repositories it holds links it or belongs to its owner, who the agent can reach.
 */
export async function notListed(deps, board, repos) {
  if (await boardClosed(deps, board)) return true;
  const owner = board.owner.toLowerCase();
  if ((await viewerLogin(deps)).toLowerCase() === owner) return false;
  // The kind of the owner is in the board's own URL: a personal account is never asked of `organization`.
  if (canonicalBoard(board.url)?.kind === 'orgs' && (await orgMember(deps, board.owner))) return false;
  for (const repo of repos) {
    const access = await repoAccess(deps, repo);
    if (access === null) continue;
    if (access.linked.some((b) => b.number === board.number && b.owner?.toLowerCase() === owner)) return false;
    const repoOwner = repo.split('/')[0]?.toLowerCase() ?? '';
    if (repoOwner === owner && access.permission !== 'NONE') return false;
  }
  return true;
}
