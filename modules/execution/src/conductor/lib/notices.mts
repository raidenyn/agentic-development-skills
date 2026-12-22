import { readBoardHead } from './board.mts';
import { loadTemplates, render } from './messages.mts';
import { isFailure } from './ops.mts';
import { clip } from './result.mts';
import { sendMessage, threadShow } from './server.mts';
import { parseSettings } from './settings.mts';
import type { Deps, Notice, Store } from './conductor.types.mts';

/** An entry keeps this many keys; an item that lives long must not grow it without end. */
const MAX_KEYS = 50;

/** What a notice asks when the item's branch is left on this machine. */
export const LEFT_BRANCH_NEED =
  'remove the worktree and the local branch when their work is not needed; the next tick then starts the task';

/** The store entry that holds what was already sent about one item. */
export const noticeKey = (repo: string, issue: number): string => `project-conductor/notice/${repo}#${issue}`;

/** What a notice says when only a restart helps. */
export function restartNeed(board: string, repo: string, issue: number, attempt: number): string {
  return `run \`cli.mjs restart --board ${board} ${repo}#${issue} attempt ${attempt}\` through the board thread`;
}

/** The board's thread, read fresh; null when the settings name none or it does not exist. A failed board read throws. */
async function boardThread(deps: Deps, board: string): Promise<string | null> {
  const { readme } = await readBoardHead(deps.gh, board);
  const thread = parseSettings(readme).settings.boardThread;
  if (thread === null) return null;
  try {
    await threadShow(deps.t3, thread);
    return thread;
  } catch {
    return null;
  }
}

/** Records the key before the send: `first` only for the call that added it. */
async function markSent(store: Store, n: Notice): Promise<'first' | 'already' | 'failed'> {
  let first = false;
  const value = await store.update(noticeKey(n.repo, n.issue), (prev) => {
    const keys = Array.isArray(prev) ? prev.filter((k): k is string => typeof k === 'string') : [];
    first = !keys.includes(n.key);
    return first ? [...keys, n.key].slice(-MAX_KEYS) : keys;
  });
  if (isFailure(value)) return 'failed';
  return first ? 'first' : 'already';
}

/** Sends the board thread one notice about an item, once per key. It never throws for a failed read or send. */
export async function notifyItem(
  deps: Deps,
  store: Store,
  n: Notice,
): Promise<'sent' | 'already' | 'no-thread' | 'failed'> {
  let to: string | null;
  try {
    to = await boardThread(deps, n.board);
  } catch {
    return 'failed';
  }
  if (to === null) return 'no-thread';
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  const text = render(templates['board-notice'], {
    repo: n.repo,
    issue: String(n.issue),
    attempt: String(n.attempt),
    thread: n.thread ?? 'none',
    reason: n.reason,
    need: n.need,
    textQuoted: clip(n.text),
  });
  const marked = await markSent(store, n);
  if (marked !== 'first') return marked;
  try {
    await sendMessage(deps.t3, to, text);
    return 'sent';
  } catch {
    return 'failed';
  }
}
