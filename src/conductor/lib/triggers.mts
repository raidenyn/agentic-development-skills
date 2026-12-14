import { agentLogin } from './board.mts';
import type { BoardEnd, BoardEndRead, BoardItem, BoardRead, Deps, Io, RunInfo } from './conductor.types.mts';
import { readRuns, readThreads } from './ready.mts';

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

/**
 * The reads the end-of-board check makes outside the board: the agent's login, the board's task runs and the state of
 * every thread its items name. A failed run list throws, so the tick reports it instead of ending the board's part.
 */
export async function readBoardEnd(deps: Deps, io: Io, board: BoardRead): Promise<BoardEndRead> {
  const [agent, runs, threads] = await Promise.all([
    agentLogin(deps.gh),
    readRuns(io, board.ref.url, board.items, []),
    readThreads(deps, board.items),
  ]);
  return { runs, threads: [...threads], agent };
}
