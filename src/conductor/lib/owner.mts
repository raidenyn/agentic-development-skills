import { readBoardHead, rereadIssue } from './board.mts';
import { fail } from './github.mts';
import { loadTemplates, render } from './messages.mts';
import { threadShow } from './server.mts';
import { namesServer, parseSettings } from './settings.mts';
import type { BoardItem, Caller, Deps, IssueComment, Store, Takeover, TemplateSet } from './conductor.types.mts';

/** The store entry that holds the notice keys already sent for one run. */
const NOTICE_PREFIX = 'project-conductor/notice/';
/** The board thread's turn starts with a message; a send that takes longer than this has failed. */
const SEND_TIMEOUT_MS = 60_000;
/** One page of the issue's comments; a full page may hide more, so its read is no read. */
const COMMENTS_PAGE = 100;
const TAKEN = 'Taken over by the owner.';
const RESTARTED = 'Run restarted by the conductor.';
const ATTEMPT = /^Attempt: ([1-9][0-9]*)\.$/;
const RUN = /^Run: (\S+)\.$/;

/** The takeover record's text: `Taken over by the owner.`, its attempt and the run, on three lines. */
export function takeoverText(t: TemplateSet, attempt: number, runId: string): string {
  return render(t.takeover, { attempt: String(attempt), runId }).replace(/\n$/, '');
}

/**
 * The takeover records the issue's comments hold; a comment whose second line is no attempt is no record. The
 * author is not checked here, so a caller that needs the agent's own record filters the comments first.
 */
export function readTakeovers(comments: IssueComment[]): Takeover[] {
  const found: Takeover[] = [];
  for (const comment of comments) {
    const lines = comment.body.replace(/\r\n/g, '\n').split('\n');
    if (lines[0] !== TAKEN) continue;
    const attempt = ATTEMPT.exec(lines[1] ?? '');
    if (attempt === null) continue;
    const run = RUN.exec(lines[2] ?? '');
    found.push({ id: comment.id, attempt: Number(attempt[1]), runId: run === null ? null : run[1]! });
  }
  return found;
}

/** One comment of `gh api`, reduced to the fields a record is read from. */
function toComment(raw: any): IssueComment | null {
  const id = Number(raw?.id);
  if (!Number.isInteger(id)) return null;
  return {
    id,
    author: String(raw?.user?.login ?? ''),
    body: String(raw?.body ?? ''),
    createdAt: String(raw?.created_at ?? ''),
  };
}

/** The issue's comments, or null when they cannot be read or a full page may hide more. */
async function readIssueComments(gh: Caller, repo: string, issue: number): Promise<IssueComment[] | null> {
  const r = await gh(['api', `repos/${repo}/issues/${issue}/comments?per_page=${COMMENTS_PAGE}`]);
  if (r.code !== 0) return null;
  let body: unknown;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(body) || body.length >= COMMENTS_PAGE) return null;
  return body.map(toComment).filter((c): c is IssueComment => c !== null);
}

/** Posts one comment on the issue; a refusal throws, so the caller decides what a failed write means. */
async function writeIssueComment(gh: Caller, repo: string, issue: number, body: string): Promise<void> {
  const r = await gh(['issue', 'comment', String(issue), '--repo', repo, '--body', body]);
  if (r.code !== 0) fail('gh issue comment', r);
}

/** The claim the record is posted under: the issue open, the agent assigned and Attempt the run's. */
function holdsAttempt(item: BoardItem | undefined, agent: string, attempt: number): boolean {
  if (item === undefined || item.content.state !== 'OPEN') return false;
  if (!item.content.assignees.nodes.some((n) => n.login === agent)) return false;
  const field = item.attempt?.number ?? null;
  // A claim cancelled between its writes still has Attempt empty; while the agent is assigned it is attempt 1.
  return field === attempt || (field === null && attempt === 1);
}

/** The agent's restart comment for `attempt`, whose id is the payload's `restart`. */
function restartRecorded(comments: IssueComment[], restart: number, agent: string, attempt: number): boolean {
  return comments.some(
    (c) =>
      c.id === restart &&
      c.author === agent &&
      c.body.replace(/\r\n/g, '\n').startsWith(`${RESTARTED}\nAttempt: ${attempt}\n`),
  );
}

/** `pass` when the record may be posted, `exists` when one for this attempt is there, else why not. */
async function takeoverCheck(
  deps: Deps,
  target: { board: string; repo: string; issue: number; restart?: number },
  agent: string,
  attempt: number,
): Promise<'pass' | 'exists' | 'refused'> {
  try {
    const { projectId, readme } = await readBoardHead(deps.gh, target.board);
    const { settings, gaps } = parseSettings(readme);
    const environmentId = (await deps.readFile(`${deps.t3Home}/userdata/environment-id`)).trim();
    if (gaps.length > 0 || !namesServer(settings, environmentId)) return 'refused';
    const { items } = await rereadIssue(deps.gh, target.repo, target.issue, projectId);
    if (items.length !== 1 || !holdsAttempt(items[0], agent, attempt)) return 'refused';
    const comments = await readIssueComments(deps.gh, target.repo, target.issue);
    if (comments === null) return 'refused';
    if (target.restart !== undefined && !restartRecorded(comments, target.restart, agent, attempt)) return 'refused';
    // Only this agent's own record counts: another account's text is no record of this run.
    return readTakeovers(comments.filter((c) => c.author === agent)).some((t) => t.attempt === attempt)
      ? 'exists'
      : 'pass';
  } catch {
    return 'refused';
  }
}

/**
 * Posts the takeover record once per attempt: a refused guard, a failed read or a failed post writes nothing, and
 * the agent's own record for this attempt already on the issue is left alone.
 */
export async function postTakeover(
  deps: Deps,
  target: { board: string; repo: string; issue: number; restart?: number },
  agent: string,
  attempt: number,
  runId: string,
): Promise<'posted' | 'exists' | 'refused'> {
  const check = await takeoverCheck(deps, target, agent, attempt);
  if (check !== 'pass') return check;
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  try {
    await writeIssueComment(deps.gh, target.repo, target.issue, takeoverText(templates, attempt, runId));
  } catch {
    return 'refused';
  }
  return 'posted';
}

/** The board thread as the settings block names it, read fresh; null when it names none. */
async function boardThreadOf(deps: Deps, board: string): Promise<string | null> {
  const { readme } = await readBoardHead(deps.gh, board);
  return parseSettings(readme).settings.boardThread;
}

/** The store's failure value, when the value is one. */
function isFailure(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { failed?: unknown }).failed === 'string';
}

/** Adds `<run id>/<reason>` to the run's notice entry: `first` only for the call that added it. */
async function markNotice(store: Store, runId: string, key: string): Promise<'first' | 'already' | 'failed'> {
  let first = false;
  const value = await store.update(`${NOTICE_PREFIX}${runId}`, (prev) => {
    const keys = Array.isArray(prev) ? prev.filter((k): k is string => typeof k === 'string') : [];
    if (keys.includes(key)) return keys;
    first = true;
    return [...keys, key];
  });
  if (isFailure(value)) return 'failed';
  return first ? 'first' : 'already';
}

/**
 * Sends the board thread one notice of `reason`, rendered from `board-notice.md` with `values` and the run's id and
 * reason added; the key `<run id>/<reason>` is recorded in `notice/<run id>`, so one reason is sent once per run.
 */
export async function notify(
  deps: Deps,
  store: Store,
  board: string,
  runId: string,
  reason: string,
  values: Record<string, unknown>,
): Promise<'sent' | 'already' | 'no-thread' | 'failed'> {
  let thread: string | null;
  try {
    thread = await boardThreadOf(deps, board);
  } catch {
    return 'failed';
  }
  if (thread === null) return 'no-thread';
  try {
    await threadShow(deps.t3, thread);
  } catch {
    return 'no-thread';
  }
  const marked = await markNotice(store, runId, `${runId}/${reason}`);
  if (marked !== 'first') return marked === 'already' ? 'already' : 'failed';
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  const text = render(templates['board-notice'], { ...values, runId, reason });
  const sent = await deps.t3(['thread', 'send', thread, '-'], { input: text, timeoutMs: SEND_TIMEOUT_MS });
  return sent.code === 0 ? 'sent' : 'failed';
}
