import { covered } from './coverage.mts';
import { CommandError, decodeJson, fail } from './github.mts';
import { careRemarks, readRawRemarks, remarkLogin, unansweredRemarks } from './remarks.mts';
import { readRestList } from './rest.mts';
import type {
  CallResult,
  Caller,
  CareCheck,
  CareRound,
  ChecksClass,
  ClaimFacts,
  Deps,
  Found,
  PrRef,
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

const BUCKETS = new Set(['pass', 'fail', 'pending', 'skipping', 'cancel']);
const HEAD_REVIEW = /^(?:- )?Head review: .*, head ([0-9a-f]{7,40})\s*$/i;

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

// ---- the care read ----

const CARE_READ_FIELDS =
  'number,url,state,isDraft,mergeable,mergeStateStatus,reviewDecision,headRefOid,headRefName,baseRefName,autoMergeRequest,body,reviewRequests';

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
  const rules = await readRestList(gh, `repos/${repo}/rules/branches/${base}`, 'gh api rules');
  return rules.flatMap(ruleContexts);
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

/**
 * The full read of a pull request: merged and closed first; an open one with every field a decision needs. Its remarks
 * are the unanswered ones, or, with a `cutoff`, those that came after it.
 */
export async function readCare(
  deps: Deps,
  v: { facts: Pick<ClaimFacts, 'repo' | 'project' | 'agent'>; url: string; cutoff?: string; runId: string },
): Promise<CareRound> {
  const { facts, url } = v;
  const view = await readCarePull(deps.gh, url);
  if (view.state === 'MERGED') return { state: 'merged' };
  if (view.state === 'CLOSED') return { state: 'closed' };
  if (view.state !== 'OPEN') throw new CommandError(`gh pr view: exit 0: unexpected state ${String(view.state)}`);
  const head = view.headRefOid as string;
  const base = view.baseRefName as string;
  const branch = view.headRefName as string;
  const branchRead = await readBranch(deps.gh, facts.repo, base);
  const rules = await readRules(deps.gh, facts.repo, base);
  const required = [...new Set([...branchRead.contexts, ...rules])];
  const checks = await readCareChecks(deps.gh, url);
  const lists = await readRawRemarks(deps.gh, facts.repo, view.number, v.cutoff !== undefined);
  const remarks =
    v.cutoff === undefined
      ? await unansweredRemarks(deps.gh, facts.repo, view.number, lists.comments, lists.reviews, facts.agent)
      : await careRemarks(deps.gh, facts.repo, lists, v.cutoff, facts.agent);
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
