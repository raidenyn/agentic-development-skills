import { branchName } from './run-key.mts';
import type { BoardItem, ItemKind } from './conductor.types.mts';

/** The models a task start needs resolved: `model.review` may be absent, and `model.switch` is needed only later. */
export const ADMISSION_ROLES = ['plan', 'implement'] as const;

/** The nested lists the board read may cut at a page, so their facts are missing and the item is not admitted. */
export const OVERFLOW_LISTS = [
  'assignees',
  'labels',
  'blockedBy',
  'linkedBranches',
  'closedByPullRequestsReferences',
] as const;

/** The pull request associations whose item counts as taken beside the agent's own. */
export const TRUSTED_ASSOCIATIONS = ['OWNER', 'MEMBER', 'COLLABORATOR'];

const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;

const firstLine = (body: string): string => (body.split('\n')[0] ?? '').replace(/\r$/, '');

/** What the shared Phase rule says of one item: admitted, or the kind and reason it is refused. */
export type PhaseAdmission = { ok: true } | { ok: false; kind: 'outline' | 'no-branch-type'; reason: string };

/**
 * The kind of item run an item is: a plan marker is a close run whatever its Phase, and Phase Planning is a planning
 * item; every other item is an ordinary task.
 */
export function itemKind(item: BoardItem): ItemKind | null {
  if (PLAN_KEY.test(firstLine(item.content.body))) return 'close';
  return item.phase?.name === 'Planning' ? 'planning' : null;
}

/** Why a restart of an item run is refused, or null: an item run resumes only in plan or an empty Run phase. */
export function itemResume(item: BoardItem): string | null {
  if (itemKind(item) === null) return null;
  const phase = item.runPhase?.name ?? '';
  return phase === '' || phase === 'plan' ? null : `an item run resumes only in plan, not ${phase}`;
}

/**
 * The one Phase admission rule the look and Start share: Outline is refused first, a planning item or plan item is
 * admitted, and every other Phase needs a branch type.
 */
export function phaseAdmission(item: BoardItem): PhaseAdmission {
  const phase = item.phase?.name ?? null;
  if (phase === 'Outline') return { ok: false, kind: 'outline', reason: 'Phase Outline' };
  if (itemKind(item) !== null) return { ok: true };
  const name = branchName({ number: item.content.number, title: item.content.title, phase, body: item.content.body });
  return name === null
    ? { ok: false, kind: 'no-branch-type', reason: `no branch type for Phase ${phase}` }
    : { ok: true };
}

/** The nested lists of an item that the board read cut at a page. */
export function overflowNames(item: BoardItem): string[] {
  return OVERFLOW_LISTS.filter((name) => item.content[name].totalCount > item.content[name].nodes.length);
}

/** The names of the item's linked branches; a branch the read could not name is dropped. */
export function branchNames(item: BoardItem): string[] {
  return item.content.linkedBranches.nodes.flatMap((node) =>
    typeof node.ref?.name === 'string' && node.ref.name !== '' ? [node.ref.name] : [],
  );
}

/** Why the item is taken, by the shared rule: the facts list, with branch names only when asked for. */
export function takenReasons(item: BoardItem, namedBranches: boolean): string[] {
  const content = item.content;
  const set = (value: { name?: string; text?: string; number?: number } | null): boolean =>
    value !== null && String(value.name ?? value.text ?? value.number ?? '') !== '';
  const closing = content.closedByPullRequestsReferences.nodes.some(
    (pr) => !pr.isCrossRepository || TRUSTED_ASSOCIATIONS.includes(pr.authorAssociation),
  );
  const facts: string[] = [];
  if (content.assignees.totalCount > 0) facts.push('assignee');
  if (set(item.runThread)) facts.push('run-thread');
  if (set(item.attempt)) facts.push('attempt');
  if (set(item.runPhase)) facts.push('run-phase');
  if (content.linkedBranches.totalCount > 0) {
    const names = namedBranches ? branchNames(item) : [];
    facts.push(names.length > 0 ? `branch:${names.join(',')}` : 'branch');
  }
  if (closing) facts.push('pr');
  return facts;
}

/** Why the issue is untrusted, by the shared rule: its author and every editor must be the agent or the repo owner. */
export function trustReason(item: BoardItem, agent: string): string | null {
  const content = item.content;
  const edits = content.userContentEdits;
  if (edits.totalCount !== edits.nodes.length) return 'untrusted: edit history incomplete';
  if (edits.nodes.some((edit) => edit.deletedAt !== null)) return 'untrusted: deleted edit';
  const logins = [content.author?.login ?? null, ...edits.nodes.map((edit) => edit.editor?.login ?? null)];
  if (logins.includes(null)) return 'untrusted: edit by an unidentified account';
  const stranger = logins.find((login) => login !== agent && login !== content.repository.owner.login);
  return stranger === undefined ? null : `untrusted: ${stranger}`;
}
