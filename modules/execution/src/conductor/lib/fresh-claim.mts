import { readReadmeById, rereadIssue } from './board.mts';
import { environmentId } from './server.mts';
import { namesServer, parseSettings } from './settings.mts';
import type { BoardItem, ClaimFacts, Deps } from './conductor.types.mts';

type Claim = Pick<ClaimFacts, 'projectId' | 'repo' | 'issue' | 'attempt' | 'agent'>;

/** Why the item is not this attempt's claim in progress; null when it is. */
function itemReason(item: BoardItem, claim: Claim): string | null {
  if (item.isArchived) return 'the item is archived';
  if (item.content.state !== 'OPEN') return 'the issue is closed';
  if (!item.content.assignees.nodes.some((node) => node.login === claim.agent)) {
    return `the issue is not assigned to ${claim.agent}`;
  }
  if (item.status?.name !== 'In progress') return 'the item is not In progress';
  return item.attempt?.number === claim.attempt ? null : `Attempt is not ${claim.attempt}`;
}

/** The claimed item read fresh right before a write, or why nothing may be written any more. A failed read throws. */
export async function freshClaim(
  deps: Deps,
  claim: Claim,
): Promise<{ ok: true; item: BoardItem } | { ok: false; reason: string }> {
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
