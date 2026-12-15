import { CommandError, decodeJson, fail, isNotFound } from './github.mts';
import type {
  CallResult,
  Caller,
  CareCase,
  CareView,
  ChecksClass,
  ClaimFacts,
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
