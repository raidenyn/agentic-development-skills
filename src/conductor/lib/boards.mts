import { CommandError, decodeGraphql } from './github.mts';
import { canonicalBoard } from './run-key.mts';
import type { BoardRef, Deps } from './conductor.types.mts';

const NAME = 'gh api graphql';
const PAGE = 100;
const PAGE_INFO = 'pageInfo { hasNextPage endCursor }';
const FRAGMENT = `fragment BoardRef on ProjectV2 { id number url owner { __typename login } }`;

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

const USER_BOARDS = `query($login: String!, $cursor: String) {
  owner: user(login: $login) { boards: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { ...BoardRef } } }
}${FRAGMENT}`;

const OWNER_ORG_BOARDS = `query($login: String!, $cursor: String) {
  owner: organization(login: $login) { boards: projectsV2(first: ${PAGE}, after: $cursor) { ${PAGE_INFO} nodes { ...BoardRef } } }
}${FRAGMENT}`;

/** One GraphQL list page: its nodes and whether another page follows. */
interface Page {
  nodes?: unknown[];
  pageInfo?: { hasNextPage?: unknown; endCursor?: unknown };
}

/** Every page of one GraphQL list, following its cursor until the last page; a page without one throws. */
async function collect(deps: Deps, query: string, extra: string[], pick: (data: any) => Page | undefined) {
  const found: unknown[] = [];
  let cursor: string | null = null;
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

/** One `ProjectV2` node as a board; a node without the fields a board needs is skipped. */
function refOf(node: any): BoardRef | null {
  const id: unknown = node?.id;
  const number: unknown = node?.number;
  const login: unknown = node?.owner?.login;
  if (typeof id !== 'string' || typeof number !== 'number' || typeof login !== 'string') return null;
  const kind = node.owner.__typename === 'Organization' ? 'orgs' : 'users';
  const url =
    typeof node.url === 'string' && node.url !== ''
      ? node.url
      : `https://github.com/${kind}/${login.toLowerCase()}/projects/${number}`;
  return { url, id, owner: login, number };
}

/** Adds each board of a page once, by its node id. */
function addBoards(found: Map<string, BoardRef>, nodes: unknown[]): void {
  for (const node of nodes) {
    const ref = refOf(node);
    if (ref !== null && !found.has(ref.id)) found.set(ref.id, ref);
  }
}

/** The logins of the viewer's organizations. */
async function orgLogins(deps: Deps): Promise<string[]> {
  const nodes = await collect(deps, VIEWER_ORGS, [], (data) => data.viewer?.organizations);
  const logins: string[] = [];
  for (const node of nodes) {
    const login = (node as { login?: unknown } | null)?.login;
    if (typeof login === 'string') logins.push(login);
  }
  return logins;
}

/** One repository the agent can reach, with its owner's kind and login, as the discovery query reads it. */
interface Reachable {
  owner: string;
  name: string;
  kind: 'user' | 'organization';
}

/** The repositories the agent can reach; `viewer.repositories` is asked once and paged. */
async function reachableRepos(deps: Deps): Promise<Reachable[]> {
  const nodes = await collect(deps, VIEWER_REPOS, [], (data) => data.viewer?.repositories);
  const repos: Reachable[] = [];
  for (const node of nodes as any[]) {
    const nameWithOwner: unknown = node?.nameWithOwner;
    const login: unknown = node?.owner?.login;
    if (typeof nameWithOwner !== 'string' || typeof login !== 'string') continue;
    const [owner, name, extra] = nameWithOwner.split('/');
    if (!owner || !name || extra !== undefined) continue;
    repos.push({ owner, name, kind: node.owner.__typename === 'Organization' ? 'organization' : 'user' });
  }
  return repos;
}

/** The boards of one owner, by the owner's kind; the repository owners are asked once each. */
async function ownerBoardsOf(deps: Deps, login: string, kind: 'user' | 'organization'): Promise<unknown[]> {
  const query = kind === 'organization' ? OWNER_ORG_BOARDS : USER_BOARDS;
  return collect(deps, query, ['-f', `login=${login}`], (data) => data.owner?.boards);
}

/**
 * Every candidate board of design D4, each once and every page: the viewer's own boards, its organizations' boards,
 * and for each repository the agent can reach its linked boards and its owner's boards. Nothing is cached.
 */
export async function listBoards(deps: Deps): Promise<BoardRef[]> {
  const found = new Map<string, BoardRef>();
  addBoards(found, await collect(deps, VIEWER_BOARDS, [], (data) => data.viewer?.boards));
  for (const login of await orgLogins(deps)) {
    addBoards(found, await collect(deps, ORG_BOARDS, ['-f', `login=${login}`], (data) => data.org?.boards));
  }
  const repos = await reachableRepos(deps);
  for (const repo of repos) {
    const extra = ['-f', `owner=${repo.owner}`, '-f', `name=${repo.name}`];
    addBoards(found, await collect(deps, REPO_BOARDS, extra, (data) => data.repository?.boards));
  }
  const owners = new Map<string, { login: string; kind: 'user' | 'organization' }>();
  for (const repo of repos) owners.set(`${repo.kind}:${repo.owner}`, { login: repo.owner, kind: repo.kind });
  for (const owner of owners.values()) addBoards(found, await ownerBoardsOf(deps, owner.login, owner.kind));
  return [...found.values()].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}

/** Whether discovery does not list `board`: a hand tick's report names the link that timer and webhook ticks need. */
export async function notListed(deps: Deps, board: string): Promise<boolean> {
  const wanted = canonicalBoard(board)?.url ?? board;
  const listed = await listBoards(deps);
  return !listed.some((ref) => (canonicalBoard(ref.url)?.url ?? ref.url) === wanted);
}
