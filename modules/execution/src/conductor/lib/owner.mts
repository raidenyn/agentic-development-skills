import {
  addLabel,
  createLabel,
  postComment,
  readAllLabels,
  readBoardHead,
  readComments,
  readLabelEvents,
  readReadmeById,
  rereadIssue,
  removeLabel,
} from './board.mts';
import { fail, isNotFound } from './github.mts';
import { loadTemplates, render } from './messages.mts';
import { boardPhase } from './result.mts';
import { environmentId, threadShow } from './server.mts';
import { namesServer, parseSettings } from './settings.mts';
import type {
  BoardItem,
  ClaimFacts,
  Deps,
  IssueComment,
  LabelEvent,
  Ledger,
  Phase,
  QuestionRecord,
  QuestionResult,
  Store,
  Takeover,
  TemplateSet,
} from './conductor.types.mts';

/** The store entry that holds the notice keys already sent for one run. */
const NOTICE_PREFIX = 'project-conductor/notice/';
/** Agent text in a notice, or in a task's comment or ask, is cut to this many characters. */
const DETAIL_LIMIT = 500;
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
const ALREADY_SET = 'Label blocked was already set.';
const STOPPED_HEAD = 'Run stopped by the conductor.';
const QUESTION_HEAD = 'Question from the task thread.';
const PROTOCOL_HEADS = [STOPPED_HEAD, QUESTION_HEAD];
/** What the notice says a question needs, and what it adds when the label could not be written. */
const ANSWER_NEED = 'an answer to its question';
/** What only the Workflows page can give a close question: an answer with the engine's `answeredBySession`. */
export const CLOSE_TITLE = 'answer on the Workflows page only';
/** Whether a question is a close run's consent question: its text starts `Close question:`. */
export function isCloseQuestion(text: string): boolean {
  return text.startsWith('Close question:');
}
export const LABEL_NOTE = '`blocked` could not be added';
/** Why a run cannot go on when its label's ownership was not recorded, though the label may be on the issue. */
export const LOST_OWNERSHIP = "the question's label ownership could not be recorded";
/** Why a run cannot go on when the answer's label decision was not released from its ledger. */
export const LOST_RELEASE = "the question's label could not be released";

/** The issue a question is asked on. */
export interface QuestionTarget {
  repo: string;
  issue: number;
}
/** What posting the question comment recorded, and whether the comment holds the already-set line. */
export interface QuestionPost {
  posted: boolean;
  commentId?: number;
  foreign: boolean;
}
/** What the `blocked` write recorded, what the notice must say about it, and why its ownership is lost, if it is. */
export interface QuestionLabelWrite {
  label: 'foreign' | 'own' | 'none';
  note?: string;
  /** Set when the ledger could not record the label's ownership after it may have been added. */
  lost?: string;
}
/** What the answer's label decision read of the issue; a failed read of one list is null. */
export interface LabelRead {
  comments: IssueComment[] | null;
  labels: string[] | null;
  events: LabelEvent[] | null;
}
/** The answer's decision on `blocked` and the reason the journal and the record hold. */
export interface LabelDecision {
  decision: 'removed' | 'kept';
  reason: string;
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

/** The issue's labels, every page, or null when the read fails. */
async function labelsNow(deps: Deps, target: QuestionTarget): Promise<string[] | null> {
  try {
    return await readAllLabels(deps.gh, target.repo, target.issue);
  } catch {
    return null;
  }
}

/** The issue's label events, or null when the read fails. */
async function eventsNow(deps: Deps, target: QuestionTarget): Promise<LabelEvent[] | null> {
  try {
    return await readLabelEvents(deps, target.repo, target.issue);
  } catch {
    return null;
  }
}

/** Text cut to `limit` characters; an infinite limit leaves it uncut. */
function clipTo(text: string, limit: number): string {
  return Number.isFinite(limit) && text.length > limit ? text.slice(0, limit) : text;
}

/** The question as the comment and the notice hold it: the `Parked: <reason>.` line first when it was parked. */
export function parkedText(q: QuestionResult, limit: number = DETAIL_LIMIT): string {
  const text = clipTo(q.text, limit);
  if (q.parked === undefined) return text;
  const reason = clipTo(q.parked, limit)
    .trim()
    .replace(/[.\s]+$/, '');
  return reason === '' ? text : `Parked: ${reason}.\n${text}`;
}

/** The question comment in the form of conductor-workflow's `Owner question on the issue`; the marker line says a `blocked` was already there. */
export function questionComment(t: TemplateSet, phase: Phase, q: QuestionResult, foreign: boolean): string {
  const limit = phase === 'item' ? Number.POSITIVE_INFINITY : DETAIL_LIMIT;
  return render(t.question, {
    phase: boardPhase(phase),
    marker: foreign ? ALREADY_SET : '',
    textQuoted: parkedText(q, limit),
  });
}

/** The answer comment: the answer quoted line by line under the handshake's first line. */
export function answerComment(t: TemplateSet, answer: string): string {
  const lines = answer
    .replace(/\r\n/g, '\n')
    .replace(/\n+$/, '')
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return render(t['answer-comment'], { answerQuoted: lines });
}

/** The notice's `Needs:` line for a question, saying what is missing when the comment or the label failed. */
export function questionNeed(post: QuestionPost, label: QuestionLabelWrite): string {
  if (!post.posted) return `${ANSWER_NEED}; the issue has no question comment`;
  return label.note === undefined ? ANSWER_NEED : `${ANSWER_NEED}; ${label.note}`;
}

/**
 * The question comment, guarded by a fresh claim read: a label seen now makes the comment hold the already-set line, and
 * a refused guard, a failed post or a comment the read back does not find leaves it unwritten.
 */
export async function postQuestion(
  deps: Deps,
  target: QuestionTarget,
  facts: ClaimFacts,
  phase: Phase,
  q: QuestionResult,
  foreign: boolean,
): Promise<QuestionPost> {
  let marked = foreign;
  if (!(await claimHolds(deps, facts))) return { posted: false, foreign: marked };
  const labels = await labelsNow(deps, target);
  if (labels === null || labels.includes(BLOCKED)) marked = true;
  let id: number;
  try {
    const templates = await loadTemplates(deps.readFile, deps.templatesDir);
    id = await postComment(deps, target.repo, target.issue, questionComment(templates, phase, q, marked));
  } catch {
    return { posted: false, foreign: marked };
  }
  const comments = await readComments(deps, target.repo, target.issue);
  return comments?.some((c) => c.id === id)
    ? { posted: true, commentId: id, foreign: marked }
    : { posted: false, foreign: marked };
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

/**
 * The `blocked` label of a fresh handshake: the labels read again, the label created when the repository lacks it, the
 * add and its read back. A label found present is foreign; a failed create, add or read back records none.
 */
export async function addBlockedLabel(deps: Deps, target: QuestionTarget): Promise<QuestionLabelWrite> {
  const labels = await labelsNow(deps, target);
  if (labels === null) return { label: 'none', note: LABEL_NOTE };
  if (labels.includes(BLOCKED)) return { label: 'foreign' };
  try {
    await ensureBlocked(deps, target.repo);
    await addLabel(deps, target.repo, target.issue, BLOCKED);
  } catch {
    return { label: 'none', note: LABEL_NOTE };
  }
  const after = await labelsNow(deps, target);
  return after?.includes(BLOCKED) ? { label: 'own' } : { label: 'none', note: LABEL_NOTE };
}

/** Step 4 of a replay: the label events after the recorded add time decide whether the label was the run's own. */
export async function replayBlocked(
  deps: Deps,
  target: QuestionTarget,
  q: QuestionRecord,
  agent: string,
): Promise<QuestionLabelWrite> {
  const owned = labelOwnedByEvents(await eventsNow(deps, target), agent, q.addingAt ?? '');
  return { label: owned ? 'own' : 'foreign' };
}

/** Whether the label events show the agent's add of `blocked` after `since` and no other account's; a null list is no. */
export function labelOwnedByEvents(events: LabelEvent[] | null, agent: string, since: string): boolean {
  if (events === null) return false;
  const adds = events.filter((e) => e.label === BLOCKED && e.action === 'labeled' && e.createdAt > since);
  return adds.some((e) => e.actor === agent) && !adds.some((e) => e.actor !== agent);
}

/** The newest of the agent's stop and question comments, in the order the issue holds them. */
function newestProtocol(comments: IssueComment[], agent: string): IssueComment | undefined {
  return comments
    .filter((c) => c.author === agent && PROTOCOL_HEADS.some((head) => c.body.replace(/\r/g, '').startsWith(head)))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    .at(-1);
}

/**
 * Whether the answer may remove `blocked`, by the reference's safeguards: the label is the run's own, the agent's newest
 * stop or question comment is this question without the already-set line, and no other account touched the label since
 * the run recorded its add. A failed read or any doubt keeps the label.
 */
export function decideLabel(read: LabelRead | null, ledger: Ledger, agent: string): 'remove' | 'keep' {
  const q = ledger.question;
  if (read === null || q === undefined) return 'keep';
  const { comments, labels, events } = read;
  if (q.label !== 'own' || q.commentId === undefined || q.addingAt === undefined) return 'keep';
  if (comments === null || labels === null || events === null || !labels.includes(BLOCKED)) return 'keep';
  const newest = newestProtocol(comments, agent);
  if (newest === undefined || newest.id !== q.commentId) return 'keep';
  if (newest.body.replace(/\r/g, '').split('\n').includes(ALREADY_SET)) return 'keep';
  const others = events.some((e) => e.label === BLOCKED && e.actor !== agent && e.createdAt > q.addingAt!);
  return others ? 'keep' : 'remove';
}

/** The answer comment, guarded by a fresh claim read; a refused guard or a failed post writes nothing. */
export async function postAnswer(
  deps: Deps,
  target: QuestionTarget,
  facts: ClaimFacts,
  answer: string,
): Promise<boolean> {
  if (!(await claimHolds(deps, facts))) return false;
  try {
    const templates = await loadTemplates(deps.readFile, deps.templatesDir);
    await postComment(deps, target.repo, target.issue, answerComment(templates, answer));
    return true;
  } catch {
    return false;
  }
}

/**
 * The answer's decision on `blocked`: a fresh claim read, then the comments, labels and events read directly before the
 * removal. `blocked` goes only when `decideLabel` says remove; a refused guard, a failed read or a failed removal keeps
 * it, and the reason names why for the journal and the record.
 */
export async function decideAnswerLabel(
  deps: Deps,
  target: QuestionTarget,
  facts: ClaimFacts,
  ledger: Ledger,
): Promise<LabelDecision> {
  if (!(await claimHolds(deps, facts))) return { decision: 'kept', reason: 'the claim is gone' };
  const read: LabelRead = {
    comments: await readComments(deps, target.repo, target.issue),
    labels: await labelsNow(deps, target),
    events: await eventsNow(deps, target),
  };
  if (decideLabel(read, ledger, facts.agent) === 'keep') return { decision: 'kept', reason: 'the label stays' };
  try {
    await removeLabel(deps, target.repo, target.issue, BLOCKED);
  } catch {
    return { decision: 'kept', reason: 'the removal failed' };
  }
  return { decision: 'removed', reason: 'the label is gone' };
}

/** Step 2 of a question: `foreign` when `blocked` is on the issue or the read fails, `clear` otherwise. */
export async function readBlocked(deps: Deps, target: QuestionTarget): Promise<'foreign' | 'clear'> {
  const labels = await labelsNow(deps, target);
  return labels === null || labels.includes(BLOCKED) ? 'foreign' : 'clear';
}
