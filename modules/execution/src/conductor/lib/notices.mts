import { readBoardHead } from './board.mts';
import { loadTemplates, render } from './messages.mts';
import { attempt, isFailure } from './ops.mts';
import { clip } from './result.mts';
import { environmentId, sendMessage, threadShow } from './server.mts';
import { namesServer, parseSettings, SKILL_KEYS } from './settings.mts';
import { boardKey } from './run-key.mts';
import type { BoardItem, Deps, Notice, Op, Store, TickCtx, ItemHold, ItemKind } from './conductor.types.mts';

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

/**
 * The board's thread, read fresh right before the send: `no-thread` when the board names another server, no thread, or
 * one that is archived or does not exist; `busy` while it asks the owner something, since T3 would take the notice for
 * the answer. A thread that only works takes the notice after its turn.
 */
async function boardThread(deps: Deps, board: string): Promise<{ to: string } | 'no-thread' | 'busy'> {
  const { readme } = await readBoardHead(deps.gh, board);
  const { settings } = parseSettings(readme);
  if (!namesServer(settings, await environmentId(deps.readFile, deps.t3Home))) return 'no-thread';
  const thread = settings.boardThread;
  if (thread === null) return 'no-thread';
  try {
    const { archived, pendingRequestCount } = await threadShow(deps.t3, thread);
    if (archived) return 'no-thread';
    return pendingRequestCount > 0 ? 'busy' : { to: thread };
  } catch {
    return 'no-thread';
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

/**
 * Sends the board thread one notice about an item, once per key. It never throws for a failed read or send. A notice
 * that found no thread or a busy one is not recorded, so the tick that finds its reason again sends it.
 */
export async function notifyItem(
  deps: Deps,
  store: Store,
  n: Notice,
): Promise<'sent' | 'already' | 'no-thread' | 'busy' | 'failed'> {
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
  let found: Awaited<ReturnType<typeof boardThread>>;
  try {
    found = await boardThread(deps, n.board);
  } catch {
    return 'failed';
  }
  if (typeof found === 'string') return found;
  const marked = await markSent(store, n);
  if (marked !== 'first') return marked;
  try {
    await sendMessage(deps.t3, found.to, text);
    return 'sent';
  } catch {
    return 'failed';
  }
}

/** What a phase of the tick tells the owner about an item. */
export type ItemNotice = Pick<Notice, 'attempt' | 'thread' | 'key' | 'reason' | 'need' | 'text'>;

const ITEM_NAMES: Readonly<Record<ItemKind, string>> = {
  planning: 'planning item',
  close: 'plan item',
  outline: 'outline',
};

/** Why an item run is held, and what the owner does about it. */
export function holdNotice(hold: ItemHold, kind: ItemKind): { reason: string; need: string } {
  if (hold === 'phase-not-close') {
    return {
      reason: 'the item has a plan marker and its Phase is not Close',
      need: 'set its Phase to `Close`, or remove the marker when it is an ordinary task; the next tick then starts it',
    };
  }
  return {
    reason: 'the board names no skill for the item',
    need: `add the line \`${SKILL_KEYS[kind]}: <skill>\` to the settings block of the board readme, with the skill that runs a ${ITEM_NAMES[kind]}; the next tick then starts it`,
  };
}

/** What the owner does about an item run whose item names no skill. */
export const runLineNeed = (kind: ItemKind): string =>
  `add \`<!-- run: <skill> -->\` as the second line of the ${ITEM_NAMES[kind]}, with the skill that runs it, or publish the plan again; the next tick then starts it`;

/** The step of one phase that sends a notice about an item; a failed one changes nothing about the tick. */
export function* tellOwner(
  ctx: TickCtx,
  phase: string,
  item: BoardItem,
  notice: ItemNotice,
): Generator<Op, void, unknown> {
  const board = ctx.board.ref.url;
  const at = { board, repo: item.content.repository.nameWithOwner, issue: item.content.number };
  yield* attempt(`${phase}-notice ${at.repo}#${at.issue} ${boardKey(board)}`, (io) =>
    notifyItem(ctx.deps, io.store, { ...at, ...notice }),
  );
}
