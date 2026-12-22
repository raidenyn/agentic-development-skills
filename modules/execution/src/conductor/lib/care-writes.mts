import { writeCondition } from './care.mts';
import { guarded, takenOver } from './claim.mts';
import { CommandError, decodeJson, fail, redact } from './github.mts';
import { emptyLedger, readLedger } from './ledger.mts';
import type {
  CallResult,
  CareRead,
  CareWrite,
  ClaimFacts,
  Deps,
  Done,
  FreshCare,
  Io,
  WriteOutcome,
} from './conductor.types.mts';

/** What a care write needs of the claim. */
type WriteFacts = Pick<ClaimFacts, 'repo' | 'owner' | 'agent'>;
type MadeOutcome = Extract<WriteOutcome, { kind: 'done' | 'changed' | 'refused' }>;

const FRESH_FIELDS = 'state,isDraft,mergeable,headRefOid,autoMergeRequest';

/** The reason of a failed call, with secrets redacted before it enters a step value. */
function failedCall(name: string, r: CallResult): string {
  const limit = r.timedOut ? ' (time limit)' : '';
  return `${name}: exit ${r.code}${limit}: ${redact((r.stderr || r.error || '').trim())}`;
}

/** The pull request's behind_by on a fresh compare read, which throws when the read fails. */
async function freshBehind(deps: Deps, repo: string, head: string, base: string): Promise<number> {
  const name = 'gh api compare';
  const body = decodeJson(name, await deps.gh(['api', `repos/${repo}/compare/${head}...${base}`])) as any;
  if (typeof body?.ahead_by !== 'number') throw new CommandError(`${name}: exit 0: no ahead_by`);
  return body.ahead_by;
}

/** Whether the fresh view already holds a review request or a review that is not the agent's. */
function freshReviewerAsked(view: any, agent: string): boolean {
  const requests = Array.isArray(view.reviewRequests) ? view.reviewRequests : [];
  if (requests.length > 0) return true;
  const self = agent.toLowerCase();
  const reviews = Array.isArray(view.reviews) ? view.reviews : [];
  return reviews.some((raw: any) => {
    const login = typeof raw?.author?.login === 'string' ? raw.author.login : null;
    return login === null || login.toLowerCase() !== self;
  });
}

/** The fields one care write's fresh read asks `gh pr view` for. */
function freshFields(write: CareWrite): string {
  if (write === 'update') return `${FRESH_FIELDS},baseRefName,mergeStateStatus,reviewDecision`;
  if (write === 'reviewer') return `${FRESH_FIELDS},reviewRequests,reviews`;
  return FRESH_FIELDS;
}

/** The review decision and merge state an update's fresh read compares with the round's read. */
function updateCondition(view: any): Pick<FreshCare, 'review' | 'mergeState'> {
  return {
    review: typeof view.reviewDecision === 'string' ? view.reviewDecision : '',
    mergeState: typeof view.mergeStateStatus === 'string' ? view.mergeStateStatus : '',
  };
}

/** One care write's fresh read of the pull request; any failed read throws. */
async function readFresh(deps: Deps, facts: WriteFacts, write: CareWrite, read: CareRead): Promise<FreshCare> {
  const r = await deps.gh(['pr', 'view', read.url, '--json', freshFields(write)]);
  const view = decodeJson('gh pr view', r) as any;
  const ok =
    view !== null && typeof view === 'object' && typeof view.state === 'string' && typeof view.headRefOid === 'string';
  if (!ok) fail('gh pr view', { ...r, stderr: 'unexpected output' });
  const base = typeof view.baseRefName === 'string' ? view.baseRefName : null;
  if (write === 'update' && base === null) fail('gh pr view', { ...r, stderr: 'unexpected output' });
  const head = view.headRefOid as string;
  const behindBy =
    write === 'update' && base !== null && head === read.head ? await freshBehind(deps, facts.repo, head, base) : null;
  const mergeable = view.mergeable === 'MERGEABLE' || view.mergeable === 'CONFLICTING' ? view.mergeable : 'UNKNOWN';
  return {
    state: view.state,
    head,
    draft: view.isDraft === true,
    mergeable,
    autoMerge: view.autoMergeRequest !== null && view.autoMergeRequest !== undefined,
    behindBy,
    ...(write === 'update' ? updateCondition(view) : {}),
    ...(write === 'reviewer' ? { reviewerAsked: freshReviewerAsked(view, facts.agent) } : {}),
  };
}

/** `state` and `autoMergeRequest` from a fresh `gh pr view` read back. */
async function readMergeState(deps: Deps, url: string): Promise<{ state: string; autoMerge: boolean }> {
  const r = await deps.gh(['pr', 'view', url, '--json', 'state,autoMergeRequest']);
  const view = decodeJson('gh pr view', r) as any;
  if (view === null || typeof view !== 'object' || typeof view.state !== 'string') {
    fail('gh pr view', { ...r, stderr: 'unexpected output' });
  }
  return {
    state: view.state,
    autoMerge: view.autoMergeRequest !== null && view.autoMergeRequest !== undefined,
  };
}

/** The pull request's head after an update answered 422. */
async function readHead(deps: Deps, url: string): Promise<string> {
  const r = await deps.gh(['pr', 'view', url, '--json', 'headRefOid']);
  const view = decodeJson('gh pr view', r) as any;
  if (typeof view?.headRefOid !== 'string') fail('gh pr view', { ...r, stderr: 'unexpected output' });
  return view.headRefOid;
}

/** The takeover check first, then the turn guard's claim check without a brief; null when the write may go on. */
async function writeGuard(
  deps: Deps,
  io: Io,
  v: { facts: ClaimFacts; done: readonly Done[]; runId: string; seen: readonly number[] | null },
): Promise<WriteOutcome | null> {
  if (await takenOver(deps, io, v.facts, v.runId, v.seen)) return { kind: 'taken-over' };
  const ledger = (await readLedger(io.store, v.runId)) ?? emptyLedger();
  const { outcome } = await guarded(deps, v.facts, v.done, null, { ledger });
  if (outcome.kind === 'pass') return null;
  if (outcome.kind === 'merged') return { kind: 'merged', url: outcome.url, number: outcome.number };
  if (outcome.kind === 'hold') return { kind: 'hold' };
  if (outcome.kind === 'taken-over') return { kind: 'taken-over' };
  return { kind: 'fail', reason: outcome.reason };
}

/** The repository's first allowed merge method: squash, else merge, else rebase. */
async function mergeMethod(deps: Deps, repo: string): Promise<string | null> {
  const body = decodeJson('gh api repos', await deps.gh(['api', `repos/${repo}`])) as any;
  if (body?.allow_squash_merge === true) return 'squash';
  if (body?.allow_merge_commit === true) return 'merge';
  if (body?.allow_rebase_merge === true) return 'rebase';
  return null;
}

async function updateWrite(deps: Deps, facts: WriteFacts, read: CareRead): Promise<MadeOutcome> {
  const call = await deps.gh([
    'api',
    '-X',
    'PUT',
    `repos/${facts.repo}/pulls/${read.number}/update-branch`,
    '-f',
    `expected_head_sha=${read.head}`,
  ]);
  if (call.code === 0) return { kind: 'done' };
  const reason = failedCall('gh api update-branch', call);
  if (!call.stderr.includes('HTTP 422')) return { kind: 'refused', reason };
  const head = await readHead(deps, read.url);
  return head === read.head ? { kind: 'refused', reason } : { kind: 'changed' };
}

async function armWrite(deps: Deps, facts: WriteFacts, read: CareRead): Promise<MadeOutcome> {
  const method = await mergeMethod(deps, facts.repo);
  if (method === null) return { kind: 'refused', reason: 'the repository allows no merge method' };
  const call = await deps.gh([
    'pr',
    'merge',
    String(read.number),
    '--repo',
    facts.repo,
    '--auto',
    `--${method}`,
    '--match-head-commit',
    read.head,
  ]);
  const back = await readMergeState(deps, read.url);
  if (back.state === 'MERGED' || (back.state === 'OPEN' && back.autoMerge)) return { kind: 'done' };
  if (call.code !== 0) return { kind: 'refused', reason: failedCall('gh pr merge', call) };
  return {
    kind: 'refused',
    reason: `auto-merge is off after arming (the pull request is ${back.state.toLowerCase()})`,
  };
}

async function autoOffWrite(deps: Deps, facts: WriteFacts, read: CareRead): Promise<MadeOutcome> {
  let last: CallResult | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    last = await deps.gh(['pr', 'merge', String(read.number), '--repo', facts.repo, '--disable-auto']);
    const back = await readMergeState(deps, read.url);
    if (back.state === 'MERGED' || !back.autoMerge) return { kind: 'done' };
  }
  const reason =
    last !== null && last.code !== 0 ? failedCall('gh pr merge', last) : 'auto-merge is still on after two tries';
  return { kind: 'refused', reason };
}

async function reviewerWrite(deps: Deps, facts: WriteFacts, read: CareRead): Promise<MadeOutcome> {
  const call = await deps.gh(['pr', 'edit', String(read.number), '--repo', facts.repo, '--add-reviewer', facts.owner]);
  return call.code === 0 ? { kind: 'done' } : { kind: 'refused', reason: failedCall('gh pr edit', call) };
}

/** One care write without the claim's guard: fresh read, write and read back. */
export async function makeWrite(deps: Deps, facts: WriteFacts, write: CareWrite, read: CareRead): Promise<MadeOutcome> {
  const fresh = await readFresh(deps, facts, write, read);
  if (!writeCondition(write, read, fresh)) return { kind: 'changed' };
  switch (write) {
    case 'update':
      return updateWrite(deps, facts, read);
    case 'arm':
      return armWrite(deps, facts, read);
    case 'auto-off':
      return autoOffWrite(deps, facts, read);
    case 'reviewer':
      return reviewerWrite(deps, facts, read);
  }
}

/** One care write: guard, fresh read, write and read back, all inside the caller's step. */
export async function careWrite(
  deps: Deps,
  io: Io,
  v: {
    write: CareWrite;
    facts: ClaimFacts;
    done: readonly Done[];
    runId: string;
    seen: readonly number[] | null;
    read: CareRead;
  },
): Promise<WriteOutcome> {
  const refused = await writeGuard(deps, io, v);
  if (refused !== null) return refused;
  return makeWrite(deps, v.facts, v.write, v.read);
}
