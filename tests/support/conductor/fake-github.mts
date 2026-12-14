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
  /** What `gh pr view` prints for these care fields; absent ones are not printed. */
  autoMergeRequest?: object | null;
  isDraft?: boolean;
  mergeable?: string;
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

/** Everything the fake answers from: one board item and its issue, the repository, branches, pull requests and more. */
export interface FakeBoardState {
  projectId: string;
  readme: string;
  fields: BoardField[];
  repo: { nameWithOwner: string; owner: string; defaultBranch: string; push: boolean; admin: boolean };
  login: string;
  /** The `updatedAt` of a single select value the fake writes. */
  now: string;
  item: {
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
      author: string;
      labels: string[];
      assignees: string[];
      linkedBranches: string[];
      /** Issues that block this one; none when absent. */
      blockedBy?: { number: number; state: string }[];
      /** Edits newest first. */
      edits: { id: string; editor: string | null; deletedAt: string | null }[];
    };
  };
  /** Branch name to the sha it points to on the remote. */
  heads: Record<string, string>;
  /** Head branch to what `compare` answers for it. */
  compare: Record<string, { aheadBy: number; files: { filename: string; status: string }[] }>;
  prs: FakePr[];
  checks: Record<number, Record<string, unknown>[]>;
  comments: Record<number, unknown[]>;
  /** The issue's own comments, by issue number, in the order they were made. */
  issueComments: Record<number, FakeIssueComment[]>;
  permissions: Record<string, string>;
  /** By handler name (`reread`, `item-edit`, …): runs before each call of that shape, to act as another writer. */
  hooks?: Record<string, (state: FakeBoardState) => void>;
}

class Exit {
  code: number;
  stderr: string;
  constructor(code: number, stderr: string) {
    this.code = code;
    this.stderr = stderr;
  }
}
type Answer = string | object | Exit;
type Handler = (state: FakeBoardState, args: string[], m: RegExpExecArray) => Answer;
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

/** A state for the issue of `reread.json` on the board of `fields.json`; `over` replaces top-level keys. */
export function boardState(over: Partial<FakeBoardState> = {}): FakeBoardState {
  const issue = fixture('reread.json').data.repository.issue;
  const item = issue.projectItems.nodes[0];
  const state: FakeBoardState = {
    projectId: item.project.id,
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
    item: {
      id: item.id,
      type: item.type,
      isArchived: false,
      fields: { status: item.status, phase: item.phase, runPhase: null, attempt: null, runThread: null },
      issue: {
        id: issue.id,
        number: issue.number,
        title: issue.title,
        body: issue.body,
        state: issue.state,
        stateReason: null,
        closedAt: null,
        author: issue.author.login,
        labels: [],
        assignees: [],
        linkedBranches: [],
        edits: [],
      },
    },
    heads: { main: 'sha-main' },
    compare: {},
    prs: [],
    checks: {},
    comments: {},
    issueComments: {},
    permissions: {},
  };
  return Object.assign(state, over);
}

// ---- reads ----

/** `closedByPullRequestsReferences(first: 10, …)` of the reread: `totalCount` counts them all, `nodes` the first ten. */
const CLOSING_PAGE = 10;

const closingPrs = (s: FakeBoardState): FakePr[] => s.prs.filter((p) => p.closes);

function rereadIssue(s: FakeBoardState): object {
  const { issue } = s.item;
  const closing = closingPrs(s);
  const linked = issue.linkedBranches.filter((b) => !closing.some((p) => p.headRefName === b));
  const edits = issue.edits.map((e) => ({
    id: e.id,
    editor: e.editor === null ? null : { login: e.editor },
    deletedAt: e.deletedAt,
  }));
  const node = {
    project: { id: s.projectId },
    id: s.item.id,
    type: s.item.type,
    isArchived: s.item.isArchived,
    ...s.item.fields,
  };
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
  const facts = {
    __typename: 'Issue',
    id: issue.id,
    number: issue.number,
    title: issue.title,
    state: issue.state,
    closedAt: issue.closedAt,
    body: issue.body,
    repository: { nameWithOwner: s.repo.nameWithOwner, owner: { login: s.repo.owner } },
    milestone: null,
    author: { login: issue.author },
    assignees: conn(issue.assignees.map((login) => ({ login }))),
    labels: conn(issue.labels.map((name) => ({ name }))),
    blockedBy: conn((issue.blockedBy ?? []).map((b) => ({ ...b, stateReason: null }))),
    linkedBranches: conn(linked.map((name) => ({ ref: { name } }))),
    closedByPullRequestsReferences: conn(closedBy, CLOSING_PAGE),
    userContentEdits: conn(edits),
    projectItems: conn([node]),
  };
  return { data: { repository: { issue: facts } } };
}

const readmeAnswer = (s: FakeBoardState): object => ({ data: { owner: { projectV2: { readme: s.readme } } } });
/** `node(id: $project) { ... on ProjectV2 { readme } }`, as onboarding-github.md reads a board by its node id. */
const readmeByIdAnswer = (s: FakeBoardState): object => ({ data: { node: { readme: s.readme } } });
const projectView = (s: FakeBoardState): object => ({ id: s.projectId, title: 'Board' });
const fieldList = (s: FakeBoardState): object => ({ fields: s.fields, totalCount: s.fields.length });
const repoInfo = (s: FakeBoardState): object => ({
  full_name: s.repo.nameWithOwner,
  default_branch: s.repo.defaultBranch,
  owner: { login: s.repo.owner },
  permissions: { push: s.repo.push, admin: s.repo.admin },
});
const userInfo = (s: FakeBoardState): object => ({ login: s.login });

function refInfo(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const sha = s.heads[m[2]!];
  return sha === undefined ? NOT_FOUND() : { ref: `refs/heads/${m[2]}`, object: { sha } };
}

/** The head branch a compare names, given as a branch or as the sha it points to. */
const compareBranch = (s: FakeBoardState, name: string): string | undefined =>
  s.heads[name] !== undefined ? name : Object.keys(s.heads).find((b) => s.heads[b] === name);

function compareInfo(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const branch = compareBranch(s, m[3]!);
  if (branch === undefined) return NOT_FOUND();
  const { aheadBy, files } = s.compare[branch] ?? { aheadBy: 0, files: [] };
  return {
    status: aheadBy > 0 ? 'ahead' : 'identical',
    ahead_by: aheadBy,
    behind_by: 0,
    total_commits: aheadBy,
    files,
  };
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
  const pr = s.prs.find((p) => String(p.number) === m[1] || p.url === m[1]);
  return pr === undefined ? new Exit(1, `no pull requests found for ${m[1]}`) : pick(ghPr(s, pr), a);
}

/** The checks of the pull request given by number or by URL. */
const prChecks = (s: FakeBoardState, a: string[], m: RegExpExecArray): Answer =>
  (s.checks[Number(/([0-9]+)$/.exec(m[1]!)?.[1])] ?? []).map((c) => pick(c, a));
const prComments = (s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer => s.comments[Number(m[1])] ?? [];
const permission = (s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer => ({
  permission: s.permissions[m[1]!] ?? 'none',
  user: { login: m[1] },
});

function issueView(s: FakeBoardState, a: string[]): Answer {
  const { issue } = s.item;
  const labels = issue.labels.map((name) => ({ name }));
  return pick({ state: issue.state, stateReason: issue.stateReason, labels, title: issue.title, body: issue.body }, a);
}

/** The issue's comments as `gh api` prints them, oldest first. */
function issueComments(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const list = s.issueComments[Number(m[1])] ?? [];
  return list.map((c) => ({ id: c.id, body: c.body, user: { login: c.author }, created_at: c.createdAt }));
}

/** `gh issue comment`: the comment is added as the agent's, with the next id the issue's comments do not use. */
function issueComment(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const issue = Number(m[1]);
  const held = Object.values(s.issueComments).flat();
  const id = Math.max(0, ...held.map((c) => c.id)) + 1;
  const list = s.issueComments[issue] ?? [];
  list.push({ id, author: s.login, body: String(m[2]), createdAt: s.now });
  s.issueComments[issue] = list;
  return `https://github.com/${s.repo.nameWithOwner}/issues/${issue}#issuecomment-${id}`;
}

// ---- writes ----

function issueEdit(s: FakeBoardState, _a: string[], m: RegExpExecArray): Answer {
  const { issue } = s.item;
  const login = m[4]!;
  if (m[3] === 'add') issue.assignees = [...new Set([...issue.assignees, login])];
  else issue.assignees = issue.assignees.filter((l) => l !== login);
  return `https://github.com/${s.repo.nameWithOwner}/issues/${issue.number}`;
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
  if (flag(a, '--id') !== s.item.id) return new Exit(1, 'item not found');
  if (flag(a, '--project-id') !== s.projectId) return new Exit(1, 'project not found');
  const field = s.fields.find((f) => f.id === flag(a, '--field-id'));
  if (field === undefined) return new Exit(1, 'field not found');
  const value = newFieldValue(s, field, a);
  if (value instanceof Exit) return value;
  s.item.fields[FIELD_KEYS[field.name]!] = value;
  return s.item.id;
}

/** `createLinkedBranch`: the issue must be the item's, the oid a known head; a taken name is an error, as on GitHub. */
function linkedBranch(s: FakeBoardState, a: string[]): Answer {
  const [issue, oid, name] = ['issue', 'oid', 'name'].map((k) => fieldArg(a, k));
  if (issue !== s.item.issue.id) return { errors: [{ message: 'Could not resolve to a node' }] };
  if (!Object.values(s.heads).includes(oid!)) return { errors: [{ message: 'oid not found' }] };
  if (s.heads[name!] !== undefined) return { errors: [{ message: 'branch already exists' }] };
  s.heads[name!] = oid!;
  s.item.issue.linkedBranches = [...new Set([...s.item.issue.linkedBranches, name!])];
  return { data: { createLinkedBranch: { linkedBranch: { id: `LB_${name}` } } } };
}

/** The value of a `-f key=value` argument. */
function fieldArg(args: string[], key: string): string | undefined {
  const i = args.findIndex((v, n) => args[n - 1] === '-f' && v.startsWith(`${key}=`));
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
  {
    name: 'linked-branch',
    match: /^api graphql -f query=mutation[\s\S]*createLinkedBranch/,
    writes: true,
    answer: linkedBranch,
  },
  { name: 'reread', match: /^api graphql -f query=[\s\S]*projectItems/, answer: rereadIssue },
  {
    name: 'readme-node',
    match: /^api graphql -f query=[\s\S]*node\(id: \$project\)[\s\S]*readme/,
    answer: readmeByIdAnswer,
  },
  { name: 'readme', match: /^api graphql -f query=[\s\S]*readme/, answer: readmeAnswer },
  { name: 'project-view', match: /^project view \d+ /, answer: projectView },
  { name: 'field-list', match: /^project field-list /, answer: fieldList },
  { name: 'repo', match: /^api repos\/[^/\s]+\/[^/\s]+( --jq \S+)?$/, answer: repoInfo },
  { name: 'user', match: /^api user( --jq \S+)?$/, answer: userInfo },
  {
    name: 'issue-edit',
    match: /^issue edit (\d+) --repo (\S+) --(add|remove)-assignee (\S+)$/,
    writes: true,
    answer: issueEdit,
  },
  { name: 'item-edit', match: /^project item-edit /, writes: true, answer: itemEdit },
  { name: 'ref', match: /^api repos\/(\S+?)\/git\/ref\/heads\/(\S+?)( --jq \S+)?$/, answer: refInfo },
  {
    name: 'delete-ref',
    match: /^api -X DELETE repos\/(\S+?)\/git\/refs\/heads\/(\S+)$/,
    writes: true,
    answer: deleteRef,
  },
  { name: 'compare', match: /^api repos\/(\S+?)\/compare\/(\S+?)\.\.\.(\S+?)\?\S*( --jq \S+)?$/, answer: compareInfo },
  { name: 'pulls', match: /^api repos\/\S+\/pulls\?/, answer: restPulls },
  { name: 'pr-list', match: /^pr list /, answer: prList },
  { name: 'pr-view', match: /^pr view (\S+) /, answer: prView },
  { name: 'pr-checks', match: /^pr checks (\d+|https:\/\/\S+\/pull\/\d+) /, answer: prChecks },
  { name: 'pr-comments', match: /^api --paginate repos\/\S+\/pulls\/(\d+)\/comments/, answer: prComments },
  { name: 'permission', match: /^api repos\/\S+\/collaborators\/(\S+?)\/permission/, answer: permission },
  { name: 'issue-view', match: /^issue view \d+ /, answer: issueView },
  {
    name: 'issue-comments',
    match: /^api repos\/\S+\/issues\/(\d+)\/comments(\?\S*)?$/,
    answer: issueComments,
  },
  {
    name: 'issue-comment',
    match: /^issue comment (\d+) --repo \S+ --body ([\s\S]*)$/,
    writes: true,
    answer: issueComment,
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
  if (answer instanceof Exit) return { ...base, code: answer.code, stderr: answer.stderr };
  if (typeof answer === 'string') return { ...base, stdout: answer };
  const expr = flag(args, '--jq');
  const shown = expr === undefined ? answer : applyJq(answer, expr);
  return { ...base, stdout: typeof shown === 'string' ? shown : String(JSON.stringify(shown)) };
}

/** A `gh` caller over `state`: the first table entry that matches the joined arguments answers; an unmatched call throws. */
export function fakeGitHub(state: FakeBoardState): Caller & { calls: string[]; writes(): string[] } {
  const calls: string[] = [];
  const written: string[] = [];
  const caller = async (args: readonly string[]): Promise<CallResult> => {
    const line = args.join(' ');
    calls.push(line);
    const entry = TABLE.find((e) => e.match.test(line));
    if (entry === undefined) throw new Error(`fake gh: no handler for: ${line}`);
    state.hooks?.[entry.name]?.(state);
    if (entry.writes) written.push(line);
    const answer = entry.answer(state, [...args], entry.match.exec(line)!);
    return toResult(answer, [...args]);
  };
  return Object.assign(caller, { calls, writes: () => [...written] });
}
