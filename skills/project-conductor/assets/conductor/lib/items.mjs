// Generated from modules/execution/src/conductor/lib/items.mts by scripts/build.mts. Do not edit.
import { launchKeyThreads } from './board.mjs';
import { claimedBranches } from './claim.mjs';
import { CommandError, decodeJson } from './github.mjs';
import { readProjectEntry } from './projects.mjs';
import { launchKey } from './run-key.mjs';
import { readThread, threadShow } from './server.mjs';

/** The title of a thread the conductor opened. */
const LAUNCH_KEY = /^\S+#\d+ attempt \d+$/;

/** What the item's own thread must match; a null branch means the item has no claimed one. */

/** Why the thread is not the item's own; null when it is. The owner may rename a thread, so only another launch key counts. */
export function ownThread(thread, want) {
  const name = `the thread ${thread.id}`;
  if (thread.id.startsWith('workflow:')) return `${name} is a hidden thread of an earlier version`;
  if (thread.archived) return `${name} is archived`;
  if (thread.projectId !== want.projectId) return `${name} is in another T3 project`;
  if (want.branch !== null && thread.branch !== want.branch) {
    return `${name} is on ${thread.branch ?? 'no branch'}, not ${want.branch}`;
  }
  if (thread.title === want.launchKey || !LAUNCH_KEY.test(thread.title)) return null;
  return `${name} is titled ${thread.title}, not ${want.launchKey}`;
}

/** The id of the T3 project of a folder, as its threads name it; null while it has no thread. */
export async function projectIdOf(t3, folder) {
  const name = 't3 thread list';
  const list = decodeJson(name, await t3(['thread', 'list', '--project', folder, '--json']));
  if (!Array.isArray(list)) throw new CommandError(`${name}: the answer is not a list`);
  const id = list[0]?.projectId;
  return typeof id === 'string' ? id : null;
}

/** The one claimed branch of an item, or null when it has none or several. */
export function claimedBranch(item, repo) {
  const branches = claimedBranches(item, repo, true);
  return Array.isArray(branches) && branches.length === 1 ? branches[0] : null;
}

/** An item closed longer ago than this is no claim any more. */
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
/** The whole first line of a task key or a plan marker. */
const ITEM_KEY = /^<!-- (?:task: [a-z0-9-]+\/[a-z0-9-]+\/[0-9]+|plan: [a-z0-9-]+\/[a-z0-9-]+) -->$/;

/** The item's repository and issue, `<repo>#<n>`, as every report names it. */
export function issueName(item) {
  return `${item.content.repository.nameWithOwner}#${item.content.number}`;
}

/** The whole number of the board's Attempt, or 1 when it is empty, as the launch key reads it. */
export function attemptOf(item) {
  return Math.trunc(item.attempt?.number ?? 1);
}

/** The launch key `<repo>#<n> attempt <Attempt, or 1 when empty>`. */
export function launchKeyOf(item) {
  return launchKey(item.content.repository.nameWithOwner, item.content.number, attemptOf(item));
}

/** Whether the whole first line of the issue is a task key or a plan marker. */
export function keyed(item) {
  return ITEM_KEY.test((item.content.body.split('\n')[0] ?? '').replace(/\r$/, ''));
}

/** The id "Run thread" holds, or an empty string. */
export const runThreadOf = (item) => (item.runThread?.text ?? '').trim();

/**
 * Whether the item is being worked on: "In progress", or "In review" in any letter case, where a board's own automation
 * moves it when its pull request becomes ready.
 */
export const inWork = (item) => item.status?.name === 'In progress' || item.status?.name.toLowerCase() === 'in review';

/** Whether the agent is among the item's assignees. */
export const assignedTo = (item, agent) => item.content.assignees.nodes.some((node) => node.login === agent);

function closedRecently(item, now) {
  return now.getTime() - Date.parse(item.content.closedAt ?? '') <= SEVEN_DAYS_MS;
}

/** Whether the item may need the tick: a claim of the agent, or one that closed a short time ago. */
function claimedItem(item, agent, now) {
  if (item.isArchived) return false;
  if (item.content.state !== 'OPEN') {
    return closedRecently(item, now) && (runThreadOf(item) !== '' || item.attempt !== null);
  }
  return assignedTo(item, agent) && (inWork(item) || runThreadOf(item) === '');
}

/** The board's claims, each with its thread. A thread that cannot be read is `unknown`; nothing here throws for it. */
export function readClaimed(deps, board, agent) {
  const now = deps.now();
  return Promise.all(
    board.items
      .filter((item) => claimedItem(item, agent, now))
      .map(async (item) => {
        const id = runThreadOf(item);
        return { item, thread: id === '' ? null : await readThread(deps.t3, id) };
      }),
  );
}

/** Whether the thread an item named is no longer there; a hidden one of an earlier version counts as gone. */
export function threadGone(item, thread) {
  return thread.kind === 'missing' || thread.kind === 'archived' || runThreadOf(item).startsWith('workflow:');
}

async function searchIn(deps, folder, item, branch) {
  const key = launchKeyOf(item);
  const found = await launchKeyThreads(deps.t3, folder, key);
  if (found.length === 0) return { kind: 'none' };
  if (found.length > 1) {
    return { kind: 'unclear', reason: `several threads have the launch key ${key}: ${found.join(', ')}` };
  }
  const [thread, projectId] = await Promise.all([threadShow(deps.t3, found[0]), projectIdOf(deps.t3, folder)]);
  const foreign = ownThread(thread, { projectId: projectId ?? '', branch, launchKey: key });
  return foreign === null ? { kind: 'one', thread } : { kind: 'unclear', reason: foreign };
}

/** The live thread titled with the item's launch key, on `branch` when it is given. Nothing here throws. */
export async function searchThread(deps, store, item, branch) {
  const repo = item.content.repository.nameWithOwner;
  try {
    const folder = await readProjectEntry(deps, store, repo);
    if (folder === null) return { kind: 'no-project', reason: `no verified T3 project for ${repo}` };
    return await searchIn(deps, folder, item, branch);
  } catch (error) {
    return { kind: 'unknown', reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Whether the title is the launch key of an earlier attempt of the item, which a restart that broke off leaves. */
function earlierAttempt(item, title) {
  const prefix = `${issueName(item)} attempt `;
  const attempt = title.startsWith(prefix) ? Number(title.slice(prefix.length)) : Number.NaN;
  return attempt < attemptOf(item);
}

/** Why the live thread an item names is not its own, by the project its repository has; a failed read throws. */
export async function foreignReason(deps, store, item, thread) {
  const repo = item.content.repository.nameWithOwner;
  const folder = await readProjectEntry(deps, store, repo);
  if (folder === null) throw new Error(`no verified T3 project for ${repo}`);
  return ownThread(thread, {
    projectId: (await projectIdOf(deps.t3, folder)) ?? '',
    branch: claimedBranch(item, repo),
    launchKey: launchKeyOf(item),
  });
}

/** The thread Settle acts on: the item's own, else the one of the current launch key. A failed read may throw. */
export async function itemThread(ctx, store, claim) {
  const { item, thread } = claim;
  if (thread?.kind === 'unknown') return { kind: 'unknown', reason: thread.detail };
  const named = thread === null || thread.kind === 'missing' ? null : thread.thread;
  if (named !== null && !threadGone(item, thread) && !earlierAttempt(item, named.title)) {
    const foreign = await foreignReason(ctx.deps, store, item, named);
    return foreign === null ? { kind: 'one', thread: named } : { kind: 'refused', reason: foreign };
  }
  const branch = claimedBranch(item, item.content.repository.nameWithOwner) ?? named?.branch ?? null;
  const found = await searchThread(ctx.deps, store, item, branch);
  if (found.kind === 'one') return found;
  if (found.kind === 'none') return { kind: 'none', branch: named?.branch ?? null };
  return { kind: found.kind === 'unknown' ? 'unknown' : 'refused', reason: found.reason };
}
