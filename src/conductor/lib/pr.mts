import { covered } from './coverage.mts';
import { CommandError, decodeJson, fail, isNotFound } from './github.mts';
import type {
  CallResult,
  Caller,
  CareCase,
  CareCheck,
  CareRemark,
  CareRound,
  CareView,
  ChecksClass,
  ClaimFacts,
  Deps,
  Found,
  PrRef,
  PrRound,
  Remark,
} from './conductor.types.mts';

const FIELDS = 'number,url,state,isCrossRepository,headRepository,headRefName,closingIssuesReferences,mergedAt';

/** The pull requests of `list` that are the task's: same repository and branch, no fork, closing `issue`. */
export function selectClosing(list: readonly PrRef[], repo: string, branch: string, issue: number): PrRef[] {
  const prefix = `https://github.com/${repo}/pull/`;
  return list.filter(
    (pr) =>
      pr.url.startsWith(prefix) &&
      pr.headRepository === repo &&
      !pr.isCrossRepository &&
      pr.headRefName === branch &&
      pr.closes.includes(issue),
  );
}

// The numbers of the closing references that belong to `repo`.
export function closesIn(refs: unknown, repo: string): number[] {
  const wanted = repo.toLowerCase();
  const list = Array.isArray(refs) ? refs : [];
  return list
    .filter((r) => `${r?.repository?.owner?.login}/${r?.repository?.name}`.toLowerCase() === wanted)
    .map((r) => r.number as number);
}

const PR_STATES = new Set(['OPEN', 'CLOSED', 'MERGED']);

function toRef(raw: any, repo: string): PrRef {
  if (typeof raw?.number !== 'number' || !PR_STATES.has(raw.state))
    throw new CommandError('pr list: exit 0: unexpected answer');
  return {
    number: raw.number,
    url: String(raw.url),
    state: raw.state,
    headRefName: String(raw.headRefName),
    headRepository: String(raw.headRepository?.nameWithOwner),
    isCrossRepository: raw.isCrossRepository === true,
    closes: closesIn(raw.closingIssuesReferences, repo),
    mergedAt: raw.mergedAt ?? null,
  };
}

/** The pull request of the task branch that closes the issue: none, many, or the one. */
export async function findPullRequest(
  gh: Caller,
  facts: Pick<ClaimFacts, 'repo' | 'branch' | 'issue'>,
): Promise<Found> {
  const { repo, branch, issue } = facts;
  const r = await gh(['pr', 'list', '--repo', repo, '--head', branch, '--state', 'all', '--json', FIELDS]);
  const list = decodeJson('pr list', r);
  if (!Array.isArray(list)) throw new CommandError('pr list: exit 0: unexpected answer');
  const hits = selectClosing(
    list.map((raw) => toRef(raw, repo)),
    repo,
    branch,
    issue,
  );
  if (hits.length === 0) return { kind: 'none' };
  return hits.length === 1 ? { kind: 'one', pr: hits[0]! } : { kind: 'many', count: hits.length };
}

const CARE_FIELDS = 'state,isDraft,mergeable,headRefOid,autoMergeRequest,body,comments,reviews';
const BUCKETS = new Set(['pass', 'fail', 'pending', 'skipping', 'cancel']);
const HEAD_REVIEW = /^(?:- )?Head review: .*, head ([0-9a-f]{7,40})\s*$/i;
const WRITE_ACCESS = new Set(['admin', 'write', 'maintain']);
const PR_NUMBER = /\/pull\/([0-9]+)$/;

const isBucket = (c: any): c is { bucket: string } =>
  c !== null && typeof c === 'object' && typeof c.bucket === 'string' && BUCKETS.has(c.bucket);

/** The class of `gh pr checks --required --json name,state,bucket`, from the buckets and not the exit code. */
export function decodeRequiredChecks(r: CallResult): ChecksClass {
  if (r.code === 1 && /no (required )?checks reported/.test(r.stderr)) return 'none';
  if (r.code !== 0) fail('gh pr checks', r);
  const list = decodeJson('gh pr checks', r);
  if (!Array.isArray(list) || !list.every(isBucket)) fail('gh pr checks', { ...r, stderr: 'unexpected output' });
  if (list.some((c) => c.bucket === 'fail' || c.bucket === 'cancel')) return 'failed';
  if (list.some((c) => c.bucket === 'pending')) return 'pending';
  return list.length === 0 ? 'none' : 'passed';
}

/** The lower-cased head shas of the body's `Head review: … head <sha>` lines, in order. */
export function reviewedHeads(body: string): string[] {
  return body
    .replaceAll('\r\n', '\n')
    .split('\n')
    .flatMap((line) => {
      const sha = HEAD_REVIEW.exec(line)?.[1];
      return sha === undefined ? [] : [sha.toLowerCase()];
    });
}

// Whether a `Head review: … head <sha>` line of the body names `head`: the sha is a prefix of it, case ignored.
function namesHead(body: string | undefined, head: string): boolean {
  const current = head.toLowerCase();
  return reviewedHeads(body ?? '').some((sha) => current.startsWith(sha));
}

/** The care-needed cases of an open pull request, each keyed `<kind>@<head>`. */
export function careCases(
  view: CareView,
  checks: ChecksClass,
  newWriteComments: number,
  reportedHead: string,
): CareCase[] {
  const head = view.headRefOid;
  const reviewed = namesHead(view.body, head);
  const autoOn = view.autoMergeRequest !== null && view.autoMergeRequest !== undefined;
  const found: [CareCase['kind'], boolean][] = [
    ['check', checks === 'failed'],
    ['conflict', view.mergeable === 'CONFLICTING'],
    ['comment', newWriteComments > 0],
    ['draft', view.isDraft === true],
    ['unreviewed-head', !reviewed],
    ['auto-on-unreviewed', autoOn && !reviewed],
    ['auto-off-reviewed', !autoOn && reviewed && head.toLowerCase() !== reportedHead.toLowerCase()],
  ];
  return found.filter(([, on]) => on).map(([kind]) => ({ kind, head, key: `${kind}@${head}` }));
}

/** The cases of `cases` whose key is not acknowledged yet. */
export function unacknowledged(cases: readonly CareCase[], acked: readonly string[]): CareCase[] {
  return cases.filter((c) => !acked.includes(c.key));
}

async function readCareView(gh: Caller, url: string): Promise<any> {
  const r = await gh(['pr', 'view', url, '--json', CARE_FIELDS]);
  const view = decodeJson('gh pr view', r) as any;
  if (view === null || typeof view !== 'object' || typeof view.headRefOid !== 'string') {
    fail('gh pr view', { ...r, stderr: 'unexpected output' });
  }
  return view;
}

const listOf = (v: unknown): any[] => (Array.isArray(v) ? v : []);

// The comments and reviews of the view and the inline comments, as author and time.
function remarksOf(view: any, inline: unknown): Remark[] {
  return [
    ...listOf(view.comments).map((c) => ({ author: c?.author?.login ?? null, at: c?.createdAt ?? null })),
    ...listOf(view.reviews).map((c) => ({ author: c?.author?.login ?? null, at: c?.submittedAt ?? null })),
    ...listOf(inline).map((c) => ({ author: c?.user?.login ?? null, at: c?.created_at ?? null })),
  ];
}

// The authors of the remarks made after `cutoff` by someone other than the agent, one per remark.
function newAuthors(remarks: readonly Remark[], cutoff: string, agent: string): string[] {
  const after = Date.parse(cutoff);
  if (Number.isNaN(after)) throw new CommandError(`the care cut-off is not a time: ${cutoff.slice(0, 40)}`);
  const self = agent.toLowerCase();
  return remarks
    .filter((m) => m.author !== null && m.at !== null && Date.parse(m.at) > after)
    .map((m) => m.author!)
    .filter((login) => login.toLowerCase() !== self);
}

async function hasWriteAccess(gh: Caller, repo: string, login: string): Promise<boolean> {
  const r = await gh(['api', `repos/${repo}/collaborators/${login}/permission`]);
  if (isNotFound(r)) return false;
  return WRITE_ACCESS.has((decodeJson('gh api permission', r) as any)?.permission);
}

// How many new comments, inline comments and reviews come from accounts with write access.
async function newWriteComments(
  gh: Caller,
  facts: ClaimFacts,
  url: string,
  view: any,
  cutoff: string,
): Promise<number> {
  const number = PR_NUMBER.exec(url)?.[1];
  if (number === undefined) throw new CommandError(`not a pull request URL: ${url}`);
  const r = await gh(['api', '--paginate', `repos/${facts.repo}/pulls/${number}/comments`]);
  const authors = newAuthors(remarksOf(view, decodeJson('gh api pulls comments', r)), cutoff, facts.agent);
  const writers = new Set<string>();
  for (const login of new Set(authors)) {
    if (await hasWriteAccess(gh, facts.repo, login)) writers.add(login);
  }
  return authors.filter((login) => writers.has(login)).length;
}

/** One care round's read: merged and closed first; for an open pull request its care-needed cases. */
export async function readRound(
  gh: Caller,
  facts: ClaimFacts,
  url: string,
  cutoff: string,
  reportedHead: string,
): Promise<PrRound> {
  const view = await readCareView(gh, url);
  if (view.state === 'MERGED') return { state: 'merged' };
  if (view.state === 'CLOSED') return { state: 'closed' };
  if (view.state !== 'OPEN') throw new CommandError(`gh pr view: exit 0: unexpected state ${String(view.state)}`);
  const checks = decodeRequiredChecks(await gh(['pr', 'checks', url, '--required', '--json', 'name,state,bucket']));
  const comments = await newWriteComments(gh, facts, url, view, cutoff);
  return { state: 'open', cases: careCases(view, checks, comments, reportedHead) };
}

// ---- the full care read ----

const CARE_READ_FIELDS =
  'number,url,state,isDraft,mergeable,mergeStateStatus,reviewDecision,headRefOid,headRefName,baseRefName,autoMergeRequest,body,reviewRequests';

type RemarkKind = 'comment' | 'review' | 'inline';
type RawRemarks = { comments: any[]; reviews: any[]; inline: any[] };
type RemarkEntry = { kind: RemarkKind; raw: any; login: string };

function parseCutoff(cutoff: string): number {
  const after = Date.parse(cutoff);
  if (Number.isNaN(after)) throw new CommandError(`the care cut-off is not a time: ${cutoff.slice(0, 40)}`);
  return after;
}

async function readCarePull(gh: Caller, url: string): Promise<any> {
  const r = await gh(['pr', 'view', url, '--json', CARE_READ_FIELDS]);
  const view = decodeJson('gh pr view', r) as any;
  const ok =
    view !== null &&
    typeof view === 'object' &&
    typeof view.state === 'string' &&
    typeof view.number === 'number' &&
    typeof view.url === 'string' &&
    typeof view.headRefOid === 'string' &&
    typeof view.headRefName === 'string' &&
    typeof view.baseRefName === 'string';
  if (!ok) fail('gh pr view', { ...r, stderr: 'unexpected output' });
  return view;
}

/** The board's spelling of a name GitHub returned, when they differ only in letter case. */
function pickName(viewName: string, boardName: string): string {
  return viewName.toLowerCase() === boardName.toLowerCase() ? boardName : viewName;
}

const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

async function readBranch(gh: Caller, repo: string, base: string): Promise<{ contexts: string[]; tip: string | null }> {
  const name = 'gh api branch';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/branches/${base}`])) as any;
  if (body === null || typeof body !== 'object') throw new CommandError(`${name}: exit 0: unexpected answer`);
  return {
    contexts: stringsOf(body.protection?.required_status_checks?.contexts),
    tip: typeof body.commit?.sha === 'string' ? body.commit.sha : null,
  };
}

function ruleContexts(rule: any): string[] {
  if (rule?.type !== 'required_status_checks') return [];
  const params = rule.parameters;
  const listed = Array.isArray(params?.required_status_checks) ? params.required_status_checks : [];
  const contexts = listed.map((item: any) => (typeof item === 'string' ? item : item?.context));
  return [...contexts, ...stringsOf(params?.contexts)].filter((c): c is string => typeof c === 'string');
}

async function readRules(gh: Caller, repo: string, base: string): Promise<string[]> {
  const name = 'gh api rules';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/rules/branches/${base}`]));
  if (!Array.isArray(body)) throw new CommandError(`${name}: exit 0: unexpected answer`);
  return body.flatMap(ruleContexts);
}

function toCareCheck(raw: any): CareCheck | null {
  const name = raw?.name;
  const bucket = raw?.bucket;
  if (typeof name !== 'string' || typeof bucket !== 'string' || !BUCKETS.has(bucket)) return null;
  return {
    name,
    bucket,
    link: typeof raw?.link === 'string' ? raw.link : '',
    completedAt: typeof raw?.completedAt === 'string' ? raw.completedAt : null,
  };
}

async function readCareChecks(gh: Caller, url: string): Promise<CareCheck[]> {
  const r = await gh(['pr', 'checks', url, '--required', '--json', 'name,state,bucket,link,completedAt']);
  if (r.code === 1 && /no (required )?checks reported/.test(r.stderr)) return [];
  if (r.code !== 0) fail('gh pr checks', r);
  const list = decodeJson('gh pr checks', r);
  if (!Array.isArray(list)) fail('gh pr checks', { ...r, stderr: 'unexpected output' });
  const checks = list.map(toCareCheck);
  if (checks.some((c) => c === null)) fail('gh pr checks', { ...r, stderr: 'unexpected output' });
  return checks as CareCheck[];
}

function advanceJsonScan(ch: string, scan: { depth: number; quoted: boolean; escaped: boolean }): boolean {
  if (scan.quoted) {
    if (scan.escaped) scan.escaped = false;
    else if (ch === '\\') scan.escaped = true;
    else if (ch === '"') scan.quoted = false;
    return false;
  }
  if (ch === '"') scan.quoted = true;
  else if (ch === '[' || ch === '{') scan.depth += 1;
  else if (ch === ']' || ch === '}') {
    scan.depth -= 1;
    return scan.depth === 0;
  }
  return false;
}

// The end offset of the first complete JSON object or array in `text`, or -1 when it is not closed.
function endOfJsonValue(text: string): number {
  const scan = { depth: 0, quoted: false, escaped: false };
  for (let i = 0; i < text.length; i++) {
    if (advanceJsonScan(text[i]!, scan)) return i + 1;
  }
  return -1;
}

// `gh api --paginate` prints one JSON array per page; any number of them is one list.
function decodeJsonPages(name: string, r: CallResult): unknown[] {
  if (r.code !== 0) fail(name, r);
  let rest = r.stdout.trim();
  const all: unknown[] = [];
  while (rest.length > 0) {
    const end = endOfJsonValue(rest);
    if (end < 0) throw new CommandError(`${name}: exit 0: output is not JSON`);
    let value: unknown;
    try {
      value = JSON.parse(rest.slice(0, end));
    } catch {
      throw new CommandError(`${name}: exit 0: output is not JSON`);
    }
    if (!Array.isArray(value)) throw new CommandError(`${name}: exit 0: unexpected answer`);
    all.push(...value);
    rest = rest.slice(end).trimStart();
  }
  return all;
}

async function readRestList(gh: Caller, path: string, name: string): Promise<any[]> {
  return decodeJsonPages(name, await gh(['api', '--paginate', path]));
}

async function readRawRemarks(gh: Caller, repo: string, number: number): Promise<RawRemarks> {
  const comments = await readRestList(gh, `repos/${repo}/issues/${number}/comments`, 'gh api comments');
  const reviews = await readRestList(gh, `repos/${repo}/pulls/${number}/reviews`, 'gh api reviews');
  const inline = await readRestList(gh, `repos/${repo}/pulls/${number}/comments`, 'gh api inline comments');
  return { comments, reviews, inline };
}

function remarkLogin(raw: any): string | null {
  return typeof raw?.user?.login === 'string' ? raw.user.login : null;
}

function remarkAt(raw: any): string | null {
  if (typeof raw?.created_at === 'string') return raw.created_at;
  return typeof raw?.submitted_at === 'string' ? raw.submitted_at : null;
}

function isEmptyApproval(raw: any): boolean {
  return raw?.state === 'APPROVED' && String(raw?.body ?? '').trim() === '';
}

function remarkCandidate(kind: RemarkKind, raw: any, after: number, self: string): RemarkEntry | null {
  if (kind === 'review' && isEmptyApproval(raw)) return null;
  const login = remarkLogin(raw);
  if (login === null || login.toLowerCase() === self) return null;
  const at = remarkAt(raw);
  const time = at === null ? NaN : Date.parse(at);
  return time > after ? { kind, raw, login } : null;
}

function remarkEntries(lists: RawRemarks, after: number, agent: string): RemarkEntry[] {
  const self = agent.toLowerCase();
  const sources: [RemarkKind, any[]][] = [
    ['comment', lists.comments],
    ['review', lists.reviews],
    ['inline', lists.inline],
  ];
  return sources.flatMap(([kind, list]) =>
    list.flatMap((raw) => {
      const entry = remarkCandidate(kind, raw, after, self);
      return entry === null ? [] : [entry];
    }),
  );
}

async function careRemarks(
  gh: Caller,
  repo: string,
  lists: RawRemarks,
  cutoff: string,
  agent: string,
): Promise<CareRemark[]> {
  const after = parseCutoff(cutoff);
  const entries = remarkEntries(lists, after, agent);
  const writers = new Set<string>();
  for (const login of new Set(entries.map((e) => e.login))) {
    if (await hasWriteAccess(gh, repo, login)) writers.add(login.toLowerCase());
  }
  const remarks: CareRemark[] = [];
  for (const { kind, raw, login } of entries) {
    if (!writers.has(login.toLowerCase())) continue;
    const id = raw?.id;
    if (typeof id !== 'number' && typeof id !== 'string') continue;
    remarks.push({ key: `${kind}/${id}`, url: String(raw?.html_url ?? '') });
  }
  return remarks;
}

function reviewerAsked(view: any, reviews: readonly any[], agent: string): boolean {
  const requests = Array.isArray(view.reviewRequests) ? view.reviewRequests : [];
  if (requests.length > 0) return true;
  const self = agent.toLowerCase();
  return reviews.some((raw) => {
    const login = remarkLogin(raw);
    return login === null || login.toLowerCase() !== self;
  });
}

async function readCompare(
  gh: Caller,
  repo: string,
  head: string,
  base: string,
): Promise<{ behindBy: number; tip: string | null }> {
  const name = 'gh api compare';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/compare/${head}...${base}`])) as any;
  if (typeof body?.ahead_by !== 'number') throw new CommandError(`${name}: exit 0: no ahead_by`);
  const commits = Array.isArray(body.commits) ? body.commits : [];
  const last = commits.at(-1);
  return { behindBy: body.ahead_by, tip: typeof last?.sha === 'string' ? last.sha : null };
}

/** One care round's full read: merged and closed first; an open pull request with every field care decides on. */
export async function readCare(
  deps: Deps,
  v: { facts: ClaimFacts; url: string; cutoff: string; runId: string },
): Promise<CareRound> {
  const { facts, url } = v;
  const view = await readCarePull(deps.gh, url);
  if (view.state === 'MERGED') return { state: 'merged' };
  if (view.state === 'CLOSED') return { state: 'closed' };
  if (view.state !== 'OPEN') throw new CommandError(`gh pr view: exit 0: unexpected state ${String(view.state)}`);
  const head = view.headRefOid as string;
  const base = pickName(view.baseRefName, facts.defaultBranch);
  const branch = pickName(view.headRefName, facts.branch);
  const branchRead = await readBranch(deps.gh, facts.repo, base);
  const rules = await readRules(deps.gh, facts.repo, base);
  const required = [...new Set([...branchRead.contexts, ...rules])];
  const checks = await readCareChecks(deps.gh, url);
  const lists = await readRawRemarks(deps.gh, facts.repo, view.number);
  const remarks = await careRemarks(deps.gh, facts.repo, lists, v.cutoff, facts.agent);
  const compared = await readCompare(deps.gh, facts.repo, head, base);
  const baseTip = compared.tip ?? branchRead.tip;
  if (baseTip === null) throw new CommandError('gh api branch: exit 0: no base commit sha');
  const body = typeof view.body === 'string' ? view.body : '';
  const isCovered = await covered(deps.git, {
    project: facts.project,
    branch,
    base,
    head,
    body,
    runId: v.runId,
  });
  const mergeable = view.mergeable === 'MERGEABLE' || view.mergeable === 'CONFLICTING' ? view.mergeable : 'UNKNOWN';
  return {
    state: 'open',
    number: view.number,
    url: view.url,
    head,
    baseTip,
    behindBy: compared.behindBy,
    draft: view.isDraft === true,
    mergeable,
    mergeState: typeof view.mergeStateStatus === 'string' ? view.mergeStateStatus : '',
    review: typeof view.reviewDecision === 'string' ? view.reviewDecision : '',
    autoMerge: view.autoMergeRequest !== null && view.autoMergeRequest !== undefined,
    covered: isCovered,
    reviewerAsked: reviewerAsked(view, lists.reviews, facts.agent),
    required,
    checks,
    remarks,
  };
}
