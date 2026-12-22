import { readReadmeById, rereadIssue } from './board.mts';
import { attemptOf } from './items.mts';
import { environmentId } from './server.mts';
import { namesServer, parseSettings } from './settings.mts';
import type { BoardItem, ClaimFacts, Deps } from './conductor.types.mts';

type Claim = Pick<ClaimFacts, 'projectId' | 'repo' | 'issue' | 'agent'>;
type Fresh = { ok: true; item: BoardItem } | { ok: false; reason: string };

/** Why the item is not the agent's claim in progress; null when it is. */
function itemReason(item: BoardItem, claim: Claim): string | null {
  if (item.isArchived) return 'the item is archived';
  if (item.content.state !== 'OPEN') return 'the issue is closed';
  if (!item.content.assignees.nodes.some((node) => node.login === claim.agent)) {
    return `the issue is not assigned to ${claim.agent}`;
  }
  return item.status?.name === 'In progress' ? null : 'the item is not In progress';
}

/** The agent's item read fresh, at whatever attempt, or why nothing may be written for it. A failed read throws. */
export async function freshItem(deps: Deps, claim: Claim): Promise<Fresh> {
  const [{ items }, readme, server] = await Promise.all([
    rereadIssue(deps.gh, claim.repo, claim.issue, claim.projectId),
    readReadmeById(deps.gh, claim.projectId),
    environmentId(deps.readFile, deps.t3Home),
  ]);
  if (!namesServer(parseSettings(readme).settings, server)) {
    return { ok: false, reason: 'the board names another conductor' };
  }
  const item = items[0];
  if (items.length !== 1 || item === undefined) {
    return { ok: false, reason: 'the issue is not on the board exactly once' };
  }
  const reason = itemReason(item, claim);
  return reason === null ? { ok: true, item } : { ok: false, reason };
}

/** The claimed item read fresh right before a write, or why nothing may be written any more. A failed read throws. */
export async function freshClaim(deps: Deps, claim: Claim & { attempt: number }): Promise<Fresh> {
  const fresh = await freshItem(deps, claim);
  if (!fresh.ok || attemptOf(fresh.item) === claim.attempt) return fresh;
  return { ok: false, reason: `Attempt is not ${claim.attempt}` };
}
