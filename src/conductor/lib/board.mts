import { CommandError, decodeGraphql, decodeJson, fail, isNotFound } from './github.mts';
import { threadsTitled } from './server.mts';
import type {
  BoardField,
  BoardItem,
  CallResult,
  Caller,
  ClaimFacts,
  FieldIds,
  IssueContent,
  ItemRef,
} from './conductor.types.mts';

const BOARD_URL = /^https:\/\/github\.com\/(users|orgs)\/([^/\s]+)\/projects\/(\d+)(?:\/views\/\d+)?\/?$/;
const CHANGE_FILE = /^openspec\/changes\/([^/]+)\/.+/;
const EDIT_PAGE = 100;
const ITEM_PAGE = 20;
const COMPARE_FILES = 300;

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

function readmeQuery(root: 'user' | 'organization'): string {
  return `query($login: String!, $number: Int!) { owner: ${root}(login: $login) { projectV2(number: $number) { readme } } }`;
}

/** `https://github.com/users/<u>/projects/<n>` or `/orgs/<o>/projects/<n>`, optionally with a view path; anything else throws. */
export function parseBoardUrl(url: string): { root: 'user' | 'organization'; login: string; number: number } {
  const m = BOARD_URL.exec(url);
  if (m === null) throw new CommandError(`not a GitHub Project board URL: ${url.slice(0, 100)}`);
  return { root: m[1] === 'users' ? 'user' : 'organization', login: m[2]!, number: Number(m[3]) };
}

function splitRepo(repo: string): [string, string] {
  const [owner, name, extra] = repo.split('/');
  if (!owner || !name || extra !== undefined) throw new CommandError(`not a repository: ${repo.slice(0, 100)}`);
  return [owner, name];
}

/** One project item in the shape of the board read: the item fields, and the issue as its content. */
function toItem(node: any, issue: any, editIds: string[]): BoardItem {
  const { projectItems: _items, ...facts } = issue;
  const { project: _project, ...fields } = node;
  const edits = { totalCount: facts.userContentEdits.totalCount, nodes: facts.userContentEdits.nodes.map(stripEditId) };
  const content = { ...facts, userContentEdits: edits, editIds } as IssueContent;
  return { ...fields, content } as BoardItem;
}

function stripEditId(edit: any): { editor: { login: string } | null; deletedAt: string | null } {
  return { editor: edit.editor, deletedAt: edit.deletedAt };
}

/** The issue's items on this board, the issue's facts as their content, and the edit ids newest first. */
export async function rereadIssue(
  gh: Caller,
  repo: string,
  issue: number,
  projectId: string,
): Promise<{ items: BoardItem[]; editIds: string[] }> {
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
  const editIds: string[] = found.userContentEdits.nodes.map((e: any) => String(e.id));
  const items = nodes.filter((n: any) => n.project.id === projectId).map((n: any) => toItem(n, found, editIds));
  return { items, editIds };
}

const RUN_PHASE_GAP =
  "Add the option to the board's field `Run phase`, or run the onboarding procedure of project-conductor.";
const OPTION_GAPS: [string, string, string][] = [
  ['Status', 'Ready', "Add the option `Ready` to the board's Status field, spelled exactly so."],
  ['Status', 'In progress', "Add the option `In progress` to the board's Status field, spelled exactly so."],
  ['Run phase', 'plan', RUN_PHASE_GAP],
  ['Run phase', 'implement', RUN_PHASE_GAP],
  ['Run phase', 'care', RUN_PHASE_GAP],
];
const FIELD_GAPS: [string, string][] = [
  ['Phase', 'Add the single select field `Phase` to the board.'],
  ['Attempt', 'Add the field to the board, or run the onboarding procedure of project-conductor.'],
  ['Run thread', 'Add the field to the board, or run the onboarding procedure of project-conductor.'],
];
const NO_ACCESS = 'Give the agent account access to the board, with the `project` token scope.';
const NO_ACCESS_ANSWERS = [
  /Could not resolve to a ProjectV2 /,
  /Could not resolve to an? (?:User|Organization) /,
  /missing required scopes/,
  /INSUFFICIENT_SCOPES/,
  /Resource not accessible by/,
];

/** Exit 1 with an answer that names a board the token cannot see or a missing scope; any other failure is not a business state. */
function isNoAccess(r: CallResult): boolean {
  return r.code === 1 && !r.timedOut && NO_ACCESS_ANSWERS.some((p) => p.test(r.stderr));
}

const byName = (fields: BoardField[], name: string): BoardField | undefined => fields.find((f) => f.name === name);
const optionId = (fields: BoardField[], name: string, option: string): string | undefined =>
  byName(fields, name)?.options?.find((o) => o.name === option)?.id;

function fieldGaps(fields: BoardField[]): string[] {
  const options = OPTION_GAPS.filter(([f, o]) => optionId(fields, f, o) === undefined).map(
    ([f, o, text]) => `${text} (missing option ${f} / ${o})`,
  );
  const missing = FIELD_GAPS.filter(([f]) => byName(fields, f) === undefined).map(
    ([f, text]) => `${text} (missing field ${f})`,
  );
  return [...options, ...missing];
}

function toFieldIds(fields: BoardField[]): FieldIds {
  return {
    status: byName(fields, 'Status')!.id,
    ready: optionId(fields, 'Status', 'Ready')!,
    inProgress: optionId(fields, 'Status', 'In progress')!,
    runPhase: byName(fields, 'Run phase')!.id,
    plan: optionId(fields, 'Run phase', 'plan')!,
    implement: optionId(fields, 'Run phase', 'implement')!,
    care: optionId(fields, 'Run phase', 'care')!,
    attempt: byName(fields, 'Attempt')!.id,
    runThread: byName(fields, 'Run thread')!.id,
  };
}

async function readFields(gh: Caller, login: string, number: number): Promise<FieldIds | { gap: string }> {
  const name = 'gh project field-list';
  const r = await gh(['project', 'field-list', String(number), '--owner', login, '--limit', '100', '--format', 'json']);
  if (isNoAccess(r)) return { gap: `${NO_ACCESS} (${name}: exit ${r.code})` };
  const body = decodeJson(name, r) as { fields?: BoardField[] } | null;
  if (!Array.isArray(body?.fields)) throw new CommandError(`${name}: unexpected answer`);
  const gaps = fieldGaps(body.fields);
  return gaps.length > 0 ? { gap: gaps.join('\n') } : toFieldIds(body.fields);
}

async function readProjectId(gh: Caller, login: string, number: number): Promise<string> {
  const name = 'gh project view';
  const r = await gh(['project', 'view', String(number), '--owner', login, '--format', 'json', '--jq', '.id']);
  if (r.code !== 0) fail(name, r);
  const id = r.stdout.trim();
  if (id === '') throw new CommandError(`${name}: exit 0: no project id`);
  return id;
}

async function readReadme(gh: Caller, root: 'user' | 'organization', login: string, number: number): Promise<string> {
  const name = 'gh api graphql';
  const args = ['api', 'graphql', '-f', `query=${readmeQuery(root)}`, '-f', `login=${login}`, '-F', `number=${number}`];
  const board = decodeGraphql(name, await gh(args)).owner?.projectV2;
  if (board === null || board === undefined) throw new CommandError(`${name}: the board was not found`);
  return typeof board.readme === 'string' ? board.readme : '';
}

const README_BY_ID = 'query($project: ID!) { node(id: $project) { ... on ProjectV2 { readme } } }';

/** The board readme by the project node id, as the guards read it from the claim facts. */
export async function readReadmeById(gh: Caller, projectId: string): Promise<string> {
  const name = 'gh api graphql';
  const args = ['api', 'graphql', '-f', `query=${README_BY_ID}`, '-f', `project=${projectId}`];
  const board = decodeGraphql(name, await gh(args)).node;
  if (board === null || board === undefined) throw new CommandError(`${name}: the board was not found`);
  return typeof board.readme === 'string' ? board.readme : '';
}

/** The board's node id and its readme: what a notice's fresh read and the takeover guard need. */
export async function readBoardHead(gh: Caller, board: string): Promise<{ projectId: string; readme: string }> {
  const { root, login, number } = parseBoardUrl(board);
  const projectId = await readProjectId(gh, login, number);
  return { projectId, readme: await readReadme(gh, root, login, number) };
}

/** The board's node id, its readme and its run fields; a missing field or option is a `gap` with the wording of Preflight. */
export async function readBoard(
  gh: Caller,
  board: string,
): Promise<{ projectId: string; readme: string; fields: FieldIds | { gap: string } }> {
  const { root, login, number } = parseBoardUrl(board);
  const projectId = await readProjectId(gh, login, number);
  const readme = await readReadme(gh, root, login, number);
  return { projectId, readme, fields: await readFields(gh, login, number) };
}

/** The repository as GitHub spells it, or `{ unreadable: true }` on 404. */
export async function readRepo(
  gh: Caller,
  repo: string,
): Promise<
  { nameWithOwner: string; defaultBranch: string | null; push: boolean; owner: string } | { unreadable: true }
> {
  const name = 'gh api repos';
  const r = await gh(['api', `repos/${repo}`]);
  if (isNotFound(r)) return { unreadable: true };
  const body = decodeJson(name, r) as any;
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
export async function agentLogin(gh: Caller): Promise<string> {
  const name = 'gh api user';
  const r = await gh(['api', 'user', '--jq', '.login']);
  if (r.code !== 0) fail(name, r);
  const login = r.stdout.trim();
  if (login === '') throw new CommandError(`${name}: exit 0: no login`);
  return login;
}

/** The sha a branch points to on the remote, or null on 404. */
export async function remoteHead(gh: Caller, repo: string, branch: string): Promise<string | null> {
  const name = 'gh api git/ref';
  const r = await gh(['api', `repos/${repo}/git/ref/heads/${branch}`]);
  if (isNotFound(r)) return null;
  const sha = (decodeJson(name, r) as any)?.object?.sha;
  if (typeof sha !== 'string') throw new CommandError(`${name}: exit 0: no sha`);
  return sha;
}

/**
 * How far `head` is ahead of `base`, and the change folders `openspec/changes/<name>/` (not `archive/`) with an added file.
 * `per_page` pages the commits only: the first page lists the changed files, up to 300 for the whole comparison, so a list
 * of 300 may be cut and `filesComplete` is false.
 */
export async function compareChanges(
  gh: Caller,
  repo: string,
  base: string,
  head: string,
): Promise<{ aheadBy: number; addedChangeFolders: string[]; filesComplete: boolean }> {
  const name = 'gh api compare';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/compare/${base}...${head}?per_page=100`])) as any;
  if (typeof body?.ahead_by !== 'number') throw new CommandError(`${name}: exit 0: no ahead_by`);
  const files: { filename: string; status: string }[] = Array.isArray(body.files) ? body.files : [];
  const folders = files
    .filter((f) => f.status === 'added')
    .map((f) => CHANGE_FILE.exec(f.filename)?.[1])
    .filter((folder): folder is string => folder !== undefined && folder !== 'archive');
  return {
    aheadBy: body.ahead_by,
    addedChangeFolders: [...new Set(folders)],
    filesComplete: files.length < COMPARE_FILES,
  };
}

/** Ids of the active threads of the project folder titled exactly `key`. */
export function launchKeyThreads(t3: Caller, folder: string, key: string): Promise<string[]> {
  return threadsTitled(t3, folder, key);
}

async function write(gh: Caller, name: string, args: string[]): Promise<void> {
  const r = await gh(args);
  if (r.code !== 0) fail(name, r);
}

/** `gh issue edit <n> --repo <repo> --add-assignee <agent>`. */
export function assignAgent(gh: Caller, repo: string, issue: number, agent: string): Promise<void> {
  return write(gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--add-assignee', agent]);
}

/** `gh issue edit <n> --repo <repo> --remove-assignee <agent>`. */
export function removeAgent(gh: Caller, repo: string, issue: number, agent: string): Promise<void> {
  return write(gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--remove-assignee', agent]);
}

function editField(gh: Caller, facts: ItemRef, fieldId: string, value: string[]): Promise<void> {
  const head = ['project', 'item-edit', '--id', facts.itemId, '--project-id', facts.projectId, '--field-id', fieldId];
  return write(gh, 'gh project item-edit', [...head, ...value]);
}

/** Sets a single select field to one of its options. */
export function setOption(gh: Caller, facts: ItemRef, fieldId: string, optionId: string): Promise<void> {
  return editField(gh, facts, fieldId, ['--single-select-option-id', optionId]);
}

/** Sets a number field. */
export function setNumber(gh: Caller, facts: ItemRef, fieldId: string, n: number): Promise<void> {
  return editField(gh, facts, fieldId, ['--number', String(n)]);
}

/** Sets a text field. */
export function setText(gh: Caller, facts: ItemRef, fieldId: string, text: string): Promise<void> {
  return editField(gh, facts, fieldId, ['--text', text]);
}

/** Clears a field. */
export function clearField(gh: Caller, facts: ItemRef, fieldId: string): Promise<void> {
  return editField(gh, facts, fieldId, ['--clear']);
}

const LINKED_BRANCH = `mutation($issue: ID!, $oid: GitObjectID!, $name: String!) {
  createLinkedBranch(input: {issueId: $issue, oid: $oid, name: $name}) { linkedBranch { id } }
}`;

/**
 * Creates the task branch at the default branch's head and links it to the issue. `createLinkedBranch` needs no local
 * git: `gh issue develop` creates the branch, then fails outside a git checkout when it fetches it.
 */
export async function createBranch(
  gh: Caller,
  facts: Pick<ClaimFacts, 'repo' | 'issueId' | 'branch' | 'defaultBranch'>,
): Promise<void> {
  const { repo, issueId, branch, defaultBranch } = facts;
  const oid = await remoteHead(gh, repo, defaultBranch);
  if (oid === null) throw new CommandError(`gh api git/ref: ${defaultBranch} not found`);
  const name = 'gh api graphql createLinkedBranch';
  const args = ['api', 'graphql', '-f', `query=${LINKED_BRANCH}`, '-f', `issue=${issueId}`, '-f', `oid=${oid}`];
  const r = await gh([...args, '-f', `name=${branch}`]);
  if (r.code !== 0) fail(name, r);
  const data = decodeGraphql(name, r) as any;
  if (data?.createLinkedBranch?.linkedBranch == null) throw new CommandError(`${name}: no linked branch`);
}

/** Deletes the remote branch, which drops its link to the issue. */
export function deleteBranch(gh: Caller, facts: Pick<ClaimFacts, 'repo' | 'branch'>): Promise<void> {
  return write(gh, 'gh api delete branch', [
    'api',
    '-X',
    'DELETE',
    `repos/${facts.repo}/git/refs/heads/${facts.branch}`,
  ]);
}

/** Rereads the item and returns it when `expect` holds; otherwise throws `read-back <what> failed`. */
export async function readBack(
  gh: Caller,
  facts: Pick<ClaimFacts, 'repo' | 'issue' | 'projectId'>,
  expect: (item: BoardItem) => boolean,
  what: string,
): Promise<BoardItem> {
  const { items } = await rereadIssue(gh, facts.repo, facts.issue, facts.projectId);
  const item = items[0];
  if (items.length !== 1 || item === undefined || !expect(item)) throw new CommandError(`read-back ${what} failed`);
  return item;
}
