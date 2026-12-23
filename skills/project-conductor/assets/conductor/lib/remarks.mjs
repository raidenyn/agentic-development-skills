// Generated from modules/execution/src/conductor/lib/remarks.mts by scripts/build.mts. Do not edit.
import { CommandError, decodeGraphql, decodeJson, isNotFound } from './github.mjs';
import { readRestList } from './rest.mjs';

const WRITE_ACCESS = new Set(['admin', 'write', 'maintain']);

function parseCutoff(cutoff) {
  const after = Date.parse(cutoff);
  if (Number.isNaN(after)) throw new CommandError(`the care cut-off is not a time: ${cutoff.slice(0, 40)}`);
  return after;
}

async function hasWriteAccess(gh, repo, login) {
  const r = await gh(['api', `repos/${repo}/collaborators/${login}/permission`]);
  if (isNotFound(r)) return false;
  return WRITE_ACCESS.has(decodeJson('gh api permission', r)?.permission);
}

/** The accounts among `logins` that can write to the repository, in lower case. */
async function writersOf(gh, repo, logins) {
  const writers = new Set();
  for (const login of new Set(logins)) {
    if (await hasWriteAccess(gh, repo, login)) writers.add(login.toLowerCase());
  }
  return writers;
}

/** The pull request's comments and reviews, and with `inline` its review comments too. */
export async function readRawRemarks(gh, repo, number, withInline) {
  const comments = await readRestList(gh, `repos/${repo}/issues/${number}/comments`, 'gh api comments');
  const reviews = await readRestList(gh, `repos/${repo}/pulls/${number}/reviews`, 'gh api reviews');
  const path = `repos/${repo}/pulls/${number}/comments`;
  const inline = withInline ? await readRestList(gh, path, 'gh api inline comments') : [];
  return { comments, reviews, inline };
}

export function remarkLogin(raw) {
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

/** The write-access remarks that came after `cutoff`. */
export async function careRemarks(gh, repo, lists, cutoff, agent) {
  const after = parseCutoff(cutoff);
  const entries = remarkEntries(lists, after, agent);
  const writers = await writersOf(
    gh,
    repo,
    entries.map((e) => e.login),
  );
  const remarks = [];
  for (const { kind, raw, login } of entries) {
    if (!writers.has(login.toLowerCase())) continue;
    const id = raw?.id;
    if (typeof id !== 'number' && typeof id !== 'string') continue;
    remarks.push({ key: `${kind}/${id}`, url: String(raw?.html_url ?? '') });
  }
  return remarks;
}

// ---- the unanswered remarks ----

const THREADS = `query($owner: String!, $name: String!, $number: Int!, $cursor: String) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    reviewThreads(first: 100, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { isResolved comments(last: 100) { nodes { databaseId createdAt url author { login } } } }
    }
  } }
}`;

const said = (key, url, login, at) => ({
  key,
  url: String(url ?? ''),
  login,
  at: Date.parse(String(at)),
});

/** The comments of every open review thread, thread by thread. */
async function openThreads(gh, repo, number) {
  const name = 'gh api graphql (review threads)';
  const [owner = '', repoName = ''] = repo.split('/');
  const base = ['api', 'graphql', '-f', `query=${THREADS}`, '-f', `owner=${owner}`, '-f', `name=${repoName}`];
  const found = [];
  let cursor = null;
  do {
    const args = [...base, '-F', `number=${number}`, ...(cursor === null ? [] : ['-f', `cursor=${cursor}`])];
    const page = decodeGraphql(name, await gh(args))?.repository?.pullRequest?.reviewThreads;
    if (!Array.isArray(page?.nodes)) throw new CommandError(`${name}: exit 0: unexpected answer`);
    for (const thread of page.nodes) {
      if (thread.isResolved === true) continue;
      const nodes = thread.comments?.nodes ?? [];
      found.push(nodes.map((c) => said(`inline/${c.databaseId}`, c.url, c.author?.login ?? null, c.createdAt)));
    }
    cursor = page.pageInfo?.hasNextPage === true ? String(page.pageInfo.endCursor) : null;
  } while (cursor !== null);
  return found;
}

/** The entries of others after the newest entry of `answers` that the agent wrote. */
function afterAnswer(entries, answers, self) {
  const mine = answers.filter((entry) => entry.login?.toLowerCase() === self).map((entry) => entry.at);
  const last = Math.max(-Infinity, ...mine);
  return entries.filter((entry) => entry.login !== null && entry.login.toLowerCase() !== self && entry.at > last);
}

/**
 * The write-access remarks nobody answered, by GitHub's own evidence: a comment of a review thread that is neither
 * resolved nor holds a later comment of the agent, and a pull request comment or a review text without a later pull
 * request comment of the agent. A review without text counts only by its comments.
 */
export async function unansweredRemarks(gh, repo, number, comments, reviews, agent) {
  const self = agent.toLowerCase();
  const talk = comments.map((c) => said(`comment/${c.id}`, c.html_url, remarkLogin(c), c.created_at));
  const texts = reviews
    .filter((review) => String(review?.body ?? '').trim() !== '')
    .map((review) => said(`review/${review.id}`, review.html_url, remarkLogin(review), review.submitted_at));
  const threads = await openThreads(gh, repo, number);
  const open = [
    ...afterAnswer([...talk, ...texts], talk, self),
    ...threads.flatMap((entries) => afterAnswer(entries, entries, self)),
  ];
  const writers = await writersOf(
    gh,
    repo,
    open.map((entry) => entry.login),
  );
  return open.filter((entry) => writers.has(entry.login.toLowerCase())).map(({ key, url }) => ({ key, url }));
}
