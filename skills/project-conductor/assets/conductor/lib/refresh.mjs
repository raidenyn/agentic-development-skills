// Generated from src/conductor/lib/refresh.mts by scripts/build.mts. Do not edit.
import { readReadmeById, rereadIssue } from './board.mjs';
import { launchOf, openRun } from './classify.mjs';
import { cellOf, loadTemplates, refreshMessage } from './messages.mjs';
import { attempt, isFailure } from './ops.mjs';
import { issueName, launchKeyOf, launchSearch } from './repair.mjs';
import { clearSending, markSent, readRecordRequired, swapTold } from './run-record.mjs';
import { boardKey } from './run-key.mjs';
import { environmentId, threadShow } from './server.mjs';
import { namesServer, parseSettings } from './settings.mjs';
import { restartLabelOwned } from './stuck.mjs';

export { cellOf };

const SEND_TIMEOUT_MS = 60_000;
const BLOCKED = 'blocked';

function assigned(item, agent) {
  return item.content.assignees.nodes.some((node) => node.login === agent);
}

function blocked(item) {
  return item.content.labels.nodes.some((label) => label.name.toLowerCase() === BLOCKED);
}

function labelsUnreadable(item) {
  return item.content.labels.totalCount > item.content.labels.nodes.length;
}

function attemptOf(item) {
  return item.attempt?.number ?? 1;
}

/** Open, claimed by the agent, in Run phase plan. */
function itemHolds(item, agent) {
  if (item.content.state !== 'OPEN') return false;
  if (item.status?.name !== 'In progress') return false;
  if ((item.runPhase?.name ?? '') !== 'plan') return false;
  return assigned(item, agent);
}

/** A `blocked` label other than the one the restart owns, or a label list too cut to tell. */
function blockedOrForeign(read, item) {
  if (labelsUnreadable(item)) return true;
  return blocked(item) && !restartLabelOwned({ ...read, item });
}

/** The open run of the item's current attempt when its told cell differs from the board's cell, or null. */
function eligible(read, settings, stuck) {
  const item = read.item;
  if (!itemHolds(item, read.agent)) return null;
  if (blockedOrForeign(read, item) || stuck(item) === 'dead') return null;
  const open = openRun(read);
  if (open === null || launchOf(open)?.attempt !== attemptOf(item)) return null;
  const record = read.records.find((entry) => entry.runId === open.id)?.record;
  if (record?.told === undefined || record.told === cellOf(settings)) return null;
  return open;
}

/** The fresh board item still satisfies every condition of the initial read, with the same thread. */
function freshItemHolds(read, fresh, threadId) {
  if (!itemHolds(fresh, read.agent)) return false;
  if (attemptOf(fresh) !== attemptOf(read.item)) return false;
  if (blockedOrForeign(read, fresh)) return false;
  const named = (fresh.runThread?.text ?? '').trim();
  return named === '' || named === threadId;
}

/** The thread has no pending request and has an active run or background work. */
function threadWorking(show) {
  if (show.pendingRequestCount > 0) return false;
  return show.activeRunId !== null || show.status === 'running' || show.pendingBackgroundTasks > 0;
}

/** The fresh thread, titled with the launch key, not archived, and working. */
async function threadHolds(deps, threadId, key) {
  const show = await threadShow(deps.t3, threadId);
  return show.title === key && !show.archived && threadWorking(show);
}

/** The fresh read of the board, its settings, the issue, the record and the thread, all in one step. */
async function freshCheck(ctx, io, read, open, threadId) {
  const settings = parseSettings(await readReadmeById(ctx.deps.gh, ctx.board.ref.id)).settings;
  if (!namesServer(settings, await environmentId(ctx.deps.readFile, ctx.deps.t3Home))) return { ok: false };
  const item = read.item;
  const { items } = await rereadIssue(
    ctx.deps.gh,
    item.content.repository.nameWithOwner,
    item.content.number,
    ctx.board.ref.id,
  );
  if (items.length !== 1) return { ok: false };
  const fresh = items[0];
  if (!freshItemHolds(read, fresh, threadId)) return { ok: false };
  const record = await readRecordRequired(io.store, open.id);
  if (record?.told === undefined) return { ok: false };
  const cell = cellOf(settings);
  if (record.told === cell) return { ok: false };
  if (!(await threadHolds(ctx.deps, threadId, launchKeyOf(fresh)))) return { ok: false };
  return { ok: true, cell };
}

function messageLines(text) {
  return text.split('\n').map((line) => line.replace(/\r$/, ''));
}

/** Whether a user message of the thread holds this refresh's `Run:` and `Review model:` lines. */
function hasRefreshMessage(show, runId, cell) {
  const run = `Run: ${runId}`;
  const model = `Review model: ${cell}`;
  return show.messages.some((message) => {
    if (message.role !== 'user') return false;
    const lines = messageLines(message.text);
    return lines.includes(run) && lines.includes(model);
  });
}

function refreshBase(read, open) {
  const item = read.item;
  return {
    repo: item.content.repository.nameWithOwner,
    issue: item.content.number,
    attempt: launchOf(open)?.attempt ?? attemptOf(item),
    runId: open.id,
  };
}

/** Sends the refresh once; a failed render or send removes `sending` and leaves the told cell. */
function* sendRefresh(ctx, read, open, threadId, cell, subject) {
  const base = refreshBase(read, open);
  const result = yield* attempt(`${subject} send`, async (io) => {
    try {
      const templates = await loadTemplates(ctx.deps.readFile, ctx.deps.templatesDir);
      const text = refreshMessage(templates, base, cell === 'none' ? null : cell);
      const sent = await ctx.deps.t3(['thread', 'send', threadId, '-'], { input: text, timeoutMs: SEND_TIMEOUT_MS });
      if (sent.code !== 0) throw new Error(`thread send failed: ${sent.stderr.trim() || `exit ${String(sent.code)}`}`);
      return true;
    } catch (error) {
      await clearSending(io.store, open.id);
      throw error;
    }
  });
  return !isFailure(result);
}

/** Reads the message back from the thread; false leaves the `sending` mark for the next tick. */
function* readBackRefresh(ctx, threadId, open, cell, subject) {
  const result = yield* attempt(`${subject} back`, async () =>
    hasRefreshMessage(await threadShow(ctx.deps.t3, threadId), open.id, cell),
  );
  return !isFailure(result) && result;
}

/** One item's refresh: fresh check, sending mark, send, read back, sent mark and the new told cell. */
function* refreshItem(ctx, read, open, threadId, subject) {
  const check = yield* attempt(`${subject} check`, (io) => freshCheck(ctx, io, read, open, threadId));
  if (isFailure(check) || !check.ok) return;
  const marked = yield* attempt(`${subject} sending`, async (io) =>
    swapTold(io.store, open.id, { refreshing: 'sending' }),
  );
  if (isFailure(marked) || !marked) return;
  if (!(yield* sendRefresh(ctx, read, open, threadId, check.cell, subject))) return;
  if (!(yield* readBackRefresh(ctx, threadId, open, check.cell, subject))) return;
  const sent = yield* attempt(`${subject} sent`, async (io) => {
    await markSent(io.store, open.id);
    return true;
  });
  if (isFailure(sent)) return;
  yield* attempt(`${subject} told`, async (io) => {
    await swapTold(io.store, open.id, { told: check.cell });
    return true;
  });
}

/** The thread the item's "Run thread" names, else the one thread Repair's exact launch-key search finds. */
function* chooseThread(ctx, read, subject) {
  const named = (read.item.runThread?.text ?? '').trim();
  if (named !== '') return named;
  const found = yield* launchSearch(ctx, read.item.content.repository.nameWithOwner, launchKeyOf(read.item), subject);
  return found.kind === 'one' ? found.thread : null;
}

function refreshSubject(ctx, item) {
  return `refresh ${issueName(item)} ${boardKey(ctx.board.ref.url)}`;
}

/** The refresh phase: one refresh message per item whose told cell differs from the board's review cell. */
export function* refresh(ctx) {
  for (const read of ctx.items) {
    const open = eligible(read, ctx.settings, ctx.stuck);
    if (open === null) continue;
    const subject = refreshSubject(ctx, read.item);
    const threadId = yield* chooseThread(ctx, read, subject);
    if (threadId === null) continue;
    yield* refreshItem(ctx, read, open, threadId, subject);
  }
}
