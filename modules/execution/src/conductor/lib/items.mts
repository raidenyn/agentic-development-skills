import { claimedBranches } from './claim.mts';
import { CommandError, decodeJson } from './github.mts';
import type { BoardItem, Caller, ThreadShow } from './conductor.types.mts';

/** The title of a thread the conductor opened. */
const LAUNCH_KEY = /^\S+#\d+ attempt \d+$/;

/** What the item's own thread must match; a null branch means the item has no claimed one. */
export interface OwnThread {
  /** The T3 project of the item's repository. */
  projectId: string;
  branch: string | null;
  launchKey: string;
}

/** Why the thread is not the item's own; null when it is. The owner may rename a thread, so only another launch key counts. */
export function ownThread(thread: ThreadShow, want: OwnThread): string | null {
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
export async function projectIdOf(t3: Caller, folder: string): Promise<string | null> {
  const name = 't3 thread list';
  const list = decodeJson(name, await t3(['thread', 'list', '--project', folder, '--json']));
  if (!Array.isArray(list)) throw new CommandError(`${name}: the answer is not a list`);
  const id = (list[0] as { projectId?: unknown } | undefined)?.projectId;
  return typeof id === 'string' ? id : null;
}

/** The one claimed branch of an item, or null when it has none or several. */
export function claimedBranch(item: BoardItem, repo: string): string | null {
  const branches = claimedBranches(item, repo, true);
  return Array.isArray(branches) && branches.length === 1 ? branches[0]! : null;
}
