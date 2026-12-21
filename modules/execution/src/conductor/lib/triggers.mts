import { join } from 'node:path';
import { agentLogin, readBoardItems, readHooks } from './board.mts';
import type {
  BoardEnd,
  BoardEndRead,
  BoardItem,
  BoardRead,
  ClosedEvent,
  Deps,
  Hook,
  Io,
  RecordTrigger,
  RepoBounds,
  RunInfo,
  Store,
  TriggerEntry,
  TriggerFinding,
  TriggerRead,
  TriggerReport,
} from './conductor.types.mts';
import {
  hookIsRight,
  hookNamePath,
  hookPath,
  intendedUrl,
  lastDelivery,
  originOf,
  pathOf,
  recordTrigger,
  triggerEntry,
} from './hooks.mts';
import { repositoriesOf } from './projects.mts';
import { readRuns, readThreads } from './ready.mts';
import { canonicalBoard } from './run-key.mts';
import { boardNamesServer } from './status.mts';

const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];
const LAUNCH_KEY = /^(\S+)#(\d+)(?:\s|$)/;

/** Whether the run has ended; a queued, running or paused one has not. */
function unfinished(run: RunInfo): boolean {
  return !ENDED.includes(run.status);
}

/** The repository and issue a run names, from its key or, when it has no key, its title. */
function issueOf(run: RunInfo): { repo: string; issue: number } | null {
  for (const text of [run.key, run.title]) {
    const match = LAUNCH_KEY.exec(text);
    if (match !== null) return { repo: match[1]!, issue: Number(match[2]) };
  }
  return null;
}

/** Whether the run is one of the item's. */
function namesIssue(run: RunInfo, item: BoardItem): boolean {
  const at = issueOf(run);
  return at !== null && at.repo === item.content.repository.nameWithOwner && at.issue === item.content.number;
}

/** Whether the item is assigned to the agent; an assignment list cut by its page may hide the agent, so it counts. */
function assignedTo(item: BoardItem, agent: string): boolean {
  const { totalCount, nodes } = item.content.assignees;
  return nodes.some((node) => node.login === agent) || totalCount > nodes.length;
}

/** Whether the thread the item names is not settled; a thread the read lacked is unknown, which is not settled. */
function openThread(item: BoardItem, threads: BoardEnd['threads']): boolean {
  const id = item.runThread?.text ?? '';
  if (id === '') return false;
  const state = threads.get(id) ?? 'unknown';
  return state !== 'settled' && state !== 'archived';
}

/** Whether an open issue of the board still holds the board open: the agent's assignment, a live thread or a run. */
function holdsOpen(board: BoardRead, runs: RunInfo[], end: BoardEnd): boolean {
  for (const item of board.items) {
    if (item.isArchived || item.content.state !== 'OPEN') continue;
    if (assignedTo(item, end.agent)) return true;
    if (openThread(item, end.threads)) return true;
    if (runs.some((run) => unfinished(run) && namesIssue(run, item))) return true;
  }
  return false;
}

/**
 * Whether the board has ended: at least one milestone holds an item of the board, every such milestone is closed,
 * and no open board issue is assigned to the agent, has an unfinished run, or names a thread that is not settled.
 */
export function boardEnded(board: BoardRead, runs: RunInfo[], end: BoardEnd): boolean {
  if (board.milestones.length === 0) return false;
  if (board.milestones.some((milestone) => milestone.open)) return false;
  return !holdsOpen(board, runs, end);
}

/** The timer trigger of the installed tick, as its definition file declares it. */
const TIMER = /T3\.every\(\s*['"]10 minutes['"]\s*\)/;
/** A close or merge counts as missed only when it is older than this. */
const MISSED_MS = 10 * 60_000;
/** A close or merge this soon after a delivery is that delivery's, not a missed one. */
const NEAR_DELIVERY_MS = 120_000;

/** The installed tick's definition file, or null when this server cannot read it. */
async function installedSource(deps: Deps): Promise<string | null> {
  if (deps.installed === undefined) return null;
  try {
    return await deps.readFile(join(deps.installed.dir, 'project-conductor', 'conductor.mjs'));
  } catch {
    return null;
  }
}

/** One finding, with its state and its one line. */
function finding(repo: string | null, state: TriggerFinding['state'], text: string): TriggerFinding {
  return { repo, state, text };
}

/**
 * The installed tick's own triggers: the 10 minute timer and the `github` webhook, read from its definition file and
 * from `t3 workflow hooks --json`. A missing or differing one is installed again.
 */
async function tickFinding(deps: Deps, path: string | null): Promise<TriggerFinding> {
  const lines: string[] = [];
  const states: TriggerFinding['state'][] = [];
  const source = await installedSource(deps);
  if (source === null) {
    lines.push('the installed workflow files cannot be read; run `cli.mjs install` again');
    states.push('unreadable');
  } else if (TIMER.test(source)) {
    lines.push('the installed tick has a 10 minute timer');
  } else {
    lines.push('the installed tick has no 10 minute timer; run `cli.mjs install` again');
    states.push('differing');
  }
  if (path === null) {
    lines.push('the installed tick has no github webhook trigger; run `cli.mjs install` again');
    states.push('differing');
  } else {
    lines.push('the installed tick has the github webhook trigger');
  }
  return finding(null, states.includes('differing') ? 'differing' : (states[0] ?? 'ok'), lines.join('; '));
}

/** The hook of this server's path on the recorded origin, or on any origin when none is recorded. */
function findRight(hooks: Hook[], origin: string | null, path: string): Hook | undefined {
  return origin === null
    ? hooks.find((hook) => pathOf(hook.url) === path)
    : hooks.find((hook) => hook.url === intendedUrl(origin, path));
}

/** The remedy that registers the repository's hook. */
function registerRemedy(board: string, repo: string): string {
  return `run cli.mjs register-hook --board ${board} ${repo} --origin <url>`;
}

/** The note that names a repository whose hook is still an outstanding owner step. */
function stepNote(entry: TriggerEntry): string {
  return entry.ownerStep === true ? ' (an outstanding owner step)' : '';
}

/** A repository whose hooks this server may not read: the owner's confirmation is kept, and nothing is verified. */
function unreadableFinding(repo: string, board: string, entry: TriggerEntry): TriggerFinding {
  if (entry.confirmed === true) {
    return finding(
      repo,
      'unreadable',
      `${repo}: the hook is confirmed by the owner and not verified: this server cannot read the hooks`,
    );
  }
  return finding(
    repo,
    'unreadable',
    `${repo}: this server cannot read its hooks${stepNote(entry)}; the owner's steps are printed by cli.mjs register-hook --board ${board} ${repo}`,
  );
}

/** A repository with no hook posting to this server's path, or with one on another origin or token. */
function missingFinding(repo: string, board: string, hooks: Hook[], path: string, entry: TriggerEntry): TriggerFinding {
  const name = hookNamePath(path);
  const other = hooks.find((hook) => hookNamePath(pathOf(hook.url)) === name);
  const why =
    other === undefined ? 'no hook posts to this server' : `its hook posts to another origin or token, not this server`;
  const state = other === undefined ? 'missing' : 'differing';
  return finding(repo, state, `${repo}: ${why}${stepNote(entry)}; ${registerRemedy(board, repo)}`);
}

/**
 * One repository's hook: this server's when its URL equals the full intended URL, active with the two events and the
 * json content type. A missing, differing or unreadable hook names its remedy. A right hook clears an owner step.
 */
async function judgeRepoHook(
  deps: Deps,
  store: Store,
  record: RecordTrigger,
  board: string,
  repo: string,
  origin: string | null,
  path: string | null,
  now: Date,
): Promise<TriggerFinding> {
  const entry = await triggerEntry(store, repo);
  if (entry.firstConducted === undefined) {
    await record(repo, { firstConducted: now.toISOString() });
  }
  if (path === null) {
    return finding(
      repo,
      'missing',
      `${repo}: the tick has no hook path yet${stepNote(entry)}; run cli.mjs install again, then register the hook`,
    );
  }
  const hooks = await readHooks(deps, repo);
  if (hooks === 'forbidden') return unreadableFinding(repo, board, entry);
  const right = findRight(hooks, origin, path);
  if (right === undefined) return missingFinding(repo, board, hooks, path, entry);
  if (!hookIsRight(right)) {
    return finding(
      repo,
      'differing',
      `${repo}: its hook is not active with the events issues and pull_request and content type json${stepNote(entry)}; ${registerRemedy(board, repo)}`,
    );
  }
  if (origin === null) {
    return finding(
      repo,
      'unverified-origin',
      `${repo}: its hook's path matches, but no origin is recorded, so the origin is not verified${stepNote(entry)}; ${registerRemedy(board, repo)}`,
    );
  }
  await record(repo, { ownerStep: false, confirmed: false });
  return finding(repo, 'ok', `${repo}: its hook posts to this server`);
}

/** One repository's finding, and the time of this check: a check whose read failed records no time, so it runs again. */
async function repoFinding(
  deps: Deps,
  store: Store,
  record: RecordTrigger,
  board: string,
  repo: string,
  origin: string | null,
  path: string | null,
  now: Date,
): Promise<TriggerFinding> {
  const judged = await judgeRepoHook(deps, store, record, board, repo, origin, path, now);
  await record(repo, { lastCheck: now.toISOString() });
  return judged;
}

/** The re-registration command a repair prints, with the origin when one is recorded. */
function registerCommand(board: string, repo: string, origin: string | null): string {
  const at = origin === undefined || origin === null ? '<url>' : origin;
  return `cli.mjs register-hook --board ${board} ${repo} --origin ${at}`;
}

/** The repos the report names, for the re-registration every repository needs after a new hook path. */
function reportedRepos(report: TriggerReport): string[] {
  return report.findings.flatMap((entry) => (entry.repo === null ? [] : [entry.repo]));
}

/**
 * A `--repair`: the workflow files are installed again when a trigger of the tick is missing or differs, after a fresh
 * read that the board still names this server, and a new or missing hook path prints the command that registers every
 * repository again.
 */
async function repairTriggers(
  deps: Deps,
  report: TriggerReport,
  board: string,
  path: string | null,
  origin: string | null,
): Promise<void> {
  const wrong = report.findings.some((entry) => entry.repo === null && entry.state !== 'ok');
  if (!wrong) {
    report.repaired = 'the installed tick triggers are right; nothing was installed';
    return;
  }
  if (deps.installed?.reinstall === undefined) {
    report.repaired = 'the workflow files cannot be installed again from here; run cli.mjs install';
    return;
  }
  if (!(await boardNamesServer(deps, board))) {
    report.repaired = `nothing was installed: the board ${board} no longer names this server`;
    return;
  }
  try {
    await deps.installed.reinstall();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.repaired = `the workflow files were not installed: ${message}`;
    return;
  }
  report.repaired = 'the workflow files were installed again; restart the T3 server so the new triggers load';
  const after = await hookPath(deps.t3);
  if (after === null) {
    report.repaired += '; the installed tick still has no github hook path, so no hook can be registered yet';
    return;
  }
  if (path !== null && after === path) return;
  for (const repo of reportedRepos(report)) report.notices.push(registerCommand(board, repo, origin));
}

/**
 * The trigger check: the installed tick's timer and webhook, and each repository's hook, each with its remedy. It never
 * runs on every tick. The unattended form changes nothing on GitHub or in the installation and only records its own
 * reading (not even that with `readOnly`); `--repair` installs the workflow files again after a fresh read that the board names this server.
 */
export async function checkTriggers(
  deps: Deps,
  store: Store,
  board: string,
  opts: { repair: boolean; readOnly?: boolean },
): Promise<TriggerReport> {
  const url = canonicalBoard(board)?.url ?? board;
  const path = await hookPath(deps.t3);
  const report: TriggerReport = { board: url, findings: [await tickFinding(deps, path)], notices: [] };
  const read = await readBoardItems(deps, url);
  const origin = await originOf(store);
  const now = deps.now();
  const record: RecordTrigger =
    opts.readOnly === true ? async () => {} : (repo, patch) => recordTrigger(store, repo, patch);
  for (const repo of repositoriesOf(read.items)) {
    report.findings.push(await repoFinding(deps, store, record, url, repo, origin, path, now));
  }
  if (opts.repair) await repairTriggers(deps, report, url, path, origin);
  return report;
}

/** The check's lines for the owner's command line: every finding, then what a repair did and its commands. */
export function triggerText(report: TriggerReport): string[] {
  const lines = report.findings.map((entry) => entry.text);
  if (report.repaired !== undefined) lines.push(report.repaired);
  lines.push(...report.notices);
  return lines;
}

/** The close and merge events of a board's items: an issue's close, and every pull request that merged to close it. */
export function boardEvents(board: BoardRead): ClosedEvent[] {
  const events: ClosedEvent[] = [];
  for (const item of board.items) {
    const repo = item.content.repository.nameWithOwner;
    const item_ = `${repo}#${item.content.number}`;
    if (item.content.closedAt !== null) events.push({ repo, item: item_, at: item.content.closedAt });
    for (const pr of item.content.closedByPullRequestsReferences.nodes) {
      if (pr.mergedAt !== null) events.push({ repo, item: item_, at: pr.mergedAt });
    }
  }
  return events;
}

/** One repository's bounds, with this server's first conduct of a board holding it recorded when it is new. */
async function repoBounds(store: Store, repo: string, now: Date): Promise<RepoBounds> {
  const entry = await triggerEntry(store, repo);
  const firstConducted = entry.firstConducted ?? now.toISOString();
  if (entry.firstConducted === undefined) await recordTrigger(store, repo, { firstConducted });
  return {
    repo,
    lastDelivery: await lastDelivery(store, repo),
    lastCheck: entry.lastCheck,
    firstConducted,
    ownerStep: entry.ownerStep === true,
  };
}

/**
 * What the missed-event diagnosis reads: the board's closes and merges, and each repository's bounds. A missing
 * `triggers/<repo>` starts its bounds at this tick, which can only delay a diagnosis.
 */
export async function triggerRead(store: Store, board: BoardRead, now: Date): Promise<TriggerRead> {
  const repos: RepoBounds[] = [];
  for (const repo of repositoriesOf(board.items)) repos.push(await repoBounds(store, repo, now));
  return { events: boardEvents(board), repos };
}

/** Whether `at` is later than `bound` by at least `gap` milliseconds. */
function after(at: string, bound: string | undefined, gap = 0): boolean {
  if (bound === undefined) return true;
  const time = Date.parse(at);
  const from = Date.parse(bound);
  return Number.isFinite(time) && Number.isFinite(from) && time > from + gap;
}

/**
 * The closes and merges that count as missed: older than 10 minutes, after their repository's last accepted delivery
 * and not within 120 seconds of it, after its last trigger check and this server's first conduct of the repository,
 * and never in a repository whose hook is an outstanding owner step. A repository with no bounds decides nothing.
 */
export function missedEvents(read: TriggerRead, now: Date): { repo: string; item: string }[] {
  const missed: { repo: string; item: string }[] = [];
  const seen = new Set<string>();
  for (const event of read.events) {
    const key = `${event.repo}\u0000${event.item}`;
    if (seen.has(key)) continue;
    const bounds = read.repos.find((entry) => entry.repo === event.repo);
    if (bounds === undefined || bounds.ownerStep === true) continue;
    if (!after(now.toISOString(), event.at, MISSED_MS)) continue;
    if (!after(event.at, bounds.lastDelivery, NEAR_DELIVERY_MS)) continue;
    if (!after(event.at, bounds.lastCheck)) continue;
    if (!after(event.at, bounds.firstConducted)) continue;
    // The first event that counts marks the item seen; an earlier one that did not count must not hide a later one.
    seen.add(key);
    missed.push({ repo: event.repo, item: event.item });
  }
  return missed;
}

export async function readBoardEnd(deps: Deps, io: Io, board: BoardRead): Promise<BoardEndRead> {
  const [agent, runs, threads] = await Promise.all([
    agentLogin(deps.gh),
    readRuns(io, board.ref.url, board.items, []),
    readThreads(deps, board.items),
  ]);
  return { runs, threads: [...threads], agent };
}
