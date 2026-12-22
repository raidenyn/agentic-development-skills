import { VIEW_FIELDS, viewPullRequest } from './advance.mts';
import { readBack, setOption } from './board.mts';
import { checksOf, mergeReady } from './care.mts';
import { makeWrite } from './care-writes.mts';
import { freshClaim } from './fresh-claim.mts';
import { CommandError, decodeJson, fail } from './github.mts';
import { readCare } from './pr.mts';
import { markTried, stateKey, wasTried } from './states.mts';
import { needOf } from './thread-table.mts';
import type { CareRead, CareWrite, Deps, PrRef, PrView, PullFacts, Store, ThreadShow } from './conductor.types.mts';

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

// ---- the task's pull requests ----

/** The repository of a pull request's URL, or null when it is none. */
const repoOf = (url: string): string | null =>
  /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/[0-9]+$/.exec(url)?.[1] ?? null;

async function branchPulls(deps: Deps, f: PullFacts): Promise<string[]> {
  const name = 'gh pr list';
  const args = ['pr', 'list', '--repo', f.repo, '--head', f.branch, '--state', 'open', '--json', 'url'];
  const list = decodeJson(name, await deps.gh(args));
  if (!Array.isArray(list)) throw new CommandError(`${name}: exit 0: unexpected answer`);
  return list.map((raw: any) => String(raw?.url));
}

/** An entry without a URL does not say which repository it belongs to, so it is left out. */
function threadPulls(thread: ThreadShow | null): string[] {
  const open = (thread?.pullRequests ?? []).filter((entry) => same(entry.state, 'open'));
  return open.flatMap((entry) => (entry.url === null ? [] : [entry.url]));
}

const ownPull = (view: PrView, f: PullFacts): boolean =>
  view.state === 'OPEN' && !view.isCrossRepository && same(view.headRepository, f.repo);

/** The open pull requests of the task, from its branch and its thread's own list; forks and other repositories are left out. */
export async function taskPulls(deps: Deps, f: PullFacts, thread: ThreadShow | null): Promise<PrRef[]> {
  const urls = new Set([...(await branchPulls(deps, f)), ...threadPulls(thread)]);
  const pulls = new Map<number, PrRef>();
  for (const url of urls) {
    if (!same(repoOf(url) ?? '', f.repo)) continue;
    const view = await viewPullRequest(deps.gh, url, VIEW_FIELDS);
    if (ownPull(view, f)) pulls.set(view.number, view);
  }
  return [...pulls.values()];
}

// ---- the link to the issue ----

const CLOSING =
  /^\s*(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:([\w.-]+\/[\w.-]+)?#|https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/)([0-9]+)\s*$/i;

/** The body with `Closes #<issue>` added at its end, or null when a line of its own already closes the issue. */
export function withCloses(body: string, repo: string, issue: number): string | null {
  const said = body.split('\n').some((line) => {
    const m = CLOSING.exec(line);
    return m !== null && Number(m[3]) === issue && same(m[1] ?? m[2] ?? repo, repo);
  });
  if (said) return null;
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  return `${body}${body === '' ? '' : eol + eol}Closes #${issue}`;
}

/** How often the link is read back: GitHub makes it shortly after the edit, not in the same moment. */
const LINK_READS = 3;

async function linked(deps: Deps, f: PullFacts, url: string): Promise<boolean> {
  for (let i = 0; i < LINK_READS; i++) {
    const view = await viewPullRequest(deps.gh, url, VIEW_FIELDS);
    if (view.closes.includes(f.issue)) return true;
  }
  return false;
}

/** Links one open pull request to the issue by its description; a description that already says it is not edited again. */
export async function linkPull(
  deps: Deps,
  f: PullFacts,
  pull: PrRef,
): Promise<'linked' | 'edited' | 'no-link' | 'changed'> {
  if (pull.closes.includes(f.issue)) return 'linked';
  const fields = [...VIEW_FIELDS, 'body'];
  const seen = await viewPullRequest(deps.gh, pull.url, fields);
  if (seen.closes.includes(f.issue)) return 'linked';
  const body = withCloses(seen.body ?? '', f.repo, f.issue);
  if (body === null) return 'no-link';
  if (!(await freshClaim(deps, f)).ok) return 'changed';
  // The last read before the edit, which replaces the whole description: a change in between would be lost.
  const fresh = await viewPullRequest(deps.gh, pull.url, fields);
  if (!ownPull(fresh, f) || fresh.body !== seen.body || fresh.headRefOid !== seen.headRefOid) return 'changed';
  const r = await deps.gh(['pr', 'edit', pull.url, '--body-file', '-'], { input: body });
  if (r.code !== 0) fail('gh pr edit', r);
  return (await linked(deps, f, pull.url)) ? 'edited' : 'no-link';
}

// ---- the upkeep ----

type Phase = 'implement' | 'care';

/** The Run phase the pull request asks for, or null when the current one stays. */
function phaseFor(current: string | null, read: CareRead): Phase | null {
  if (read.draft) return current === 'plan' ? 'implement' : null;
  return current === 'plan' || current === 'implement' ? 'care' : null;
}

/** Whether only the base keeps the pull request from its merge, with nothing left for the agent but auto-merge. */
function updateDue(read: CareRead): boolean {
  if (read.behindBy <= 0 || !read.covered || !mergeReady(read)) return false;
  if (checksOf(read) !== 'passed') return false;
  const need = needOf(read);
  return need === null || need.key === 'arm';
}

type Upkeep = Exclude<CareWrite, 'arm'>;

function writeDue(write: Upkeep, read: CareRead): boolean {
  if (write === 'update') return updateDue(read);
  if (write === 'auto-off') return read.autoMerge && !read.covered;
  return !read.draft && !read.reviewerAsked;
}

/** What makes a write once-only, or null for one that may repeat. */
function onceOf(write: Upkeep, read: CareRead): string | null {
  if (write === 'update') return `update ${read.head} ${read.baseTip}`;
  return write === 'reviewer' ? `reviewer ${read.number}` : null;
}

/** The pull request read again, or null when it is no longer open at the head the tick judged. */
async function freshPull(deps: Deps, f: PullFacts, read: CareRead): Promise<CareRead | null> {
  const fresh = await readCare(deps, { facts: f, url: read.url, runId: `upkeep-${f.issue}-${f.attempt}` });
  return fresh.state === 'open' && fresh.head === read.head ? fresh : null;
}

/** One write of a pull request; true when it was made. A refused write throws. */
async function pullWrite(deps: Deps, store: Store, f: PullFacts, read: CareRead, write: Upkeep): Promise<boolean> {
  const key = stateKey(f.repo, f.issue);
  const seen = onceOf(write, read);
  if (seen !== null && (await wasTried(store, key, seen))) return false;
  const fresh = await freshPull(deps, f, read);
  if (fresh === null || !writeDue(write, fresh)) return false;
  if (!(await freshClaim(deps, f)).ok) return false;
  const once = onceOf(write, fresh);
  if (once !== null && !(await markTried(store, key, once))) return false;
  const outcome = await makeWrite(deps, { ...f, owner: f.repo.split('/')[0]! }, write, fresh);
  if (outcome.kind === 'refused') throw new CommandError(outcome.reason);
  return outcome.kind === 'done';
}

/** Writes the Run phase the pull request asks for; true when it was made. */
async function phaseWrite(deps: Deps, f: PullFacts, read: CareRead, phase: Phase): Promise<boolean> {
  if ('gap' in f.fields) throw new CommandError(f.fields.gap);
  const fresh = await freshPull(deps, f, read);
  if (fresh === null) return false;
  const claim = await freshClaim(deps, f);
  if (!claim.ok || phaseFor(claim.item.runPhase?.name ?? null, fresh) !== phase) return false;
  await setOption(deps.gh, { itemId: claim.item.id, projectId: f.projectId }, f.fields.runPhase, f.fields[phase]);
  await readBack(deps.gh, f, (item) => item.runPhase?.name === phase, 'run phase');
  return true;
}

/**
 * The writes the tick makes on the open pull request of the claimed branch, each on its own fresh read. The update is
 * last, because it moves the head. A write that fails is reported and does not stop the next one.
 */
export async function upkeep(
  deps: Deps,
  store: Store,
  f: PullFacts,
  read: CareRead,
  idle: boolean,
): Promise<{ made: string[]; failed: string[] }> {
  const due: [string, () => Promise<boolean>][] = [];
  const phase = phaseFor(f.runPhase, read);
  if (phase !== null) due.push([`phase ${phase}`, () => phaseWrite(deps, f, read, phase)]);
  for (const write of ['auto-off', 'reviewer', 'update'] as const) {
    if (write === 'update' && !idle) continue;
    if (writeDue(write, read)) due.push([write, () => pullWrite(deps, store, f, read, write)]);
  }
  const made: string[] = [];
  const failed: string[] = [];
  for (const [name, write] of due) {
    try {
      if (await write()) made.push(name);
    } catch (error) {
      failed.push(`${name}: ${(error as Error).message}`);
    }
  }
  return { made, failed };
}
