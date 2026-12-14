import { agentLogin, readBoardItems } from './board.mts';
import type { BoardItem, Deps, InUseRead, Io, RunInfo, RunLeaveOut, ThreadState } from './conductor.types.mts';
import { canonicalBoard, runKey } from './run-key.mts';
import { threadShow } from './server.mts';

const TASK_WORKFLOW = 'project-conductor-task';
const ENDED = ['completed', 'stopped', 'skipped', 'cancelled'];
const LAUNCH_KEY = /^(\S+)#(\d+)(?:\s|$)/;

/** Whether the run has ended; a queued, running or paused one has not. */
function finished(run: RunInfo): boolean {
  return ENDED.includes(run.status);
}

/** The repository and issue a run names, from its key or, when it has no key, its title. */
function issueOf(run: RunInfo): { repo: string; issue: number } | null {
  for (const text of [run.key, run.title]) {
    const m = LAUNCH_KEY.exec(text);
    if (m !== null) return { repo: m[1]!, issue: Number(m[2]) };
  }
  return null;
}

/** Whether the item is assigned to the agent; an assignment list cut by its page may hide the agent. */
function assignedTo(item: BoardItem, agent: string | undefined): boolean {
  const { totalCount, nodes } = item.content.assignees;
  if (agent === undefined) return totalCount > 0 || nodes.length > 0;
  return nodes.some((n) => n.login === agent) || totalCount > nodes.length;
}

/** Whether the thread the item names is settled or archived; a thread the read lacked is unknown and counts. */
function threadTaken(item: BoardItem, threads: Map<string, ThreadState>): boolean {
  const id = item.runThread?.text ?? '';
  if (id === '') return false;
  const state = threads.get(id) ?? 'unknown';
  return state === 'settled' || state === 'archived';
}

/** The item holds a slot by itself: an open issue assigned to the agent or naming a live thread. */
function holdsByItem(item: BoardItem, read: InUseRead): boolean {
  if (item.content.state !== 'OPEN' || item.isArchived) return false;
  if (threadTaken(item, read.threads)) return false;
  return assignedTo(item, read.agent) || (item.runThread?.text ?? '') !== '';
}

/** The item of the board an issue belongs to; a run and the item are told apart by the repository and the number. */
function itemOfIssue(read: InUseRead, at: { repo: string; issue: number }): BoardItem | undefined {
  return read.items.find(
    (item) => item.content.repository.nameWithOwner === at.repo && item.content.number === at.issue,
  );
}

/**
 * The key an unfinished run adds to the count: its board item, the issue it names when the board read no longer holds
 * it, or the run itself when it names nothing; null for the item a recount leaves out.
 */
function countedKeyOf(read: InUseRead, run: RunInfo, leaveOut: RunLeaveOut | undefined): string | null {
  const at = issueOf(run);
  if (at === null) return `run:${run.id}`;
  const item = itemOfIssue(read, at);
  if (item === undefined) return `issue:${at.repo}#${at.issue}`;
  return item.id === leaveOut?.item ? null : item.id;
}

/**
 * The distinct items in use: each open, unarchived item assigned to the agent (or, without an agent, assigned at all)
 * or naming a thread that is not settled or archived, and every item an unfinished run names, queued and paused runs
 * included. An item the board no longer holds still counts through its unfinished run; `leaveOut` drops the run and
 * the item of a recount.
 */
export function inUse(read: InUseRead, leaveOut?: RunLeaveOut): number {
  const counted = new Set<string>();
  for (const item of read.items) {
    if (item.id !== leaveOut?.item && holdsByItem(item, read)) counted.add(item.id);
  }
  for (const run of read.runs) {
    if (finished(run) || run.id === leaveOut?.runId) continue;
    const key = countedKeyOf(read, run, leaveOut);
    if (key !== null) counted.add(key);
  }
  return counted.size;
}

/** The run key of a Ready item, or null when its Status is not Ready or has no stamp. */
function readyKey(item: BoardItem): string | null {
  const status = item.status;
  if (status === null || status.name !== 'Ready') return null;
  return runKey({
    repo: item.content.repository.nameWithOwner,
    issue: item.content.number,
    attempt: item.attempt?.number ?? 1,
    ready: status.updatedAt,
  });
}

/** The board's runs by tag and under every Ready item's run key, each once. */
async function readRuns(io: Io, board: string, items: BoardItem[], readyKeys: string[]): Promise<RunInfo[]> {
  const tag = canonicalBoard(board)?.url ?? board;
  const keys = new Set(readyKeys);
  for (const item of items) {
    const key = readyKey(item);
    if (key !== null) keys.add(key);
  }
  const pages = await Promise.all([
    io.runs({ workflow: TASK_WORKFLOW, tag, statuses: [] }),
    ...[...keys].map((keyPrefix) => io.runs({ workflow: TASK_WORKFLOW, keyPrefix, statuses: [] })),
  ]);
  const byId = new Map<string, RunInfo>();
  for (const page of pages) for (const run of page) byId.set(run.id, run);
  return [...byId.values()];
}

/** The state of every thread the items name; a thread that cannot be read is `unknown`. */
async function readThreads(deps: Deps, items: BoardItem[]): Promise<Map<string, ThreadState>> {
  const ids = [...new Set(items.map((item) => item.runThread?.text ?? '').filter((id) => id !== ''))];
  const states = await Promise.all(
    ids.map(async (id): Promise<[string, ThreadState]> => {
      try {
        const show = await threadShow(deps.t3, id);
        return [id, show.archived ? 'archived' : show.settled ? 'settled' : 'live'];
      } catch {
        return [id, 'unknown'];
      }
    }),
  );
  return new Map(states);
}

/**
 * The board's slots in use, read fresh: the whole board, the state of its threads and its unfinished runs by tag and
 * under the Ready items' run keys. A caller that is itself a run leaves out its run and its item.
 */
export async function readInUse(
  deps: Deps,
  io: Io,
  board: string,
  readyKeys: string[],
  leaveOut?: RunLeaveOut,
): Promise<number> {
  const [read, agent] = await Promise.all([readBoardItems(deps, board), agentLogin(deps.gh)]);
  const [threads, runs] = await Promise.all([
    readThreads(deps, read.items),
    readRuns(io, board, read.items, readyKeys),
  ]);
  return inUse({ items: read.items, threads, runs, agent }, leaveOut);
}
