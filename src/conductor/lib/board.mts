import { CommandError, decodeGraphql, decodeJson, fail, isForbidden, isNotFound } from './github.mts';
import { threadsTitled } from './server.mts';
import type {
  BoardField,
  BoardItem,
  BoardOther,
  BoardRead,
  BodyEdit,
  CallResult,
  Caller,
  ClaimFacts,
  Deps,
  FieldIds,
  Hook,
  IssueComment,
  IssueContent,
  ItemRef,
  LabelEvent,
} from './conductor.types.mts';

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

/** Each body edit built from its own node: its id, its editor's login or null, and whether it was deleted. */
function bodyEdits(nodes: any[]): BodyEdit[] {
  return nodes.map((e: any) => ({
    id: String(e.id),
    editor: typeof e.editor?.login === 'string' ? e.editor.login : null,
    deleted: e.deletedAt !== null && e.deletedAt !== undefined,
  }));
}

/** The issue's items on this board, the issue's facts as their content, and its edits newest first. */
export async function rereadIssue(
  gh: Caller,
  repo: string,
  issue: number,
  projectId: string,
): Promise<{ items: BoardItem[]; editIds: string[]; edits: BodyEdit[]; editsComplete: boolean }> {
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
  const editNodes: any[] = found.userContentEdits.nodes;
  const editIds: string[] = editNodes.map((e: any) => String(e.id));
  const edits = bodyEdits(editNodes);
  const editsComplete = found.userContentEdits.totalCount === editNodes.length;
  const items = nodes.filter((n: any) => n.project.id === projectId).map((n: any) => toItem(n, found, editIds));
  return { items, editIds, edits, editsComplete };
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
  /not been granted the required scopes/,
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

/*
 * The id and the fields are queries of their own: `gh project view` and `gh project field-list` also fetch the board's
 * items with every field value, so one field list costs about 100 rate limit points and these queries cost 1.
 */
function boardQuery(root: 'user' | 'organization', selection: string): string {
  return `query($login: String!, $number: Int!) { owner: ${root}(login: $login) { projectV2(number: $number) { ${selection} } } }`;
}

const FIELDS_SELECTION =
  'fields(first: 100) { nodes { ... on ProjectV2Field { id name } ... on ProjectV2IterationField { id name } ... on ProjectV2SingleSelectField { id name options { id name } } } }';

function queryBoard(gh: Caller, query: string, login: string, number: number): Promise<CallResult> {
  return gh(['api', 'graphql', '-f', `query=${query}`, '-f', `login=${login}`, '-F', `number=${number}`]);
}

function boardOf(name: string, r: CallResult): any {
  const board = decodeGraphql(name, r).owner?.projectV2;
  if (board === null || board === undefined) throw new CommandError(`${name}: the board was not found`);
  return board;
}

async function readFields(
  gh: Caller,
  root: 'user' | 'organization',
  login: string,
  number: number,
): Promise<FieldIds | { gap: string }> {
  const name = 'gh api graphql (board fields)';
  const r = await queryBoard(gh, boardQuery(root, FIELDS_SELECTION), login, number);
  if (isNoAccess(r)) return { gap: `${NO_ACCESS} (${name}: exit ${r.code})` };
  const fields: BoardField[] | undefined = boardOf(name, r).fields?.nodes;
  if (!Array.isArray(fields)) throw new CommandError(`${name}: unexpected answer`);
  const gaps = fieldGaps(fields);
  return gaps.length > 0 ? { gap: gaps.join('\n') } : toFieldIds(fields);
}

async function readProjectId(
  gh: Caller,
  root: 'user' | 'organization',
  login: string,
  number: number,
): Promise<string> {
  const name = 'gh api graphql (board id)';
  const r = await queryBoard(gh, boardQuery(root, 'id'), login, number);
  if (r.code !== 0) fail(name, r);
  const id = boardOf(name, r).id;
  if (typeof id !== 'string' || id === '') throw new CommandError(`${name}: exit 0: no project id`);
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
  const projectId = await readProjectId(gh, root, login, number);
  return { projectId, readme: await readReadme(gh, root, login, number) };
}

/** The board's node id, its readme and its run fields; a missing field or option is a `gap` with the wording of Preflight. */
export async function readBoard(
  gh: Caller,
  board: string,
): Promise<{ projectId: string; readme: string; fields: FieldIds | { gap: string } }> {
  const { root, login, number } = parseBoardUrl(board);
  const projectId = await readProjectId(gh, root, login, number);
  const readme = await readReadme(gh, root, login, number);
  return { projectId, readme, fields: await readFields(gh, root, login, number) };
}

/** The query of the board read: the readme and one page of items with every fact the tick judges. */
function boardItemsQuery(root: 'user' | 'organization'): string {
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
function toBoardItem(node: any): BoardItem | null {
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
    content: { ...facts, editIds: [] } as IssueContent,
  };
}

/** One item that is not an issue, with the identity a report names it by; a draft item has no repository or number. */
function toBoardOther(node: any): BoardOther {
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
function nextCursor(name: string, pageInfo: any): string | null {
  if (pageInfo?.hasNextPage !== true) return null;
  const cursor = pageInfo.endCursor;
  if (typeof cursor !== 'string' || cursor === '') throw new CommandError(`${name}: the next page has no cursor`);
  return cursor;
}

/** One page of the board read: its items and other items, its readme and the cursor of the next page. */
async function readBoardPage(
  gh: Caller,
  root: 'user' | 'organization',
  login: string,
  number: number,
  cursor?: string,
): Promise<{ items: BoardItem[]; others: BoardOther[]; readme: string; cursor: string | null }> {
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
  const nodes = project.items.nodes.filter((n: any) => typeof n === 'object' && n !== null);
  const items = nodes.map(toBoardItem).filter((i: BoardItem | null): i is BoardItem => i !== null);
  const others = nodes.filter((n: any) => n?.content?.__typename !== 'Issue').map(toBoardOther);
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
] as const;

/** True when a nested list of the item holds more entries than the read returned. */
function itemTruncated(item: BoardItem): boolean {
  return CONNECTIONS.some((key) => {
    const list = item.content[key] as { totalCount?: unknown; nodes?: unknown } | undefined;
    const nodes = Array.isArray(list?.nodes) ? list.nodes.length : 0;
    return typeof list?.totalCount === 'number' && list.totalCount > nodes;
  });
}

/** The milestones the items hold, by repository: each number with the state the item's fragment gives it. */
function itemMilestones(items: BoardItem[]): Map<string, Map<number, string>> {
  const held = new Map<string, Map<number, string>>();
  for (const item of items) {
    const milestone = item.content.milestone;
    if (!milestone) continue;
    const repo = item.content.repository.nameWithOwner;
    const numbers = held.get(repo) ?? new Map<number, string>();
    numbers.set(milestone.number, milestone.state);
    held.set(repo, numbers);
  }
  return held;
}

/** The titles of one repository's milestones by number, every page; a 404 is no title. */
async function readMilestoneTitles(gh: Caller, repo: string): Promise<Map<number, string>> {
  const name = 'gh api repos/milestones';
  const titles = new Map<number, string>();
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
async function readMilestones(gh: Caller, items: BoardItem[]): Promise<{ title: string; open: boolean }[]> {
  const milestones: { title: string; open: boolean }[] = [];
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
export async function readBoardItems(deps: Deps, board: string): Promise<BoardRead> {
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

// ---- issue comments, label events and labels ----

/** One comment of `gh api`, reduced to the fields a record is read from. */
function toComment(raw: any): IssueComment | null {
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
export async function readAllLabels(gh: Caller, repo: string, issue: number): Promise<string[] | null> {
  const name = 'gh api graphql';
  const [owner, repoName] = splitRepo(repo);
  const names: string[] = [];
  let cursor: string | null = null;
  for (;;) {
    const args: string[] = [
      'api',
      'graphql',
      '-f',
      `query=${LABELS}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `name=${repoName}`,
    ];
    const page: string[] = cursor === null ? args : [...args, '-f', `cursor=${cursor}`];
    const labels: any = decodeGraphql(name, await gh([...page, '-F', `n=${issue}`])).repository?.issue?.labels;
    if (!Array.isArray(labels?.nodes)) return null;
    names.push(...labels.nodes.map((node: any) => String(node.name)));
    if (labels.pageInfo?.hasNextPage !== true) return names;
    if (typeof labels.pageInfo.endCursor !== 'string' || labels.pageInfo.endCursor === '') return null;
    cursor = labels.pageInfo.endCursor;
  }
}

/** The issue's comments, every page, or null when a page cannot be read or is not a list. */
export async function readComments(deps: Deps, repo: string, issue: number): Promise<IssueComment[] | null> {
  const comments: IssueComment[] = [];
  for (let page = 1; ; page += 1) {
    const r = await deps.gh(['api', `repos/${repo}/issues/${issue}/comments?per_page=${COMMENTS_PAGE}&page=${page}`]);
    if (r.code !== 0) return null;
    let body: unknown;
    try {
      body = JSON.parse(r.stdout);
    } catch {
      return null;
    }
    if (!Array.isArray(body)) return null;
    comments.push(...body.map(toComment).filter((c): c is IssueComment => c !== null));
    if (body.length < COMMENTS_PAGE) return comments;
  }
}

/** Posts one comment on the issue and returns its id; a refusal throws, so the caller decides what a failed write means. */
export async function postComment(deps: Deps, repo: string, issue: number, body: string): Promise<number> {
  const name = 'gh issue comment';
  const r = await deps.gh(['issue', 'comment', String(issue), '--repo', repo, '--body-file', '-'], { input: body });
  if (r.code !== 0) fail(name, r);
  const id = COMMENT_ID.exec(r.stdout.trim())?.[1];
  if (id === undefined) throw new CommandError(`${name}: exit 0: no comment id`);
  return Number(id);
}

/** One label event of the issue's list, or null for another kind of event. */
function toLabelEvent(raw: any): LabelEvent | null {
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
export async function readLabelEvents(deps: Deps, repo: string, issue: number): Promise<LabelEvent[] | null> {
  const r = await deps.gh(['api', `repos/${repo}/issues/${issue}/events?per_page=${EVENTS_PAGE}`]);
  if (r.code !== 0) return null;
  let body: unknown;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(body) || body.length >= EVENTS_PAGE) return null;
  return body.map(toLabelEvent).filter((e): e is LabelEvent => e !== null);
}

/** `gh issue edit <n> --repo <repo> --add-label <label>`. */
export function addLabel(deps: Deps, repo: string, issue: number, label: string): Promise<void> {
  return write(deps.gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--add-label', label]);
}

/** `gh issue edit <n> --repo <repo> --remove-label <label>`. */
export function removeLabel(deps: Deps, repo: string, issue: number, label: string): Promise<void> {
  return write(deps.gh, 'gh issue edit', ['issue', 'edit', String(issue), '--repo', repo, '--remove-label', label]);
}

/** `gh label create <label> --repo <repo>` with its colour and description; the caller creates a label only after reading that it is missing. */
export function createLabel(
  deps: Deps,
  repo: string,
  label: string,
  look: { color?: string; description?: string } = {},
): Promise<void> {
  const args = ['label', 'create', label, '--repo', repo];
  if (look.color !== undefined) args.push('--color', look.color);
  if (look.description !== undefined) args.push('--description', look.description);
  return write(deps.gh, 'gh label create', args);
}

// ---- repository hooks ----

/** One hook of `gh api`, reduced to the fields the trigger check reads. */
function toHook(raw: any): Hook {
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
export async function readHooks(deps: Deps, repo: string): Promise<Hook[] | 'forbidden'> {
  const name = 'gh api repos/hooks';
  const r = await deps.gh(['api', `repos/${repo}/hooks?per_page=${HOOK_PAGE}`]);
  if (isForbidden(r)) return 'forbidden';
  const body = decodeJson(name, r);
  if (!Array.isArray(body)) throw new CommandError(`${name}: unexpected answer`);
  return body.map(toHook);
}

/** The JSON body of a hook create or update; the secret travels in the body, never in the arguments. */
function hookBody(hook: Hook): Record<string, unknown> {
  const config: Record<string, string> = { url: hook.url, content_type: hook.contentType };
  if (hook.secret !== undefined) config.secret = hook.secret;
  return { name: hook.name || 'web', active: hook.active, events: [...hook.events], config };
}

/** Creates or updates a repository hook; `forbidden` when the token may not write it. */
export async function writeHook(deps: Deps, repo: string, hook: Hook): Promise<'ok' | 'forbidden'> {
  const method = hook.id === null ? 'POST' : 'PATCH';
  const path = hook.id === null ? `repos/${repo}/hooks` : `repos/${repo}/hooks/${hook.id}`;
  const args = ['api', '-X', method, path, '--input', '-'];
  const r = await deps.gh(args, { input: JSON.stringify(hookBody(hook)) });
  if (isForbidden(r)) return 'forbidden';
  if (r.code !== 0) fail('gh api repos/hooks', r);
  return 'ok';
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
