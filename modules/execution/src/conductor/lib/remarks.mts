import { CommandError, decodeGraphql, decodeJson, isNotFound } from './github.mts';
import { readRestList } from './rest.mts';
import type { Caller, CareRemark, Said } from './conductor.types.mts';

const WRITE_ACCESS = new Set(['admin', 'write', 'maintain']);

type RemarkKind = 'comment' | 'review' | 'inline';
type RawRemarks = { comments: any[]; reviews: any[]; inline: any[] };
type RemarkEntry = { kind: RemarkKind; raw: any; login: string };

function parseCutoff(cutoff: string): number {
  const after = Date.parse(cutoff);
  if (Number.isNaN(after)) throw new CommandError(`the care cut-off is not a time: ${cutoff.slice(0, 40)}`);
  return after;
}

async function hasWriteAccess(gh: Caller, repo: string, login: string): Promise<boolean> {
  const r = await gh(['api', `repos/${repo}/collaborators/${login}/permission`]);
  if (isNotFound(r)) return false;
  return WRITE_ACCESS.has((decodeJson('gh api permission', r) as any)?.permission);
}

/** The accounts among `logins` that can write to the repository, in lower case. */
async function writersOf(gh: Caller, repo: string, logins: readonly string[]): Promise<Set<string>> {
  const writers = new Set<string>();
  for (const login of new Set(logins)) {
    if (await hasWriteAccess(gh, repo, login)) writers.add(login.toLowerCase());
  }
  return writers;
}

/** The pull request's comments and reviews, and with `inline` its review comments too. */
export async function readRawRemarks(
  gh: Caller,
  repo: string,
  number: number,
  withInline: boolean,
): Promise<RawRemarks> {
  const comments = await readRestList(gh, `repos/${repo}/issues/${number}/comments`, 'gh api comments');
  const reviews = await readRestList(gh, `repos/${repo}/pulls/${number}/reviews`, 'gh api reviews');
  const path = `repos/${repo}/pulls/${number}/comments`;
  const inline = withInline ? await readRestList(gh, path, 'gh api inline comments') : [];
  return { comments, reviews, inline };
}

export function remarkLogin(raw: any): string | null {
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

/** The write-access remarks that came after `cutoff`. */
export async function careRemarks(
  gh: Caller,
  repo: string,
  lists: RawRemarks,
  cutoff: string,
  agent: string,
): Promise<CareRemark[]> {
  const after = parseCutoff(cutoff);
  const entries = remarkEntries(lists, after, agent);
  const writers = await writersOf(
    gh,
    repo,
    entries.map((e) => e.login),
  );
  const remarks: CareRemark[] = [];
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

const said = (key: string, url: unknown, login: string | null, at: unknown): Said => ({
  key,
  url: String(url ?? ''),
  login,
  at: Date.parse(String(at)),
});

/** The comments of every open review thread, thread by thread. */
async function openThreads(gh: Caller, repo: string, number: number): Promise<Said[][]> {
  const name = 'gh api graphql (review threads)';
  const [owner = '', repoName = ''] = repo.split('/');
  const base = ['api', 'graphql', '-f', `query=${THREADS}`, '-f', `owner=${owner}`, '-f', `name=${repoName}`];
  const found: Said[][] = [];
  let cursor: string | null = null;
  do {
    const args = [...base, '-F', `number=${number}`, ...(cursor === null ? [] : ['-f', `cursor=${cursor}`])];
    const page: any = decodeGraphql(name, await gh(args))?.repository?.pullRequest?.reviewThreads;
    if (!Array.isArray(page?.nodes)) throw new CommandError(`${name}: exit 0: unexpected answer`);
    for (const thread of page.nodes) {
      if (thread.isResolved === true) continue;
      const nodes: any[] = thread.comments?.nodes ?? [];
      found.push(nodes.map((c) => said(`inline/${c.databaseId}`, c.url, c.author?.login ?? null, c.createdAt)));
    }
    cursor = page.pageInfo?.hasNextPage === true ? String(page.pageInfo.endCursor) : null;
  } while (cursor !== null);
  return found;
}

/** The entries of others after the newest entry of `answers` that the agent wrote. */
function afterAnswer(entries: readonly Said[], answers: readonly Said[], self: string): Said[] {
  const mine = answers.filter((entry) => entry.login?.toLowerCase() === self).map((entry) => entry.at);
  const last = Math.max(-Infinity, ...mine);
  return entries.filter((entry) => entry.login !== null && entry.login.toLowerCase() !== self && entry.at > last);
}

/**
 * The write-access remarks nobody answered, by GitHub's own evidence: a comment of a review thread that is neither
 * resolved nor holds a later comment of the agent, and a pull request comment or a review text without a later pull
 * request comment of the agent. A review without text counts only by its comments.
 */
export async function unansweredRemarks(
  gh: Caller,
  repo: string,
  number: number,
  comments: readonly any[],
  reviews: readonly any[],
  agent: string,
): Promise<CareRemark[]> {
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
    open.map((entry) => entry.login!),
  );
  return open.filter((entry) => writers.has(entry.login!.toLowerCase())).map(({ key, url }) => ({ key, url }));
}
