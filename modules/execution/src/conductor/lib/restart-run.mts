import { CommandError, decodeJson } from './github.mts';
import type { Deps, IssueComment, LabelEvent, RestartLabelRead } from './conductor.types.mts';

const BLOCKED = 'blocked';
const STOPPED_HEAD = 'Run stopped by the conductor.';
const QUESTION_HEAD = 'Question from the task thread.';
const ANSWER_HEAD = 'Answer from the task thread.';

/** Whether an account other than the agent added or removed `blocked` after `since`; unreadable events count as yes. */
export function otherAccountChanged(events: LabelEvent[] | null, agent: string, since: string): boolean {
  if (events === null) return true;
  return events.some((e) => e.label === BLOCKED && e.actor !== agent && e.createdAt > since);
}

/** The branch's pull requests of its repository, in any state: how many there are and how many are open. */
export async function readPulls(deps: Deps, repo: string, branch: string): Promise<{ total: number; open: number }> {
  const name = 'pr list';
  const r = await deps.gh([
    'pr',
    'list',
    '--repo',
    repo,
    '--head',
    branch,
    '--state',
    'all',
    '--json',
    'number,state,headRepository',
  ]);
  const list = decodeJson(name, r);
  if (!Array.isArray(list)) throw new CommandError(`${name}: exit 0: the answer is not a list`);
  const mine = list.filter((p) => String(p?.headRepository?.nameWithOwner ?? '') === repo);
  return { total: mine.length, open: mine.filter((p) => p.state === 'OPEN').length };
}

/** The newest agent comment starting with `head`, or undefined. */
function newestByAgent(comments: readonly IssueComment[], agent: string, head: string): IssueComment | undefined {
  return comments
    .filter((c) => c.author === agent && c.body.replace(/\r/g, '').startsWith(head))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    .at(-1);
}

/** Whether step 14 keeps `blocked`: another account's event, unreadable reads, a newer stop or an unanswered question. */
export function restartLabelDecision(read: RestartLabelRead, restart: IssueComment, agent: string): 'remove' | 'keep' {
  const { comments, labels, events } = read;
  if (comments === null || labels === null || events === null || !labels.includes(BLOCKED)) return 'keep';
  if (otherAccountChanged(events, agent, restart.createdAt)) return 'keep';
  const stop = newestByAgent(comments, agent, STOPPED_HEAD);
  if (stop !== undefined && stop.createdAt > restart.createdAt) return 'keep';
  const question = newestByAgent(comments, agent, QUESTION_HEAD);
  if (question === undefined || question.createdAt <= restart.createdAt) return 'remove';
  const answer = newestByAgent(comments, agent, ANSWER_HEAD);
  return answer !== undefined && answer.createdAt > question.createdAt ? 'remove' : 'keep';
}
