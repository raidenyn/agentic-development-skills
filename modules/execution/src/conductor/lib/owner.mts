import { createLabel, postComment, readBoardHead, readComments, readReadmeById, rereadIssue } from './board.mts';
import { fail, isNotFound } from './github.mts';
import { loadTemplates, render } from './messages.mts';
import { environmentId, threadShow } from './server.mts';
import { namesServer, parseSettings } from './settings.mts';
import type { BoardItem, ClaimFacts, Deps, IssueComment, Store, Takeover, TemplateSet } from './conductor.types.mts';

/** The store entry that holds the notice keys already sent for one run. */
const NOTICE_PREFIX = 'project-conductor/notice/';
/** The board thread's turn starts with a message; a send that takes longer than this has failed. */
const SEND_TIMEOUT_MS = 60_000;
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

/** The claim the record is posted under: the issue open (or closed with closedOk), the agent assigned and Attempt its. */
function holdsAttempt(item: BoardItem | undefined, agent: string, attempt: number, closedOk = false): boolean {
  if (item === undefined) return false;
  if (item.content.state !== 'OPEN' && !closedOk) return false;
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
    const comments = await readComments(deps, target.repo, target.issue);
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
    await postComment(deps, target.repo, target.issue, takeoverText(templates, attempt, runId));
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
  const text = render(templates['board-notice'], { thread: 'none', ...values, reason });
  const sent = await deps.t3(['thread', 'send', thread, '-'], { input: text, timeoutMs: SEND_TIMEOUT_MS });
  return sent.code === 0 ? 'sent' : 'failed';
}

// ---- the owner question on the issue ----

const BLOCKED = 'blocked';
const BLOCKED_COLOR = 'B60205';
const BLOCKED_DESCRIPTION = 'Waiting for the owner';
/** What only the Workflows page can give a close question: an answer with the engine's `answeredBySession`. */
export const CLOSE_TITLE = 'answer on the Workflows page only';

/** What the `blocked` write recorded, what the notice must say about it, and why its ownership is lost, if it is. */
export interface QuestionLabelWrite {
  label: 'foreign' | 'own' | 'none';
  note?: string;
  /** Set when the ledger could not record the label's ownership after it may have been added. */
  lost?: string;
}

/** Whether the board still names this server, read by its node id as the claim guards read it. */
export async function boardOurs(deps: Deps, facts: ClaimFacts): Promise<boolean> {
  try {
    const [readme, env] = await Promise.all([
      readReadmeById(deps.gh, facts.projectId),
      environmentId(deps.readFile, deps.t3Home),
    ]);
    return namesServer(parseSettings(readme).settings, env);
  } catch {
    return false;
  }
}

/**
 * The claim as a fresh read shows it: this server's board, the issue open (with closedOk, a closed issue is accepted),
 * the agent assigned and Attempt the run's.
 */
export async function claimHolds(deps: Deps, facts: ClaimFacts, opts: { closedOk?: boolean } = {}): Promise<boolean> {
  if (!(await boardOurs(deps, facts))) return false;
  try {
    const { items } = await rereadIssue(deps.gh, facts.repo, facts.issue, facts.projectId);
    return holdsAttempt(items.length === 1 ? items[0] : undefined, facts.agent, facts.attempt, opts.closedOk === true);
  } catch {
    return false;
  }
}

/**
 * Creates `blocked` in the repository when the lookup answers 404, with the reference's colour and description, and
 * checks the lookup again; any other failure throws, so the caller records the label as not added.
 */
export async function ensureBlocked(deps: Deps, repo: string): Promise<void> {
  const name = 'gh api repos/labels';
  const lookup = ['api', `repos/${repo}/labels/${BLOCKED}`];
  const found = await deps.gh(lookup);
  if (found.code === 0) return;
  if (!isNotFound(found)) fail(name, found);
  await createLabel(deps, repo, BLOCKED, { color: BLOCKED_COLOR, description: BLOCKED_DESCRIPTION });
  const again = await deps.gh(lookup);
  if (again.code !== 0) fail(name, again);
}
