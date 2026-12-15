// Generated from src/conductor/lib/pr.mts by scripts/build.mts. Do not edit.
import { covered } from './coverage.mjs';
import { CommandError, decodeJson, fail, isNotFound } from './github.mjs';

const FIELDS = 'number,url,state,isCrossRepository,headRepository,headRefName,closingIssuesReferences,mergedAt';

/** The pull requests of `list` that are the task's: same repository and branch, no fork, closing `issue`. */
export function selectClosing(list, repo, branch, issue) {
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
export function closesIn(refs, repo) {
  const wanted = repo.toLowerCase();
  const list = Array.isArray(refs) ? refs : [];
  return list
    .filter((r) => `${r?.repository?.owner?.login}/${r?.repository?.name}`.toLowerCase() === wanted)
    .map((r) => r.number);
}

const PR_STATES = new Set(['OPEN', 'CLOSED', 'MERGED']);

function toRef(raw, repo) {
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
export async function findPullRequest(gh, facts) {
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
  return hits.length === 1 ? { kind: 'one', pr: hits[0] } : { kind: 'many', count: hits.length };
}

const CARE_FIELDS = 'state,isDraft,mergeable,headRefOid,autoMergeRequest,body,comments,reviews';
const BUCKETS = new Set(['pass', 'fail', 'pending', 'skipping', 'cancel']);
const HEAD_REVIEW = /^(?:- )?Head review: .*, head ([0-9a-f]{7,40})\s*$/i;
const WRITE_ACCESS = new Set(['admin', 'write', 'maintain']);
const PR_NUMBER = /\/pull\/([0-9]+)$/;

const isBucket = (c) => c !== null && typeof c === 'object' && typeof c.bucket === 'string' && BUCKETS.has(c.bucket);

/** The class of `gh pr checks --required --json name,state,bucket`, from the buckets and not the exit code. */
export function decodeRequiredChecks(r) {
  if (r.code === 1 && /no (required )?checks reported/.test(r.stderr)) return 'none';
  if (r.code !== 0) fail('gh pr checks', r);
  const list = decodeJson('gh pr checks', r);
  if (!Array.isArray(list) || !list.every(isBucket)) fail('gh pr checks', { ...r, stderr: 'unexpected output' });
  if (list.some((c) => c.bucket === 'fail' || c.bucket === 'cancel')) return 'failed';
  if (list.some((c) => c.bucket === 'pending')) return 'pending';
  return list.length === 0 ? 'none' : 'passed';
}

/** The lower-cased head shas of the body's `Head review: … head <sha>` lines, in order. */
export function reviewedHeads(body) {
  return body
    .replaceAll('\r\n', '\n')
    .split('\n')
    .flatMap((line) => {
      const sha = HEAD_REVIEW.exec(line)?.[1];
      return sha === undefined ? [] : [sha.toLowerCase()];
    });
}

// Whether a `Head review: … head <sha>` line of the body names `head`: the sha is a prefix of it, case ignored.
function namesHead(body, head) {
  const current = head.toLowerCase();
  return reviewedHeads(body ?? '').some((sha) => current.startsWith(sha));
}

/** The care-needed cases of an open pull request, each keyed `<kind>@<head>`. */
export function careCases(view, checks, newWriteComments, reportedHead) {
  const head = view.headRefOid;
  const reviewed = namesHead(view.body, head);
  const autoOn = view.autoMergeRequest !== null && view.autoMergeRequest !== undefined;
  const found = [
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
export function unacknowledged(cases, acked) {
  return cases.filter((c) => !acked.includes(c.key));
}

async function readCareView(gh, url) {
  const r = await gh(['pr', 'view', url, '--json', CARE_FIELDS]);
  const view = decodeJson('gh pr view', r);
  if (view === null || typeof view !== 'object' || typeof view.headRefOid !== 'string') {
    fail('gh pr view', { ...r, stderr: 'unexpected output' });
  }
  return view;
}

const listOf = (v) => (Array.isArray(v) ? v : []);

// The comments and reviews of the view and the inline comments, as author and time.
function remarksOf(view, inline) {
  return [
    ...listOf(view.comments).map((c) => ({ author: c?.author?.login ?? null, at: c?.createdAt ?? null })),
    ...listOf(view.reviews).map((c) => ({ author: c?.author?.login ?? null, at: c?.submittedAt ?? null })),
    ...listOf(inline).map((c) => ({ author: c?.user?.login ?? null, at: c?.created_at ?? null })),
  ];
}

// The authors of the remarks made after `cutoff` by someone other than the agent, one per remark.
function newAuthors(remarks, cutoff, agent) {
  const after = Date.parse(cutoff);
  if (Number.isNaN(after)) throw new CommandError(`the care cut-off is not a time: ${cutoff.slice(0, 40)}`);
  const self = agent.toLowerCase();
  return remarks
    .filter((m) => m.author !== null && m.at !== null && Date.parse(m.at) > after)
    .map((m) => m.author)
    .filter((login) => login.toLowerCase() !== self);
}

async function hasWriteAccess(gh, repo, login) {
  const r = await gh(['api', `repos/${repo}/collaborators/${login}/permission`]);
  if (isNotFound(r)) return false;
  return WRITE_ACCESS.has(decodeJson('gh api permission', r)?.permission);
}

// How many new comments, inline comments and reviews come from accounts with write access.
async function newWriteComments(gh, facts, url, view, cutoff) {
  const number = PR_NUMBER.exec(url)?.[1];
  if (number === undefined) throw new CommandError(`not a pull request URL: ${url}`);
  const r = await gh(['api', '--paginate', `repos/${facts.repo}/pulls/${number}/comments`]);
  const authors = newAuthors(remarksOf(view, decodeJson('gh api pulls comments', r)), cutoff, facts.agent);
  const writers = new Set();
  for (const login of new Set(authors)) {
    if (await hasWriteAccess(gh, facts.repo, login)) writers.add(login);
  }
  return authors.filter((login) => writers.has(login)).length;
}

/** One care round's read: merged and closed first; for an open pull request its care-needed cases. */
export async function readRound(gh, facts, url, cutoff, reportedHead) {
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

function parseCutoff(cutoff) {
  const after = Date.parse(cutoff);
  if (Number.isNaN(after)) throw new CommandError(`the care cut-off is not a time: ${cutoff.slice(0, 40)}`);
  return after;
}

async function readCarePull(gh, url) {
  const r = await gh(['pr', 'view', url, '--json', CARE_READ_FIELDS]);
  const view = decodeJson('gh pr view', r);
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
function pickName(viewName, boardName) {
  return viewName.toLowerCase() === boardName.toLowerCase() ? boardName : viewName;
}

const stringsOf = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);

async function readBranch(gh, repo, base) {
  const name = 'gh api branch';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/branches/${base}`]));
  if (body === null || typeof body !== 'object') throw new CommandError(`${name}: exit 0: unexpected answer`);
  return {
    contexts: stringsOf(body.protection?.required_status_checks?.contexts),
    tip: typeof body.commit?.sha === 'string' ? body.commit.sha : null,
  };
}

function ruleContexts(rule) {
  if (rule?.type !== 'required_status_checks') return [];
  const params = rule.parameters;
  const listed = Array.isArray(params?.required_status_checks) ? params.required_status_checks : [];
  const contexts = listed.map((item) => (typeof item === 'string' ? item : item?.context));
  return [...contexts, ...stringsOf(params?.contexts)].filter((c) => typeof c === 'string');
}

async function readRules(gh, repo, base) {
  const name = 'gh api rules';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/rules/branches/${base}`]));
  if (!Array.isArray(body)) throw new CommandError(`${name}: exit 0: unexpected answer`);
  return body.flatMap(ruleContexts);
}

function toCareCheck(raw) {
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

async function readCareChecks(gh, url) {
  const r = await gh(['pr', 'checks', url, '--required', '--json', 'name,state,bucket,link,completedAt']);
  if (r.code === 1 && /no (required )?checks reported/.test(r.stderr)) return [];
  if (r.code !== 0) fail('gh pr checks', r);
  const list = decodeJson('gh pr checks', r);
  if (!Array.isArray(list)) fail('gh pr checks', { ...r, stderr: 'unexpected output' });
  const checks = list.map(toCareCheck);
  if (checks.some((c) => c === null)) fail('gh pr checks', { ...r, stderr: 'unexpected output' });
  return checks;
}

function advanceJsonScan(ch, scan) {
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
function endOfJsonValue(text) {
  const scan = { depth: 0, quoted: false, escaped: false };
  for (let i = 0; i < text.length; i++) {
    if (advanceJsonScan(text[i], scan)) return i + 1;
  }
  return -1;
}

// `gh api --paginate` prints one JSON array per page; any number of them is one list.
function decodeJsonPages(name, r) {
  if (r.code !== 0) fail(name, r);
  let rest = r.stdout.trim();
  const all = [];
  while (rest.length > 0) {
    const end = endOfJsonValue(rest);
    if (end < 0) throw new CommandError(`${name}: exit 0: output is not JSON`);
    let value;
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

async function readRestList(gh, path, name) {
  return decodeJsonPages(name, await gh(['api', '--paginate', path]));
}

async function readRawRemarks(gh, repo, number) {
  const comments = await readRestList(gh, `repos/${repo}/issues/${number}/comments`, 'gh api comments');
  const reviews = await readRestList(gh, `repos/${repo}/pulls/${number}/reviews`, 'gh api reviews');
  const inline = await readRestList(gh, `repos/${repo}/pulls/${number}/comments`, 'gh api inline comments');
  return { comments, reviews, inline };
}

function remarkLogin(raw) {
  return typeof raw?.user?.login === 'string' ? raw.user.login : null;
}

function remarkAt(raw) {
  if (typeof raw?.created_at === 'string') return raw.created_at;
  return typeof raw?.submitted_at === 'string' ? raw.submitted_at : null;
}

function isEmptyApproval(raw) {
  return raw?.state === 'APPROVED' && String(raw?.body ?? '').trim() === '';
}

function remarkCandidate(kind, raw, after, self) {
  if (kind === 'review' && isEmptyApproval(raw)) return null;
  const login = remarkLogin(raw);
  if (login === null || login.toLowerCase() === self) return null;
  const at = remarkAt(raw);
  const time = at === null ? NaN : Date.parse(at);
  return time > after ? { kind, raw, login } : null;
}

function remarkEntries(lists, after, agent) {
  const self = agent.toLowerCase();
  const sources = [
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

async function careRemarks(gh, repo, lists, cutoff, agent) {
  const after = parseCutoff(cutoff);
  const entries = remarkEntries(lists, after, agent);
  const writers = new Set();
  for (const login of new Set(entries.map((e) => e.login))) {
    if (await hasWriteAccess(gh, repo, login)) writers.add(login.toLowerCase());
  }
  const remarks = [];
  for (const { kind, raw, login } of entries) {
    if (!writers.has(login.toLowerCase())) continue;
    const id = raw?.id;
    if (typeof id !== 'number' && typeof id !== 'string') continue;
    remarks.push({ key: `${kind}/${id}`, url: String(raw?.html_url ?? '') });
  }
  return remarks;
}

function reviewerAsked(view, reviews, agent) {
  const requests = Array.isArray(view.reviewRequests) ? view.reviewRequests : [];
  if (requests.length > 0) return true;
  const self = agent.toLowerCase();
  return reviews.some((raw) => {
    const login = remarkLogin(raw);
    return login === null || login.toLowerCase() !== self;
  });
}

async function readCompare(gh, repo, head, base) {
  const name = 'gh api compare';
  const body = decodeJson(name, await gh(['api', `repos/${repo}/compare/${head}...${base}`]));
  if (typeof body?.ahead_by !== 'number') throw new CommandError(`${name}: exit 0: no ahead_by`);
  const commits = Array.isArray(body.commits) ? body.commits : [];
  const last = commits.at(-1);
  return { behindBy: body.ahead_by, tip: typeof last?.sha === 'string' ? last.sha : null };
}

/** One care round's full read: merged and closed first; an open pull request with every field care decides on. */
export async function readCare(deps, v) {
  const { facts, url } = v;
  const view = await readCarePull(deps.gh, url);
  if (view.state === 'MERGED') return { state: 'merged' };
  if (view.state === 'CLOSED') return { state: 'closed' };
  if (view.state !== 'OPEN') throw new CommandError(`gh pr view: exit 0: unexpected state ${String(view.state)}`);
  const head = view.headRefOid;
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
