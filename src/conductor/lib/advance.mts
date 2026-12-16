import { compareChanges, remoteHead, rereadIssue } from './board.mts';
import { decodeJson, fail } from './github.mts';
import { closesIn } from './pr.mts';
import type {
  BoardItem,
  Caller,
  ClaimFacts,
  Deps,
  Done,
  ImplementCheck,
  Phase,
  PlanCheck,
  PrRef,
  PrView,
} from './conductor.types.mts';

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

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** The head repository GitHub reports as null for a pull request whose fork was deleted. */
const DELETED_REPOSITORY = 'a deleted repository';

const VIEW_TYPES: Record<string, (raw: any) => boolean> = {
  url: (raw) => typeof raw.url === 'string',
  number: (raw) => typeof raw.number === 'number',
  state: (raw) => typeof raw.state === 'string',
  headRepository: (raw) => raw.headRepository === null || typeof raw.headRepository?.nameWithOwner === 'string',
  headRefName: (raw) => typeof raw.headRefName === 'string',
  headRefOid: (raw) => typeof raw.headRefOid === 'string',
};

/** The issue's one item on the board, or why there is not one. */
async function boardItem(deps: Deps, facts: ClaimFacts): Promise<BoardItem | string> {
  const { items } = await rereadIssue(deps.gh, facts.repo, facts.issue, facts.projectId);
  return items.length === 1 ? items[0]! : 'the issue is not on the board exactly once';
}

/** The Run phase a `done` expects; a care restart's board holds `care`. */
export type RunPhase = Phase | 'care';

/** Attempt and Run phase of the item; null when they hold. */
function phaseReason(item: BoardItem, facts: ClaimFacts, phase: RunPhase): string | null {
  if (item.attempt?.number !== facts.attempt) return `Attempt is not ${facts.attempt}`;
  return item.runPhase?.name === phase ? null : `Run phase is not ${phase}`;
}

async function boardReason(
  deps: Deps,
  facts: ClaimFacts,
  phase: RunPhase,
  thread: string | null,
): Promise<string | null> {
  const item = await boardItem(deps, facts);
  if (typeof item === 'string') return item;
  const reason = phaseReason(item, facts, phase);
  if (reason !== null) return reason;
  return thread === null || item.runThread?.text === thread ? null : 'Run thread is not this thread';
}

async function branchReason(deps: Deps, facts: ClaimFacts, head: string): Promise<string | null> {
  const remote = await remoteHead(deps.gh, facts.repo, facts.branch);
  if (remote === null) return `the branch ${facts.branch} is gone`;
  return same(remote, head) ? null : 'the branch head is not the reported head';
}

/** The checks of a plan `done`: the board, the thread, the remote head and exactly one added change folder. */
export async function checkPlanDone(
  deps: Deps,
  facts: ClaimFacts,
  _done: readonly Done[],
  threadId: string,
  head: string,
): Promise<PlanCheck> {
  const board = await boardReason(deps, facts, 'plan', threadId);
  if (board !== null) return { ok: false, reason: board };
  const branch = await branchReason(deps, facts, head);
  if (branch !== null) return { ok: false, reason: branch };
  const { addedChangeFolders, filesComplete } = await compareChanges(deps.gh, facts.repo, facts.defaultBranch, head);
  if (!filesComplete)
    return { ok: false, reason: 'the branch changes 300 files or more, so its change folders cannot be counted' };
  const [change] = addedChangeFolders;
  if (addedChangeFolders.length !== 1 || change === undefined) {
    return { ok: false, reason: `the branch adds ${addedChangeFolders.length} change folders, not one` };
  }
  return { ok: true, change };
}

/** Why the pull request is not the task's; null when its identity holds. A null `head` or `number` skips that check. */
export function mergedIdentity(
  view: PrView,
  facts: ClaimFacts,
  head: string | null,
  number: number | null,
): string | null {
  const urlRepo = PR_URL.exec(view.url)?.[1];
  if (number !== null && view.number !== number) return `the pull request number is not ${number}`;
  if (urlRepo === undefined || !same(urlRepo, facts.repo)) return `the pull request repository is not ${facts.repo}`;
  if (!same(view.headRepository, facts.repo) || view.isCrossRepository) {
    return `the pull request head repository ${view.headRepository} is not ${facts.repo}`;
  }
  if (!same(view.headRefName, facts.branch)) return `the pull request head branch is not ${facts.branch}`;
  if (head !== null && !same(view.headRefOid, head)) return 'the pull request head commit is not the reported head';
  return view.closes.includes(facts.issue) ? null : `the pull request does not close issue ${facts.issue}`;
}

/** `gh pr view <url> --json <fields>`, with the closing references reduced to the issue numbers of the URL's repository. */
export async function viewPullRequest(gh: Caller, url: string, fields: readonly string[]): Promise<PrView> {
  const name = 'gh pr view';
  const r = await gh(['pr', 'view', url, '--json', fields.join(',')]);
  if (r.code !== 0) fail(name, r);
  const raw = decodeJson(name, r) as any;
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
export async function issueState(gh: Caller, facts: ClaimFacts): Promise<string> {
  const name = 'gh issue view';
  const r = await gh(['issue', 'view', String(facts.issue), '--repo', facts.repo, '--json', 'state']);
  const state = (decodeJson(name, r) as any)?.state;
  if (typeof state !== 'string') fail(name, { ...r, code: r.code ?? 1, stderr: 'no state' });
  return state;
}

const stop = (reason: string): ImplementCheck => ({ route: 'stop', reason });

function refOf(view: PrView): PrRef {
  const { url, number, state, headRefName, headRepository, isCrossRepository, closes, mergedAt } = view;
  return { number, url, state, headRefName, headRepository, isCrossRepository, closes, mergedAt };
}

async function openRoute(
  deps: Deps,
  facts: ClaimFacts,
  view: PrView,
  head: string,
  phase: RunPhase,
): Promise<ImplementCheck> {
  const board = await boardReason(deps, facts, phase, null);
  if (board !== null) return stop(board);
  const identity = mergedIdentity(view, facts, head, null);
  if (identity !== null) return stop(identity);
  const branch = await branchReason(deps, facts, head);
  return branch === null ? { route: 'open', pr: refOf(view) } : stop(branch);
}

/** The Run phase an implement `done` expects: `care` for a care restart, whose board already holds it. */
function implementPhase(done: readonly Done[]): RunPhase {
  return done.some((d) => d.t === 'phase-care') ? 'care' : 'implement';
}

/** The checks of an implement `done`: the pull request's identity, then the route by its state. */
export async function checkImplementDone(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  head: string,
  url: string,
): Promise<ImplementCheck> {
  const match = PR_URL.exec(url);
  if (match === null || !same(match[1]!, facts.repo)) return stop(`not a pull request of ${facts.repo}: ${url}`);
  const view = await viewPullRequest(deps.gh, url, VIEW_FIELDS);
  if (view.state === 'MERGED') {
    const identity = mergedIdentity(view, facts, head, null);
    return identity === null ? { route: 'merged', pr: refOf(view) } : stop(identity);
  }
  if (view.state === 'CLOSED') return stop('the pull request was closed without merging');
  return openRoute(deps, facts, view, head, implementPhase(done));
}
