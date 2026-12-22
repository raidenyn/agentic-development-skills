import { readFileSync } from 'node:fs';
import type { BoardField, CallResult, Caller } from '../../../src/conductor/lib/conductor.types.mts';

/** One pull request as the fake keeps it; `closes` says it closes the issue, the rest is what `gh pr` prints. */
export interface FakePr {
  number: number;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  headRefName: string;
  headRepository: string;
  isCrossRepository: boolean;
  body: string;
  url: string;
  author: { login: string };
  authorAssociation: string;
  mergedAt: string | null;
  closes: boolean;
  /** What `headRefOid` prints; the sha of the head branch when absent. */
  headRefOid?: string;
  /** The base branch; the repository's default branch when absent. */
  baseRefName?: string;
  /** What `gh pr view` prints for these care fields; absent ones are not printed. */
  autoMergeRequest?: object | null;
  isDraft?: boolean;
  mergeable?: string;
  mergeStateStatus?: string;
  reviewDecision?: string | null;
  reviewRequests?: unknown[];
  comments?: unknown[];
  reviews?: unknown[];
}

type FieldValue = Record<string, unknown> | null;

/** One comment of the issue as the fake keeps it. */
export interface FakeIssueComment {
  id: number;
  author: string;
  body: string;
  createdAt: string;
}

/** One board item and its issue as the fake keeps them. */
export interface FakeItem {
  id: string;
  type: string;
  isArchived: boolean;
  fields: Record<'status' | 'phase' | 'runPhase' | 'attempt' | 'runThread', FieldValue>;
  issue: {
    id: string;
    number: number;
    title: string;
    body: string;
    state: string;
    stateReason: string | null;
    closedAt: string | null;
    /** The repository's `nameWithOwner`; the state's own repository when absent. */
    repository?: string;
    author: string;
    labels: string[];
    assignees: string[];
    linkedBranches: string[];
    /** Issues that block this one; none when absent. */
    blockedBy?: { number: number; state: string }[];
    /** The milestone the issue is in, by number and GraphQL state; none when absent. */
    milestone?: { number: number; state: string } | null;
    /** Edits newest first. */
    edits: { id: string; editor: string | null; deletedAt: string | null }[];
  };
}

/**
 * One board the fake holds. The first board is the one of `state.item`, `state.readme`, `state.fields` and
 * `state.projectId`, so every test of the single-board fake keeps working.
 */
export interface FakeBoard {
  url: string;
  /** A closed board is not discovered; absent means open. */
  closed?: boolean;
  /** The project node id; the first board reads `state.projectId`. */
  id: string;
  /** The owner path segment, as a board URL has it. */
  kind: 'users' | 'orgs';
  owner: string;
  number: number;
  /** The readme; the first board reads `state.readme`. */
  readme: string;
  /** The fields; the first board reads `state.fields`. */
  fields: BoardField[];
  /** The items; the first board holds `state.item` first. */
  items: FakeItem[];
}

/** One label event of an issue, as the fake keeps it. */
export interface FakeLabelEvent {
  actor: string;
  label: string;
  action: 'labeled' | 'unlabeled';
  createdAt: string;
}

/** One repository hook as GitHub reports it; the secret is never read back. */
export interface FakeHook {
  id: number;
  name: string;
  active: boolean;
  events: string[];
  config: { url: string; content_type: string };
  secret?: string;
}

/** Everything the fake answers from: the boards and their items, the repository, branches, pull requests and more. */
export interface FakeBoardState {
  projectId: string;
  readme: string;
  fields: BoardField[];
  repo: {
    nameWithOwner: string;
    owner: string;
    defaultBranch: string;
    push: boolean;
    admin: boolean;
    allowSquashMerge?: boolean;
    allowMergeCommit?: boolean;
    allowRebaseMerge?: boolean;
  };
  login: string;
  /** The `updatedAt` of a single select value the fake writes. */
  now: string;
  /** The first item of the first board; the tests of one issue change it directly. */
  item: FakeItem;
  /** Every board the fake knows; the first is the board of the fields above. */
  boards: FakeBoard[];
  /** Branch name to the sha it points to on the remote. */
  heads: Record<string, string>;
  /**
   * Head branch to what `compare` answers for it; `mergeBase` is the sha of its merge base commit, and `commits`
   * are the commits the right side has that the left lacks, oldest first (the base tip is the end).
   */
  compare: Record<
    string,
    {
      aheadBy: number;
      files: { filename: string; status: string; previous_filename?: string }[];
      mergeBase?: string;
      commits?: { sha: string }[];
    }
  >;
  /** Which `ref:path` entries the tree holds, for `gh api repos/<repo>/contents/<path>?ref=<ref>`. */
  contents: Record<string, boolean>;
  /** The text of a file by its path, at any ref. */
  fileText: Record<string, string>;
  prs: FakePr[];
  checks: Record<number, Record<string, unknown>[]>;
  /** A failing answer of `gh pr checks <n>`, such as the "no required checks reported" diagnostic. */
  checksDiagnostic?: Record<number, { code: number; stderr: string }>;
  /** Inline review comments by pull request number, as `repos/<repo>/pulls/<n>/comments` prints them. */
  comments: Record<number, unknown[]>;
  /** Pull request conversation comments by number, as `repos/<repo>/issues/<n>/comments` prints them. */
  prComments: Record<number, unknown[]>;
  /** Reviews by pull request number, as `repos/<repo>/pulls/<n>/reviews` prints them. */
  reviews: Record<number, unknown[]>;
  /** Review threads by pull request number, as the GraphQL `reviewThreads` nodes; none when absent. */
  reviewThreads?: Record<number, unknown[]>;
  /** Classic branch protection required check contexts by branch name, for `repos/<repo>/branches/<base>`. */
  branchProtection: Record<string, string[]>;
  /** Rules by branch name, as `repos/<repo>/rules/branches/<base>` prints them. */
  branchRules: Record<string, unknown[]>;
  /** The page size paged REST answers split at; 100 when unset. */
  restPageSize?: number;
  /** The issue's own comments, by `issueKey(repo, issue)`, in the order they were made. */
  issueComments: Record<string, FakeIssueComment[]>;
  /** Label events by `issueKey(repo, issue)`, oldest first. */
  labelEvents: Record<string, FakeLabelEvent[]>;
  /** The `issueKey(repo, issue)` values whose label event list answers 500, as an unreadable list would. */
  labelEventsBroken: string[];
  /** Repository milestones by `nameWithOwner`, each with its REST number and `state`; the fake pages them. */
  milestones: Record<string, { number: number; title: string; state: string }[]>;
  /** Repository hooks by `nameWithOwner`. */
  repoHooks: Record<string, FakeHook[]>;
  /** `admin` reads and writes the repository's hooks; a repository absent here is read as forbidden. */
  hookAccess: Record<string, 'admin' | 'none'>;
  /** The viewer's organizations, by login, as discovery lists them: the ones the viewer is a member of. */
  orgs: string[];
  /** Organizations the token can see but the viewer is not a member of, as the targeted check reads one. */
  otherOrgs: string[];
  /** By login, a GraphQL error type the organization lookup answers instead of a membership: `FORBIDDEN`, `RATE_LIMITED`. */
  orgErrors: Record<string, { type: string; path?: string[]; message: string }>;
  /** The repositories the agent can reach, as discovery lists them; empty derives them from `repo`. */
  reachable: { nameWithOwner: string; owner: string; ownerKind: 'User' | 'Organization' }[];
  /** The URLs of boards whose readme read answers 500, as a failed read does. */
  readmeBroken: string[];
  /** Repository labels by `nameWithOwner`; `gh label create` adds to it. */
  labels: Record<string, string[]>;
  permissions: Record<string, string>;
  /** Logins whose collaborator permission read answers 500. */
  permissionBroken: string[];
  /** By handler name (`reread`, `item-edit`, …): runs before each call of that shape, to act as another writer. */
  hooks?: Record<string, (state: FakeBoardState) => void>;
}

class Exit {
  code: number;
  stderr: string;
  /** The body a failed command still prints, as `gh api graphql` prints a response holding GraphQL errors. */
  stdout: string;
  constructor(code: number, stderr: string, stdout = '') {
    this.code = code;
    this.stderr = stderr;
    this.stdout = stdout;
  }
}
type Answer = string | object | Exit;
type Handler = (state: FakeBoardState, args: string[], m: RegExpExecArray, input?: string) => Answer;
interface Entry {
  name: string;
  match: RegExp;
  writes?: boolean;
  answer: Handler;
}

const FIELD_KEYS: Record<string, keyof FakeBoardState['item']['fields']> = {
  Status: 'status',
  Phase: 'phase',
  'Run phase': 'runPhase',
  Attempt: 'attempt',
  'Run thread': 'runThread',
};
const NOT_FOUND = (): Exit => new Exit(1, 'gh: Not Found (HTTP 404)');
const conn = <T,>(nodes: T[], first = nodes.length) => ({ totalCount: nodes.length, nodes: nodes.slice(0, first) });
const flag = (args: string[], name: string): string | undefined => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const fixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../fixtures/conductor/${name}`, import.meta.url), 'utf8'));

/** The key of one issue's comments and label events: its repository and number together. */
export const issueKey = (repo: string, issue: number): string => `${repo}#${issue}`;

/** What a test may replace of an item: its own parts, the issue's parts and the field values. */
export type FakeItemOver = Partial<Omit<FakeItem, 'issue' | 'fields'>> & {
  issue?: Partial<FakeItem['issue']>;
  fields?: Partial<FakeItem['fields']>;
};

/** A fresh item numbered `number`, as a board of many items needs; `over` replaces its parts. */
export function fakeItem(number: number, over: FakeItemOver = {}): FakeItem {
  const item: FakeItem = {
    id: `PVTI_item_${number}`,
    type: 'ISSUE',
    isArchived: false,
    fields: { status: null, phase: null, runPhase: null, attempt: null, runThread: null },
    issue: {
      id: `I_issue_${number}`,
      number,
      title: `Task ${number}`,
      body: `<!-- task: o/rfc/milestone/${number} -->\nGoal: ${number}.`,
      state: 'OPEN',
      stateReason: null,
      closedAt: null,
      author: 'o',
      labels: [],
      assignees: [],
      linkedBranches: [],
      edits: [],
    },
  };
  return { ...item, ...over, fields: { ...item.fields, ...over.fields }, issue: { ...item.issue, ...over.issue } };
}

/** The board `state.item`, `state.readme`, `state.fields` and `state.projectId` belong to; its values are read live. */
function primaryBoard(state: FakeBoardState): FakeBoard {
  return {
    url: `https://github.com/users/${state.repo.owner}/projects/1`,
    get id() {
      return state.projectId;
    },
    kind: 'users',
    owner: state.repo.owner,
    number: 1,
    get readme() {
      return state.readme;
    },
    get fields() {
      return state.fields;
    },
    items: [state.item],
  };
}

/** The board a URL names, matched by owner (any case) and number; `fallback` answers a board the fake does not list. */
const boardBy = (s: FakeBoardState, owner: string, number: number): FakeBoard | undefined =>
  s.boards.find((b) => b.number === number && b.owner.toLowerCase() === owner.toLowerCase());

const boardOf = (s: FakeBoardState, owner: string, number: number): FakeBoard =>
  boardBy(s, owner, number) ?? s.boards[0]!;

/** Every item of every board. */
const allItems = (s: FakeBoardState): FakeItem[] => s.boards.flatMap((b) => b.items);

/** The repository of an item, as the fake spells it. */
const repoOf = (s: FakeBoardState, item: FakeItem): string => item.issue.repository ?? s.repo.nameWithOwner;

/** The item of one issue of one repository; two repositories may hold the same number. */
const itemOf = (s: FakeBoardState, repo: string, number: number): FakeItem | undefined =>
  allItems(s).find((i) => i.issue.number === number && repoOf(s, i) === repo);

/** The board an item sits on. */
const boardOfItem = (s: FakeBoardState, item: FakeItem): FakeBoard =>
  s.boards.find((b) => b.items.includes(item)) ?? s.boards[0]!;

/** Runs `change` just before each call of the handler named `call`, so a test can act as another writer. */
export function competing(
  state: FakeBoardState,
  call: string,
  change: (state: FakeBoardState) => void,
): FakeBoardState {
  const before = state.hooks?.[call];
  state.hooks = {
    ...state.hooks,
    [call]: (s) => {
      before?.(s);
      change(s);
    },
  };
  return state;
}

/** A state for the issue of `reread.json` on the board of `fields.json`; `over` replaces top-level keys. */
export function boardState(over: Partial<FakeBoardState> = {}): FakeBoardState {
  const issue = fixture('reread.json').data.repository.issue;
  const node = issue.projectItems.nodes[0];
  const item = fakeItem(issue.number, {
    id: node.id,
    type: node.type,
    fields: { status: node.status, phase: node.phase, runPhase: null, attempt: null, runThread: null },
    issue: {
      id: issue.id,
      number: issue.number,
      title: issue.title,
      body: issue.body,
      state: issue.state,
      author: issue.author.login,
    },
  });
  const state: FakeBoardState = {
    projectId: node.project.id,
    readme: '',
    fields: fixture('fields.json').fields,
    repo: {
      nameWithOwner: issue.repository.nameWithOwner,
      owner: issue.repository.owner.login,
      defaultBranch: 'main',
      push: true,
      admin: false,
    },
    login: 'agent-bot',
    now: '2026-12-13T05:00:00Z',
    item,
    boards: [],
    heads: { main: 'sha-main' },
    compare: {},
    contents: {},
    fileText: {},
    prs: [],
    checks: {},
    comments: {},
    prComments: {},
    reviews: {},
    branchProtection: {},
    branchRules: {},
    restPageSize: 100,
    issueComments: {},
    labelEvents: {},
    labelEventsBroken: [],
    milestones: {},
    repoHooks: {},
    hookAccess: {},
    orgs: [],
    otherOrgs: [],
    orgErrors: {},
    reachable: [],
    readmeBroken: [],
    labels: {},
    permissions: {},
    permissionBroken: [],
  };
  Object.assign(state, over);
  state.boards = [primaryBoard(state)];
  return state;
}

// ---- discovery ----

/** One page of a GraphQL list with `first:` and `after: $cursor`, as the discovery queries ask for it. */
function pageOf<T>(nodes: T[], args: string[]): { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: T[] } {
  const size = Number(/first: (\d+)/.exec(fieldArg(args, 'query') ?? '')?.[1] ?? 100);
  const from = Number((fieldArg(args, 'cursor') ?? '').replace('cursor-', '')) || 0;
  const page = nodes.slice(from, from + size);
  const end = from + page.length;
  return { pageInfo: { hasNextPage: end < nodes.length, endCursor: `cursor-${end}` }, nodes: page };
}

/**
 * The real schema's rule: `ProjectV2.owner` is a `ProjectV2Owner`, which does not expose `login` itself, so only the
 * inline fragments on User and Organization select it. A query without them is refused before it answers any board.
 */
function ownerSelection(query: string | undefined): Exit | null {
  const text = query ?? '';
  const ok = text.includes('... on User { login }') && text.includes('... on Organization { login }');
  return ok ? null : new Exit(1, 'gh: GraphQL: Field login does not exist on ProjectV2Owner (HTTP 422)');
}

/** One board as a discovery query returns it: its node id, number, URL and the owner's kind and login. */
const boardNode = (b: FakeBoard) => ({
  id: b.id,
  number: b.number,
  url: b.url,
  closed: b.closed === true,
  owner: { __typename: b.kind === 'orgs' ? 'Organization' : 'User', login: b.owner },
});

/** One page of boards, as every discovery query's `boards` or `repository.projectsV2` prints it. */
const boardPage = (boards: FakeBoard[], args: string[]) => {
  const page = pageOf(boards, args);
  return { pageInfo: page.pageInfo, nodes: page.nodes.map(boardNode) };
};

/** The repositories the agent can reach: what a test named, or the state's own repository, owned by its first path part. */
const reachableOf = (s: FakeBoardState) =>
  s.reachable.length > 0
    ? s.reachable
    : [
        {
          nameWithOwner: s.repo.nameWithOwner,
          owner: s.repo.nameWithOwner.split('/')[0] ?? s.repo.owner,
          ownerKind: 'User' as const,
        },
      ];

const viewerBoards = (s: FakeBoardState, a: string[]): Answer => {
  const bad = ownerSelection(fieldArg(a, 'query'));
  if (bad !== null) return bad;
  return {
    data: {
      viewer: {
        login: s.login,
        boards: boardPage(
          s.boards.filter((b) => b.owner === s.login),
          a,
        ),
      },
    },
  };
};

const viewerOrgs = (s: FakeBoardState, a: string[]): Answer => ({
  data: {
    viewer: {
      organizations: pageOf(
        s.orgs.map((login) => ({ login })),
        a,
      ),
    },
  },
});

const orgBoards = (s: FakeBoardState, a: string[]): Answer => {
  const bad = ownerSelection(fieldArg(a, 'query'));
  if (bad !== null) return bad;
  return {
    data: {
      org: {
        boards: boardPage(
          s.boards.filter((b) => b.owner === fieldArg(a, 'login')),
          a,
        ),
      },
    },
  };
};

const viewerRepos = (s: FakeBoardState, a: string[]): Answer => ({
  data: {
    viewer: {
      repositories: pageOf(
        reachableOf(s).map((r) => ({
          nameWithOwner: r.nameWithOwner,
          owner: { __typename: r.ownerKind, login: r.owner },
        })),
        a,
      ),
    },
  },
});

/** The boards a repository is linked to, as the fake reads the link: a board that holds one of its items. */
const repoBoards = (s: FakeBoardState, a: string[]): Answer => {
  const bad = ownerSelection(fieldArg(a, 'query'));
  if (bad !== null) return bad;
  const repo = `${fieldArg(a, 'owner')}/${fieldArg(a, 'name')}`;
  return {
    data: {
      repository: {
        boards: boardPage(
          s.boards.filter((b) => b.items.some((i) => repoOf(s, i) === repo)),
          a,
        ),
      },
    },
  };
};

const ownerBoards = (s: FakeBoardState, a: string[]): Answer => {
  const bad = ownerSelection(fieldArg(a, 'query'));
  if (bad !== null) return bad;
  return {
    data: {
      owner: {
        boards: boardPage(
          s.boards.filter((b) => b.owner === fieldArg(a, 'login')),
          a,
        ),
      },
    },
  };
};

/** The viewer's login alone, as the hand tick's targeted discoverability check reads it. */
const viewerLogin = (s: FakeBoardState): Answer => ({ data: { viewer: { login: s.login } } });

/** One board's closed flag, as the targeted hand-tick check reads it. */
const boardClosed = (s: FakeBoardState, a: string[]): Answer => {
  const board = boardOf(s, fieldArg(a, 'login') ?? s.repo.owner, Number(fieldArg(a, 'number') ?? 1));
  return { data: { board: { projectV2: { closed: board.closed === true } } } };
};

/** One GraphQL error answer, as `gh api graphql` gives it: exit 1 with the response's JSON body on standard output. */
const graphqlError = (error: FakeBoardState['orgErrors'][string]): Exit =>
  new Exit(1, '', JSON.stringify({ data: { organization: null }, errors: [error] }));

/**
 * One organization as the targeted discoverability check reads it: the viewer's own organization answers its membership,
 * an organization the viewer is not in answers false, a test may inject another GraphQL error, and any other login —
 * a personal account, for one — is GitHub's `NOT_FOUND`, which is no evidence of
 * membership either.
 */
const orgMembership = (s: FakeBoardState, a: string[]): Answer => {
  const login = fieldArg(a, 'login') ?? '';
  if (s.orgs.includes(login)) return { data: { organization: { login, viewerIsAMember: true } } };
  if (s.otherOrgs.includes(login)) return { data: { organization: { login, viewerIsAMember: false } } };
  const failure = s.orgErrors[login];
  if (failure !== undefined) return graphqlError(failure);
  return graphqlError({
    type: 'NOT_FOUND',
    path: ['organization'],
    message: `Could not resolve to an Organization with the login of '${login}'.`,
  });
};

/** One board as the targeted repository check prints it: its number and its owner, no more. */
const accessNode = (b: FakeBoard) => ({
  number: b.number,
  closed: b.closed === true,
  owner: { __typename: b.kind === 'orgs' ? 'Organization' : 'User', login: b.owner },
});

/**
 * One repository as the targeted check reads it: 404 when the agent cannot reach it, otherwise its owner, the agent's
 * permission and the boards that link it.
 */
const repoAccessAnswer = (s: FakeBoardState, a: string[]): Answer => {
  const bad = ownerSelection(fieldArg(a, 'query'));
  if (bad !== null) return bad;
  const repo = `${fieldArg(a, 'owner')}/${fieldArg(a, 'name')}`;
  const reachable = reachableOf(s).find((r) => r.nameWithOwner === repo);
  if (reachable === undefined) return NOT_FOUND();
  const linked = s.boards.filter((b) => b.items.some((i) => repoOf(s, i) === repo));
  const page = pageOf(linked, a);
  return {
    data: {
      repository: {
        viewerPermission: 'WRITE',
        owner: { __typename: reachable.ownerKind, login: reachable.owner },
        access: { pageInfo: page.pageInfo, nodes: page.nodes.map(accessNode) },
      },
    },
  };
};

// ---- reads ----

/** The page sizes of the shared fragments; a list longer than its page keeps its `totalCount` and cuts `nodes`. */
const PAGES = { assignees: 10, labels: 20, blockedBy: 50, linkedBranches: 10, closing: 10, edits: 100 } as const;

const closingPrs = (s: FakeBoardState): FakePr[] => s.prs.filter((p) => p.closes);

/** The `IssueFacts` fragment of one item's issue, as the board read and the reread both return it. */
function issueFacts(s: FakeBoardState, item: FakeItem): Record<string, unknown> {
  const { issue } = item;
  const closing = closingPrs(s);
  const linked = issue.linkedBranches.filter((b) => !closing.some((p) => p.headRefName === b));
  const edits = issue.edits.map((e) => ({
    id: e.id,
    editor: e.editor === null ? null : { login: e.editor },
    deletedAt: e.deletedAt,
  }));
  const repo = repoOf(s, item);
  const closedBy = closing.map(
    ({ number, isCrossRepository, headRefName, authorAssociation, author, mergedAt, headRepository }) => ({
      number,
      isCrossRepository,
      headRefName,
      headRepository: { nameWithOwner: headRepository },
      authorAssociation,
      author,
      mergedAt,
    }),
  );
  return {
    __typename: 'Issue',
    id: issue.id,
    number: issue.number,
    title: issue.title,
    state: issue.state,
    closedAt: issue.closedAt,
    body: issue.body,
    repository: { nameWithOwner: repo, owner: { login: s.repo.owner } },
    milestone: issue.milestone ?? null,
    author: { login: issue.author },
    assignees: conn(
      issue.assignees.map((login) => ({ login })),
      PAGES.assignees,
    ),
    labels: conn(
      issue.labels.map((name) => ({ name })),
      PAGES.labels,
    ),
    blockedBy: conn(
      (issue.blockedBy ?? []).map((b) => ({ ...b, stateReason: null })),
      PAGES.blockedBy,
    ),
    linkedBranches: conn(
      linked.map((name) => ({ ref: { name } })),
      PAGES.linkedBranches,
    ),
    closedByPullRequestsReferences: conn(closedBy, PAGES.closing),
    userContentEdits: conn(edits, PAGES.edits),
  };
}

/** The `content` of an item that is not an issue: a pull request keeps its repository and number, a draft keeps none. */
function otherContent(s: FakeBoardState, item: FakeItem): object {
  if (item.type !== 'PULL_REQUEST') return { __typename: 'DraftIssue' };
  return {
    __typename: 'PullRequest',
    number: item.issue.number,
    repository: { nameWithOwner: repoOf(s, item) },
  };
}

/** One board item node: its run fields and its issue as `content`, as the board query returns it. */
const itemNode = (s: FakeBoardState, item: FakeItem): object => ({
  id: item.id,
  type: item.type,
  isArchived: item.isArchived,
  ...item.fields,
  content: item.type === 'ISSUE' ? issueFacts(s, item) : otherContent(s, item),
});

/** The reread of one issue of one repository, or `null` when no item of that repository has it. */
function rereadIssue(s: FakeBoardState, a: string[]): object {
  const repo = `${fieldArg(a, 'owner')}/${fieldArg(a, 'name')}`;
  const item = itemOf(s, repo, Number(fieldArg(a, 'n')));
  if (item === undefined) return { data: { repository: { issue: null } } };
  const node = { project: { id: boardOfItem(s, item).id }, ...itemNode(s, item) };
  return { data: { repository: { issue: { ...issueFacts(s, item), projectItems: conn([node]) } } } };
}

/** The items of one page of the board query: `items(first: …)` cut at the page the query asks for, after `cursor`. */
/** The guard's full label read: every label of the issue, paged as the query asks. */
function issueLabels(s: FakeBoardState, a: string[]): Answer {
  const repo = `${fieldArg(a, 'owner')}/${fieldArg(a, 'name')}`;
  const item = itemOf(s, repo, Number(fieldArg(a, 'n')));
  if (item === undefined) return { data: { repository: { issue: null } } };
  const size = Number(/labels\(first: (\d+)/.exec(fieldArg(a, 'query') ?? '')?.[1] ?? 100);
  const from = Number((fieldArg(a, 'cursor') ?? '').replace('cursor-', '')) || 0;
  const page = item.issue.labels.slice(from, from + size);
  const end = from + page.length;
  return {
    data: {
      repository: {
        issue: {
          labels: {
            totalCount: item.issue.labels.length,
            pageInfo: { hasNextPage: end < item.issue.labels.length, endCursor: `cursor-${end}` },
            nodes: page.map((name) => ({ name })),
          },
        },
      },
    },
  };
}

function boardItems(s: FakeBoardState, a: string[]): Answer {
  const board = boardOf(s, fieldArg(a, 'login') ?? s.repo.owner, Number(fieldArg(a, 'number') ?? 1));
  const size = Number(/items\(first: (\d+)/.exec(fieldArg(a, 'query') ?? '')?.[1] ?? 100);
  const from = Number((fieldArg(a, 'cursor') ?? '').replace('cursor-', '')) || 0;
  const page = board.items.slice(from, from + size);
  const end = from + page.length;
  const items = {
    pageInfo: { hasNextPage: end < board.items.length, endCursor: `cursor-${end}` },
    nodes: page.map((item) => itemNode(s, item)),
  };
  return { data: { owner: { projectV2: { readme: board.readme, items } } } };
}

/** One page of a repository's milestones, as REST returns them; the page number comes from the query string. */
function repoMilestones(s: FakeBoardState, a: string[], m: RegExpExecArray): Answer {
  const query = new URLSearchParams((a[1] ?? '').split('?')[1] ?? '');
  const page = Number(query.get('page') ?? 1);
  const size = Number(query.get('per_page') ?? 100);
  return (s.milestones[m[1]!] ?? []).slice((page - 1) * size, page * size);
}

/** The label events of one issue; only `labeled` and `unlabeled` are returned, as the timeline holds them. */
function labelEvents(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const key = issueKey(m[1]!, Number(m[2]));
  if (s.labelEventsBroken.includes(key)) return new Exit(1, 'gh: Server Error (HTTP 500)');
  return (s.labelEvents[key] ?? []).map((e) => ({
    event: e.action,
    actor: { login: e.actor },
    label: { name: e.label },
    created_at: e.createdAt,
  }));
}

/** A repository's hooks; a repository the agent is no admin of answers 404, as GitHub does. */
const repositoryHooks = (s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer => {
  const repo = m[1]!;
  return hookAccess(s, repo) === 'admin' ? (s.repoHooks[repo] ?? []) : NOT_FOUND();
};

/** The access the fake grants the agent on a repository's hooks; the board's own repository has admin. */
const hookAccess = (s: FakeBoardState, repo: string): 'admin' | 'none' =>
  s.hookAccess[repo] ?? (repo === s.repo.nameWithOwner ? 'admin' : 'none');

/** The board's readme, or a 500 for a board a test marked as unreadable. */
function readmeAnswer(s: FakeBoardState, a: string[]): Answer {
  const board = boardOf(s, fieldArg(a, 'login') ?? s.repo.owner, Number(fieldArg(a, 'number') ?? 1));
  if (s.readmeBroken.includes(board.url)) return new Exit(1, 'gh: Server Error (HTTP 500)');
  return { data: { owner: { projectV2: { readme: board.readme } } } };
}
/** `node(id: $project) { ... on ProjectV2 { readme } }`, as onboarding-github.md reads a board by its node id. */
const readmeByIdAnswer = (s: FakeBoardState): object => ({ data: { node: { readme: s.readme } } });
const boardFor = (s: FakeBoardState, a: string[]) =>
  boardOf(s, fieldArg(a, 'login') ?? s.repo.owner, Number(fieldArg(a, 'number') ?? 1));
const projectView = (s: FakeBoardState, a: string[]): object => ({
  data: { owner: { projectV2: { id: boardFor(s, a).id } } },
});
const fieldList = (s: FakeBoardState, a: string[]): object => ({
  data: { owner: { projectV2: { fields: { nodes: boardFor(s, a).fields } } } },
});
const repoInfo = (s: FakeBoardState): object => ({
  full_name: s.repo.nameWithOwner,
  default_branch: s.repo.defaultBranch,
  owner: { login: s.repo.owner },
  permissions: { push: s.repo.push, admin: s.repo.admin },
  allow_squash_merge: s.repo.allowSquashMerge ?? true,
  allow_merge_commit: s.repo.allowMergeCommit ?? true,
  allow_rebase_merge: s.repo.allowRebaseMerge ?? true,
});
const userInfo = (s: FakeBoardState): object => ({ login: s.login });

function refInfo(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const sha = s.heads[m[2]!];
  return sha === undefined ? NOT_FOUND() : { ref: `refs/heads/${m[2]}`, object: { sha } };
}

/** The same name ignoring case: `key` when `map` holds it, else a key of `map` whose lower case equals it. */
function keyIgnoringCase(map: Record<string, unknown>, name: string): string | undefined {
  if (Object.hasOwn(map, name)) return name;
  const wanted = name.toLowerCase();
  return Object.keys(map).find((k) => k.toLowerCase() === wanted);
}

/** The branch a compare names, given as an exact branch name or as the sha it points to. */
const compareBranch = (s: FakeBoardState, name: string): string | undefined =>
  Object.hasOwn(s.heads, name) ? name : Object.keys(s.heads).find((b) => s.heads[b] === name);

function compareInfo(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const branch = compareBranch(s, m[3]!);
  if (branch === undefined) return NOT_FOUND();
  const { aheadBy, files, mergeBase, commits } = s.compare[branch] ?? { aheadBy: 0, files: [] };
  return {
    status: aheadBy > 0 ? 'ahead' : 'identical',
    ahead_by: aheadBy,
    behind_by: 0,
    total_commits: aheadBy,
    merge_base_commit: { sha: mergeBase ?? 'merge-base' },
    files,
    commits: commits ?? [],
  };
}

/** Whether `repo` names the fake's repository, ignoring case, as GitHub does for owners and names. */
const sameRepo = (s: FakeBoardState, repo: string): boolean =>
  repo.toLowerCase() === s.repo.nameWithOwner.toLowerCase();

/** The exact branch name when any branch list of the fake holds it; branch names are case-sensitive. */
function branchKey(s: FakeBoardState, branch: string): string | undefined {
  return [s.heads, s.branchProtection, s.branchRules].some((map) => Object.hasOwn(map, branch)) ? branch : undefined;
}

/** `repos/<repo>/branches/<branch>`: its commit sha and the classic protection's required contexts. */
function branchInfo(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  if (!sameRepo(s, m[1]!)) return NOT_FOUND();
  const key = branchKey(s, m[2]!);
  if (key === undefined) return NOT_FOUND();
  const contexts = s.branchProtection[key] ?? [];
  const sha = s.heads[key];
  return {
    name: key,
    ...(sha === undefined ? {} : { commit: { sha } }),
    protection:
      contexts.length === 0
        ? { enabled: false }
        : { enabled: true, required_status_checks: { contexts: [...contexts] } },
  };
}

/** `repos/<repo>/rules/branches/<branch>`: the rules of the branch, empty when none are configured. */
function branchRules(s: FakeBoardState, a: string[], m: RegExpExecArray): Answer {
  if (!sameRepo(s, m[1]!)) return NOT_FOUND();
  return pagedAnswer(s, a, s.branchRules[m[2]!] ?? []);
}

/** The paths the tree at `ref` holds: those of `contents`, and the compared files of the branch whose head it is. */
function pathsAt(s: FakeBoardState, ref: string): string[] {
  const listed = Object.keys(s.contents)
    .filter((key) => s.contents[key] === true && key.startsWith(`${ref}:`))
    .map((key) => key.slice(ref.length + 1));
  const branches = Object.keys(s.compare).filter((branch) => s.heads[branch] === ref);
  return [...listed, ...branches.flatMap((branch) => s.compare[branch]!.files.map((file) => file.filename))];
}

/** `gh api repos/<repo>/contents/<path>?ref=<ref>`: a folder's entries, a file with its text, 404 otherwise. */
function contentsInfo(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const path = m[2]!;
  const paths = pathsAt(s, m[3]!);
  const text = s.fileText[path];
  if (paths.includes(path) && /\.\w+$/.test(path)) {
    return { type: 'file', encoding: 'base64', content: Buffer.from(text ?? '').toString('base64') };
  }
  const below = paths.filter((held) => held.startsWith(`${path}/`)).map((held) => held.slice(path.length + 1));
  if (below.length === 0) return NOT_FOUND();
  return [...new Set(below.map((rest) => rest.split('/')[0]!))].map((name) => ({
    name,
    type: /\.\w+$/.test(name) ? 'file' : 'dir',
  }));
}

// ---- pull requests, checks, comments, permission, issue view ----

const restPr = (p: FakePr): object => ({
  number: p.number,
  state: p.state === 'OPEN' ? 'open' : 'closed',
  merged_at: p.mergedAt,
  html_url: p.url,
  user: p.author,
  author_association: p.authorAssociation,
  head: { ref: p.headRefName, repo: { full_name: p.headRepository } },
});

function restPulls(s: FakeBoardState, a: string[]): Answer {
  const query = new URLSearchParams(a[1]!.split('?')[1]);
  const [owner, ref] = (query.get('head') ?? ':').split(/:(.*)/s);
  const state = query.get('state') ?? 'open';
  const hits = s.prs.filter((p) => p.headRefName === ref && p.headRepository.split('/')[0] === owner);
  const shown = hits.filter((p) => state === 'all' || (state === 'open') === (p.state === 'OPEN'));
  return shown.map(restPr);
}

/** One pull request as REST prints it, or 404 when the repository holds none with that number. */
function singlePull(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const pr = s.prs.find((p) => p.number === Number(m[2]));
  return pr === undefined ? NOT_FOUND() : restPr(pr);
}

/** The keys of `--json a,b` taken from `object`; without `--json` the whole object. */
function pick(object: Record<string, unknown>, args: string[]): object {
  const keys = flag(args, '--json')?.split(',');
  if (keys === undefined) return object;
  return Object.fromEntries(keys.filter((k) => k in object).map((k) => [k, object[k]]));
}

/** The pull request as `gh pr list` and `gh pr view` print it: nested repository, closing references as objects. */
function ghPr(s: FakeBoardState, p: FakePr): Record<string, unknown> {
  const [owner = '', name = ''] = s.repo.nameWithOwner.split('/');
  const issue = s.item.issue.number;
  const base = `https://github.com/${s.repo.nameWithOwner}`;
  const repository = { id: 'R_fake', name, owner: { id: 'O_fake', login: owner } };
  const closing = p.closes ? [{ id: 'I_fake', number: issue, repository, url: `${base}/issues/${issue}` }] : [];
  const headName = p.headRepository.split('/')[1] ?? '';
  return {
    ...p,
    headRefOid: p.headRefOid ?? s.heads[p.headRefName] ?? '',
    headRepository: { id: 'R_head', name: headName, nameWithOwner: p.headRepository },
    baseRefName: p.baseRefName ?? s.repo.defaultBranch,
    isDraft: p.isDraft ?? false,
    mergeable: p.mergeable ?? 'MERGEABLE',
    mergeStateStatus: p.mergeStateStatus ?? 'CLEAN',
    reviewDecision: p.reviewDecision ?? null,
    reviewRequests: p.reviewRequests ?? [],
    autoMergeRequest: p.autoMergeRequest ?? null,
    closingIssuesReferences: closing,
  };
}

const STATES: Record<string, string[]> = { open: ['OPEN'], closed: ['CLOSED', 'MERGED'], merged: ['MERGED'] };

function prList(s: FakeBoardState, a: string[]): Answer {
  const head = flag(a, '--head');
  const repo = flag(a, '--repo');
  const state = flag(a, '--state') ?? 'open';
  const wanted = STATES[state];
  if (wanted === undefined && state !== 'all') throw new Error(`fake gh: invalid --state ${state}`);
  if (repo !== undefined && repo !== s.repo.nameWithOwner) return [];
  const shown = s.prs.filter((p) => p.headRefName === head && (wanted === undefined || wanted.includes(p.state)));
  return shown.map((p) => pick(ghPr(s, p), a));
}

function prView(s: FakeBoardState, a: string[], m: RegExpExecArray): Answer {
  const ref = m[1]!;
  const pr = /^\d+$/.test(ref)
    ? s.prs.find((p) => String(p.number) === ref)
    : s.prs.find((p) => p.url.toLowerCase() === ref.toLowerCase());
  return pr === undefined ? new Exit(1, `no pull requests found for ${ref}`) : pick(ghPr(s, pr), a);
}

/** The checks of the pull request given by number or by URL. */
function prChecks(s: FakeBoardState, a: string[], m: RegExpExecArray): Answer {
  const number = Number(/([0-9]+)$/.exec(m[1]!)?.[1]);
  const diagnostic = s.checksDiagnostic?.[number];
  if (diagnostic !== undefined) return new Exit(diagnostic.code, diagnostic.stderr);
  return (s.checks[number] ?? []).map((c) => pick(c, a));
}

/** One REST list answer: `gh api --paginate` prints each page as its own JSON array, one per line. */
function pagedAnswer(s: FakeBoardState, a: string[], list: unknown[]): Answer {
  if (!a.includes('--paginate')) return list;
  const size = Math.max(1, s.restPageSize ?? 100);
  const pages: string[] = [];
  for (let i = 0; i < list.length; i += size) pages.push(JSON.stringify(list.slice(i, i + size)));
  return pages.length === 0 ? '[]' : pages.join('\n');
}

const prComments = (s: FakeBoardState, a: string[], m: RegExpExecArray): Answer =>
  pagedAnswer(s, a, s.comments[Number(m[2])] ?? []);

const prIssueComments = (s: FakeBoardState, a: string[], m: RegExpExecArray): Answer =>
  pagedAnswer(s, a, s.prComments[Number(m[2])] ?? []);

const prReviews = (s: FakeBoardState, a: string[], m: RegExpExecArray): Answer =>
  pagedAnswer(s, a, s.reviews[Number(m[2])] ?? []);

function reviewThreads(s: FakeBoardState, a: string[]): object {
  const nodes = s.reviewThreads?.[Number(fieldArg(a, 'number'))] ?? [];
  const pullRequest = { reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } };
  return { data: { repository: { pullRequest } } };
}

const permission = (s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer => {
  const login = m[1]!;
  if (s.permissionBroken.some((l) => l.toLowerCase() === login.toLowerCase())) {
    return new Exit(1, 'gh: Server Error (HTTP 500)');
  }
  const key = keyIgnoringCase(s.permissions, login);
  return { permission: key === undefined ? 'none' : s.permissions[key]!, user: { login } };
};

function issueView(s: FakeBoardState, a: string[], m: RegExpExecArray): Answer {
  const { issue } = itemOf(s, m[2]!, Number(m[1])) ?? s.item;
  const labels = issue.labels.map((name) => ({ name }));
  return pick({ state: issue.state, stateReason: issue.stateReason, labels, title: issue.title, body: issue.body }, a);
}

/** The issue's comments as `gh api` prints them, oldest first, by page; the key is the repository and the number. */
function issueComments(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const list = s.issueComments[issueKey(m[1]!, Number(m[2]))] ?? [];
  const query = new URLSearchParams((m[3] ?? '').replace(/^\?/, ''));
  const perPage = Number(query.get('per_page') ?? 100);
  const page = Number(query.get('page') ?? 1);
  const from = (page - 1) * perPage;
  return list
    .slice(from, from + perPage)
    .map((c) => ({ id: c.id, body: c.body, user: { login: c.author }, created_at: c.createdAt }));
}

/** `gh issue comment`: the comment is added as the agent's, with the next id the issue's comments do not use. */
function issueComment(s: FakeBoardState, _a: string[], m: RegExpExecArray, input?: string): Answer {
  const key = issueKey(m[2]!, Number(m[1]));
  const held = Object.values(s.issueComments).flat();
  const id = Math.max(0, ...held.map((c) => c.id)) + 1;
  const list = s.issueComments[key] ?? [];
  list.push({ id, author: s.login, body: String(input ?? ''), createdAt: s.now });
  s.issueComments[key] = list;
  return `https://github.com/${m[2]}/issues/${m[1]}#issuecomment-${id}`;
}

// ---- care writes ----

/** `gh api -X PUT repos/<repo>/pulls/<n>/update-branch -f expected_head_sha=<head>`: refuses a moved head. */
function updateBranch(s: FakeBoardState, a: string[], m: RegExpExecArray): Answer {
  if (!sameRepo(s, m[1]!)) return NOT_FOUND();
  const pr = s.prs.find((p) => p.number === Number(m[2]));
  if (pr === undefined) return NOT_FOUND();
  const head = ghPr(s, pr).headRefOid as string;
  if (fieldArg(a, 'expected_head_sha') !== head) {
    return new Exit(1, 'gh: Head branch was modified. Review and try again. (HTTP 422)');
  }
  return { message: 'Updating pull request', url: pr.url };
}

/** `gh pr merge <n> --repo <repo> --auto --<method> --match-head-commit <head>`. */
function prMergeAuto(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  if (!sameRepo(s, m[2]!)) return NOT_FOUND();
  const pr = s.prs.find((p) => p.number === Number(m[1]));
  if (pr === undefined) return NOT_FOUND();
  if (pr.state !== 'OPEN') return new Exit(1, `gh: Pull request #${pr.number} is ${pr.state}`);
  const head = ghPr(s, pr).headRefOid as string;
  if (m[4] !== head) return new Exit(1, 'gh: Head branch was modified. Review and try again. (HTTP 422)');
  pr.autoMergeRequest = { enabledAt: s.now };
  return { message: 'Auto-merge enabled' };
}

/** `gh pr merge <n> --repo <repo> --disable-auto`. */
function prMergeOff(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  if (!sameRepo(s, m[2]!)) return NOT_FOUND();
  const pr = s.prs.find((p) => p.number === Number(m[1]));
  if (pr === undefined) return NOT_FOUND();
  pr.autoMergeRequest = null;
  return { message: 'Auto-merge disabled' };
}

/** `gh pr edit <url> --body-file -`: GitHub links the issue a closing line names when the base is the default branch. */
function prEditBody(s: FakeBoardState, _a: string[], m: RegExpExecArray, input?: string): Answer {
  const pr = s.prs.find((p) => p.url === m[1]);
  if (pr === undefined) return NOT_FOUND();
  pr.body = String(input ?? '');
  const line = new RegExp(`^Closes #${s.item.issue.number}\\r?$`, 'm');
  if (line.test(pr.body) && (pr.baseRefName ?? s.repo.defaultBranch) === s.repo.defaultBranch) pr.closes = true;
  return pr.url;
}

/** `gh pr edit <n> --repo <repo> --add-reviewer <login>`: the author cannot be requested as reviewer. */
function prEditReviewer(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  if (!sameRepo(s, m[2]!)) return NOT_FOUND();
  const pr = s.prs.find((p) => p.number === Number(m[1]));
  if (pr === undefined) return NOT_FOUND();
  const reviewer = m[3]!;
  if (reviewer === pr.author.login) {
    return new Exit(1, 'gh: Reviews may only be requested from collaborators in a repository. (HTTP 422)');
  }
  pr.reviewRequests = [...(pr.reviewRequests ?? []), { login: reviewer }];
  return { message: `Review requested from ${reviewer}` };
}

// ---- writes ----

function issueEdit(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const item = itemOf(s, m[2]!, Number(m[1]));
  if (item === undefined) return new Exit(1, `no issue ${m[2]}#${m[1]}`);
  const { issue } = item;
  const value = m[5]!;
  if (m[4] === 'assignee') {
    issue.assignees =
      m[3] === 'add' ? [...new Set([...issue.assignees, value])] : issue.assignees.filter((l) => l !== value);
  } else {
    issue.labels = m[3] === 'add' ? [...new Set([...issue.labels, value])] : issue.labels.filter((l) => l !== value);
  }
  return `https://github.com/${m[2]}/issues/${issue.number}`;
}

/** `gh api repos/<repo>/labels/<label>`: the label when the repository holds it, 404 otherwise. */
function labelRead(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const [repo, label] = [m[1]!, m[2]!];
  return (s.labels[repo] ?? []).includes(label) || knownLabels(s, repo).includes(label) ? { name: label } : NOT_FOUND();
}

/** `gh label create`: a label the repository already holds is an error, as on GitHub. */
function labelCreate(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const [label, repo] = [m[1]!, m[2]!];
  const held = new Set([...(s.labels[repo] ?? []), ...knownLabels(s, repo)]);
  if (held.has(label)) return new Exit(1, `label ${label} already exists`);
  s.labels[repo] = [...(s.labels[repo] ?? []), label];
  return label;
}

/** Every label the issues of `repo` carry, so a creation of a label in use is refused. */
const knownLabels = (s: FakeBoardState, repo: string): string[] =>
  s.boards
    .flatMap((b) => b.items)
    .filter((item) => (item.issue.repository ?? s.repo.nameWithOwner) === repo)
    .flatMap((item) => item.issue.labels);

/** `gh api -X POST|PATCH repos/<repo>/hooks[/<id>] --input -`: a hook is created with a fresh id, or updated. */
function hookWrite(s: FakeBoardState, _a: string[], m: RegExpExecArray, body?: string): Answer {
  const repo = m[2]!;
  if (hookAccess(s, repo) !== 'admin') return NOT_FOUND();
  const input = JSON.parse(body ?? '{}');
  const list = s.repoHooks[repo] ?? [];
  const id = m[3] === undefined ? Math.max(0, ...list.map((h) => h.id)) + 1 : Number(m[3]);
  const hook: FakeHook = {
    id,
    name: String(input.name ?? 'web'),
    active: input.active === true,
    events: Array.isArray(input.events) ? input.events.map(String) : [],
    config: {
      url: String(input.config?.url ?? ''),
      content_type: String(input.config?.content_type ?? ''),
    },
  };
  if (typeof input.config?.secret === 'string') hook.secret = input.config.secret;
  s.repoHooks[repo] = [hook, ...list.filter((h) => h.id !== id)];
  return hook;
}

function newFieldValue(s: FakeBoardState, field: BoardField, args: string[]): FieldValue | Exit {
  if (args.includes('--clear')) return null;
  const option = flag(args, '--single-select-option-id');
  if (option !== undefined) {
    const name = field.options?.find((o) => o.id === option)?.name;
    return name === undefined ? new Exit(1, `option ${option} not found`) : { name, updatedAt: s.now };
  }
  const number = flag(args, '--number');
  if (number !== undefined) return { number: Number(number) };
  const text = flag(args, '--text');
  return text === undefined ? new Exit(1, 'no value given') : { text };
}

function itemEdit(s: FakeBoardState, a: string[]): Answer {
  const item = s.boards.flatMap((b) => b.items).find((i) => i.id === flag(a, '--id'));
  if (item === undefined) return new Exit(1, 'item not found');
  const board = s.boards.find((b) => b.items.includes(item))!;
  if (flag(a, '--project-id') !== board.id) return new Exit(1, 'project not found');
  const field = board.fields.find((f) => f.id === flag(a, '--field-id'));
  if (field === undefined) return new Exit(1, 'field not found');
  const value = newFieldValue(s, field, a);
  if (value instanceof Exit) return value;
  item.fields[FIELD_KEYS[field.name]!] = value;
  return item.id;
}

/** `createLinkedBranch`: the issue must be the item's, the oid a known head; a taken name is an error, as on GitHub. */
function linkedBranch(s: FakeBoardState, a: string[]): Answer {
  const [issue, oid, name] = ['issue', 'oid', 'name'].map((k) => fieldArg(a, k));
  const item = allItems(s).find((i) => i.issue.id === issue);
  if (item === undefined) return { errors: [{ message: 'Could not resolve to a node' }] };
  if (!Object.values(s.heads).includes(oid!)) return { errors: [{ message: 'oid not found' }] };
  if (s.heads[name!] !== undefined) return { errors: [{ message: 'branch already exists' }] };
  s.heads[name!] = oid!;
  item.issue.linkedBranches = [...new Set([...item.issue.linkedBranches, name!])];
  return { data: { createLinkedBranch: { linkedBranch: { id: `LB_${name}` } } } };
}

/** The value of a `-f key=value` or `-F key=value` argument. */
function fieldArg(args: string[], key: string): string | undefined {
  const i = args.findIndex((v, n) => (args[n - 1] === '-f' || args[n - 1] === '-F') && v.startsWith(`${key}=`));
  return i < 0 ? undefined : args[i]!.slice(key.length + 1);
}

function deleteRef(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const name = m[2]!;
  if (s.heads[name] === undefined) return new Exit(1, 'gh: Reference does not exist (HTTP 422)');
  delete s.heads[name];
  s.item.issue.linkedBranches = s.item.issue.linkedBranches.filter((b) => b !== name);
  return '';
}

const TABLE: Entry[] = [
  { name: 'viewer-login', match: /^api graphql -f query=query \{ viewer \{ login \} \}$/, answer: viewerLogin },
  {
    name: 'board-closed',
    match:
      /^api graphql -f query=[\s\S]*board: (?:user|organization)\(login: \$login\) \{ projectV2\(number: \$number\) \{ closed \} \}/,
    answer: boardClosed,
  },
  {
    name: 'org-membership',
    match:
      /^api graphql -f query=query\(\$login: String!\) \{ organization\(login: \$login\) \{ login viewerIsAMember \} \}/,
    answer: orgMembership,
  },
  {
    name: 'repo-access',
    match: /^api graphql -f query=[\s\S]*access: projectsV2\(/,
    answer: repoAccessAnswer,
  },
  {
    name: 'viewer-boards',
    match: /^api graphql -f query=[\s\S]*viewer \{ login boards: projectsV2\(first: \d+, after: \$cursor\)/,
    answer: viewerBoards,
  },
  {
    name: 'viewer-orgs',
    match: /^api graphql -f query=[\s\S]*organizations\(first: \d+, after: \$cursor\)/,
    answer: viewerOrgs,
  },
  {
    name: 'org-boards',
    match: /^api graphql -f query=[\s\S]*org: organization\(login: \$login\) \{ boards: projectsV2\(/,
    answer: orgBoards,
  },
  {
    name: 'viewer-repos',
    match: /^api graphql -f query=[\s\S]*repositories\(first: \d+, after: \$cursor, affiliations:/,
    answer: viewerRepos,
  },
  {
    name: 'repo-boards',
    match: /^api graphql -f query=[\s\S]*repository\(owner: \$owner, name: \$name\) \{ boards: projectsV2\(/,
    answer: repoBoards,
  },
  {
    name: 'owner-user-boards',
    match: /^api graphql -f query=[\s\S]*owner: user\(login: \$login\) \{ boards: projectsV2\(/,
    answer: ownerBoards,
  },
  {
    name: 'owner-org-boards',
    match: /^api graphql -f query=[\s\S]*owner: organization\(login: \$login\) \{ boards: projectsV2\(/,
    answer: ownerBoards,
  },
  {
    name: 'linked-branch',
    match: /^api graphql -f query=mutation[\s\S]*createLinkedBranch/,
    writes: true,
    answer: linkedBranch,
  },
  { name: 'board-items', match: /^api graphql -f query=[\s\S]*items\(first:[\s\S]*pageInfo/, answer: boardItems },
  { name: 'review-threads', match: /^api graphql -f query=[\s\S]*reviewThreads\(/, answer: reviewThreads },
  { name: 'reread', match: /^api graphql -f query=[\s\S]*projectItems/, answer: rereadIssue },
  {
    name: 'issue-labels',
    match: /^api graphql -f query=[\s\S]*labels\(first:[\s\S]*pageInfo/,
    answer: issueLabels,
  },
  {
    name: 'readme-node',
    match: /^api graphql -f query=[\s\S]*node\(id: \$project\)[\s\S]*readme/,
    answer: readmeByIdAnswer,
  },
  { name: 'readme', match: /^api graphql -f query=[\s\S]*readme/, answer: readmeAnswer },
  {
    name: 'project-view',
    match: /^api graphql -f query=[\s\S]*projectV2\(number: \$number\) \{ id \}/,
    answer: projectView,
  },
  { name: 'field-list', match: /^api graphql -f query=[\s\S]*\{ fields\(first: 100\)/, answer: fieldList },
  { name: 'repo', match: /^api repos\/[^/\s]+\/[^/\s]+( --jq \S+)?$/, answer: repoInfo },
  { name: 'user', match: /^api user( --jq \S+)?$/, answer: userInfo },
  {
    name: 'issue-edit',
    match: /^issue edit (\d+) --repo (\S+) --(add|remove)-(assignee|label) (\S+)$/,
    writes: true,
    answer: issueEdit,
  },
  {
    name: 'label-read',
    match: /^api repos\/(\S+\/\S+)\/labels\/([^/\s]+)$/,
    answer: labelRead,
  },
  {
    name: 'label-create',
    match: /^label create (\S+) --repo (\S+)( --color \S+)?( --description [\s\S]+)?$/,
    writes: true,
    answer: labelCreate,
  },
  { name: 'item-edit', match: /^project item-edit /, writes: true, answer: itemEdit },
  { name: 'ref', match: /^api repos\/(\S+?)\/git\/ref\/heads\/(\S+?)( --jq \S+)?$/, answer: refInfo },
  {
    name: 'branch',
    match: /^api repos\/([^/\s]+\/[^/\s]+)\/branches\/([^?\s]+)(\?\S*)?( --jq \S+)?$/,
    answer: branchInfo,
  },
  {
    name: 'rules-branches',
    match: /^api (?:--paginate )?repos\/([^/\s]+\/[^/\s]+)\/rules\/branches\/([^?\s]+)(\?\S*)?( --jq \S+)?$/,
    answer: branchRules,
  },
  {
    name: 'delete-ref',
    match: /^api -X DELETE repos\/(\S+?)\/git\/refs\/heads\/(\S+)$/,
    writes: true,
    answer: deleteRef,
  },
  {
    name: 'compare',
    match: /^api repos\/(\S+?)\/compare\/(\S+?)\.\.\.(\S+?)(\?\S*)?( --jq \S+)?$/,
    answer: compareInfo,
  },
  {
    name: 'contents',
    match: /^api repos\/(\S+\/\S+)\/contents\/(\S+)\?ref=(\S+)$/,
    answer: contentsInfo,
  },
  { name: 'pulls', match: /^api repos\/\S+\/pulls\?/, answer: restPulls },
  { name: 'pull', match: /^api repos\/(\S+\/\S+)\/pulls\/(\d+)$/, answer: singlePull },
  { name: 'pr-list', match: /^pr list /, answer: prList },
  { name: 'pr-view', match: /^pr view (\S+) /, answer: prView },
  { name: 'pr-checks', match: /^pr checks (\d+|https:\/\/\S+\/pull\/\d+) /, answer: prChecks },
  {
    name: 'pr-comments',
    match: /^api --paginate repos\/([^/\s]+\/[^/\s]+)\/pulls\/(\d+)\/comments(?:\?\S*)?$/,
    answer: prComments,
  },
  {
    name: 'pr-reviews',
    match: /^api --paginate repos\/([^/\s]+\/[^/\s]+)\/pulls\/(\d+)\/reviews(?:\?\S*)?$/,
    answer: prReviews,
  },
  {
    name: 'pr-issue-comments',
    match: /^api --paginate repos\/([^/\s]+\/[^/\s]+)\/issues\/(\d+)\/comments(?:\?\S*)?$/,
    answer: prIssueComments,
  },
  { name: 'permission', match: /^api repos\/\S+\/collaborators\/(\S+?)\/permission/, answer: permission },
  { name: 'issue-view', match: /^issue view (\d+) --repo (\S+)/, answer: issueView },
  {
    name: 'issue-comments',
    match: /^api repos\/(\S+\/\S+)\/issues\/(\d+)\/comments(\?\S*)?$/,
    answer: issueComments,
  },
  { name: 'label-events', match: /^api repos\/(\S+\/\S+)\/issues\/(\d+)\/events(\?\S*)?$/, answer: labelEvents },
  { name: 'milestones', match: /^api repos\/(\S+\/\S+)\/milestones\?\S*$/, answer: repoMilestones },
  { name: 'hooks', match: /^api repos\/(\S+\/\S+)\/hooks\?\S*$/, answer: repositoryHooks },
  {
    name: 'hook-write',
    match: /^api -X (POST|PATCH) repos\/(\S+\/\S+)\/hooks(?:\/(\d+))? --input -$/,
    writes: true,
    answer: hookWrite,
  },
  {
    name: 'issue-comment',
    match: /^issue comment (\d+) --repo (\S+) --body-file -$/,
    writes: true,
    answer: issueComment,
  },
  {
    name: 'update-branch',
    match: /^api -X PUT repos\/(\S+\/\S+)\/pulls\/(\d+)\/update-branch -f expected_head_sha=(\S+)$/,
    writes: true,
    answer: updateBranch,
  },
  {
    name: 'pr-merge-auto',
    match: /^pr merge (\d+) --repo (\S+) --auto --(squash|merge|rebase) --match-head-commit (\S+)$/,
    writes: true,
    answer: prMergeAuto,
  },
  {
    name: 'pr-merge-off',
    match: /^pr merge (\d+) --repo (\S+) --disable-auto$/,
    writes: true,
    answer: prMergeOff,
  },
  { name: 'pr-edit-body', match: /^pr edit (\S+) --body-file -$/, writes: true, answer: prEditBody },
  {
    name: 'pr-edit-reviewer',
    match: /^pr edit (\d+) --repo (\S+) --add-reviewer (\S+)$/,
    writes: true,
    answer: prEditReviewer,
  },
];

// ---- the caller ----

/** The value of `--jq` applied to `value`: `length` or a path such as `.object.sha`. */
function applyJq(value: unknown, expr: string): unknown {
  if (expr === 'length') return (value as unknown[]).length;
  if (!expr.startsWith('.')) throw new Error(`fake gh: unsupported --jq ${expr}`);
  return expr
    .slice(1)
    .split('.')
    .filter((key) => key !== '')
    .reduce((v: any, key) => v?.[key], value);
}

function toResult(answer: Answer, args: string[]): CallResult {
  const base = { code: 0, stdout: '', stderr: '', timedOut: false };
  if (answer instanceof Exit) return { ...base, code: answer.code, stderr: answer.stderr, stdout: answer.stdout };
  if (typeof answer === 'string') return { ...base, stdout: answer };
  const expr = flag(args, '--jq');
  const shown = expr === undefined ? answer : applyJq(answer, expr);
  return { ...base, stdout: typeof shown === 'string' ? shown : String(JSON.stringify(shown)) };
}

/** A `gh` caller over `state`: the first table entry that matches the joined arguments answers; an unmatched call throws. */
export function fakeGitHub(state: FakeBoardState): Caller & { calls: string[]; writes(): string[] } {
  const calls: string[] = [];
  const written: string[] = [];
  const caller = async (args: readonly string[], opts?: { input?: string }): Promise<CallResult> => {
    const line = args.join(' ');
    calls.push(line);
    const entry = TABLE.find((e) => e.match.test(line));
    if (entry === undefined) throw new Error(`fake gh: no handler for: ${line}`);
    state.hooks?.[entry.name]?.(state);
    if (entry.writes) written.push(line);
    const answer = entry.answer(state, [...args], entry.match.exec(line)!, opts?.input);
    return toResult(answer, [...args]);
  };
  return Object.assign(caller, { calls, writes: () => [...written] });
}
