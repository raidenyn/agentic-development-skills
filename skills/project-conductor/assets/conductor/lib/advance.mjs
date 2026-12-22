// Generated from modules/execution/src/conductor/lib/advance.mts by scripts/build.mts. Do not edit.
import { decodeJson, fail } from './github.mjs';
import { closesIn } from './pr.mjs';

const PR_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/([0-9]+)$/;
export const VIEW_FIELDS = [
  'url',
  'number',
  'state',
  'isCrossRepository',
  'mergedAt',
  'headRepository',
  'headRefName',
  'headRefOid',
  'closingIssuesReferences',
];

/** The head repository GitHub reports as null for a pull request whose fork was deleted. */
const DELETED_REPOSITORY = 'a deleted repository';

const VIEW_TYPES = {
  url: (raw) => typeof raw.url === 'string',
  number: (raw) => typeof raw.number === 'number',
  state: (raw) => typeof raw.state === 'string',
  headRepository: (raw) => raw.headRepository === null || typeof raw.headRepository?.nameWithOwner === 'string',
  headRefName: (raw) => typeof raw.headRefName === 'string',
  headRefOid: (raw) => typeof raw.headRefOid === 'string',
};

/** `gh pr view <url> --json <fields>`, with the closing references reduced to the issue numbers of the URL's repository. */
export async function viewPullRequest(gh, url, fields) {
  const name = 'gh pr view';
  const r = await gh(['pr', 'view', url, '--json', fields.join(',')]);
  if (r.code !== 0) fail(name, r);
  const raw = decodeJson(name, r);
  const bad = raw === null || typeof raw !== 'object' || fields.some((f) => VIEW_TYPES[f]?.(raw) === false);
  if (bad) fail(name, { ...r, stderr: 'unexpected output' });
  const repo = PR_URL.exec(url)?.[1] ?? '';
  const { closingIssuesReferences, headRepository, ...rest } = raw;
  return {
    ...rest,
    headRepository: headRepository === null ? DELETED_REPOSITORY : headRepository?.nameWithOwner,
    isCrossRepository: raw.isCrossRepository === true,
    mergedAt: raw.mergedAt ?? null,
    closes: closesIn(closingIssuesReferences, repo),
  };
}

/** The state of the claimed issue, `OPEN` or `CLOSED`. */
export async function issueState(gh, facts) {
  const name = 'gh issue view';
  const r = await gh(['issue', 'view', String(facts.issue), '--repo', facts.repo, '--json', 'state']);
  const state = decodeJson(name, r)?.state;
  if (typeof state !== 'string') fail(name, { ...r, code: r.code ?? 1, stderr: 'no state' });
  return state;
}
