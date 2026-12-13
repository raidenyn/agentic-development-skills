import { decodeJson } from './github.mts';
import type { Caller, ClaimFacts, Found, PrRef } from './conductor.types.mts';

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

function toRef(raw: any, repo: string): PrRef {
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
  const list = decodeJson('pr list', r) as unknown[];
  const hits = selectClosing(
    list.map((raw) => toRef(raw, repo)),
    repo,
    branch,
    issue,
  );
  if (hits.length === 0) return { kind: 'none' };
  return hits.length === 1 ? { kind: 'one', pr: hits[0]! } : { kind: 'many', count: hits.length };
}
