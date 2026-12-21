// Generated from modules/execution/src/conductor/tick.mts by scripts/build.mts. Do not edit.
import { parseBoardUrl, readBoardHead, readBoardItems } from './lib/board.mjs';
import { listBoards, notListed } from './lib/boards.mjs';
import { readItems } from './lib/classify.mjs';
import { reconcile, sweepRecords } from './lib/reconcile.mjs';
import { attempt, isFailure, skip, step, within } from './lib/ops.mjs';
import { recordPass, timerPace } from './lib/pace.mjs';
import { identityHolds, preflight } from './lib/preflight.mjs';
import { repair } from './lib/repair.mjs';
import { refresh } from './lib/refresh.mjs';
import { restartGate, stuckAndRestart } from './lib/restart.mjs';
import { judgeStuck } from './lib/stuck.mjs';
import { projectGapMessage, projectOf, repositoriesOf } from './lib/projects.mjs';
import { start } from './lib/ready.mjs';
import { parkedItems } from './lib/status.mjs';
import { settle } from './lib/settle.mjs';
import { boardKey, boardPool, canonicalBoard } from './lib/run-key.mjs';
import { boardEnded as endOfBoard, checkTriggers, missedEvents, readBoardEnd, triggerRead } from './lib/triggers.mjs';
import { accept, coalesce, isPost, readSecret, recordAccepted, refuse, verify } from './lib/webhook.mjs';

/** What a hand tick's result says of a board that discovery does not list. */
export const NOT_LISTED =
  "Timer and webhook ticks may not find this board: no repository of its items shows it to them. If the agent's account can reach no repository of the board's owner, give it access to a repository of the board's owner.";

/** What one phase of a board's tick answers: nothing, or the failure that ends the board's part. */

/** A webhook delivery that passed the gate: the parsed hint, which decides nothing. */
/** A delivery (or a hand or timer tick) that ends the run `skipped`, with the reason. */

function objectOf(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

/** A hand start's payload, or one that names no board, which is refused. */

function restartOf(value) {
  const r = objectOf(value);
  const { repo, issue, attempt } = r;
  if (typeof repo !== 'string' || repo === '' || !Number.isInteger(issue) || !Number.isInteger(attempt)) return null;
  return { repo, issue: issue, attempt: attempt };
}

function handInput(p) {
  const board = typeof p.board === 'string' ? p.board : '';
  if (board === '') throw new Error('a hand tick needs the board it conducts');
  const input = { trigger: 'hand', board };
  if (typeof p.issue === 'string' && p.issue !== '') input.issue = p.issue;
  const restart = restartOf(p.restart);
  if (restart !== null) input.restart = restart;
  return input;
}

function requestOf(p) {
  return {
    method: typeof p.method === 'string' ? p.method : '',
    headers: objectOf(p.headers),
    query: objectOf(p.query),
    body: typeof p.body === 'string' ? p.body : '',
  };
}

/** The tick's input from what the engine or the command line hands the workflow: the timer, a delivery or a hand start. */
export function tickInput(payload) {
  const p = objectOf(payload);
  if (p.manual === true) return handInput(p);
  if (typeof p.scheduledAt === 'string') return { trigger: 'timer' };
  if (typeof p.method === 'string') return { trigger: 'webhook', request: requestOf(p) };
  throw new Error('the tick payload names no trigger: the timer, a webhook request or a manual start');
}

/** The trigger key of a delivery: `github/<x-github-delivery>`, or the fixed `github/none` with no clock read. */
export function deliveryKey(request) {
  const delivery = request.headers['x-github-delivery'];
  return typeof delivery === 'string' && delivery !== '' ? `github/${delivery}` : 'github/none';
}

/** The trigger key of the workflow's payload, before the run exists: a delivery's id, or the fixed `github/none`. */
export function payloadDeliveryKey(payload) {
  return deliveryKey(requestOf(objectOf(payload)));
}

/** The key of a hand start: every command passes a fresh nonce, so no two commands are one run. */
export function handTickKey(board, now, nonce) {
  const parsed = canonicalBoard(board);
  if (parsed === null) throw new Error(`not a GitHub Project board URL: ${board.slice(0, 100)}`);
  return `hand/${parsed.url}/${now.toISOString()}/${nonce}`;
}

function headerOf(headers, name) {
  const value = headers[name];
  return typeof value === 'string' ? value : undefined;
}

/** Why the filter or the age refused a delivery: only a secret's or a signature's refusal is counted by the gate. */
function acceptRefusal(reason) {
  const age = /older than|closing time|in the future/.test(reason);
  return { kind: age ? 'age' : 'filter', reason };
}

/** Counts a refusal the spec counts, when the gate refuses a delivery for it. */
async function refused(store, refusal, deps) {
  await refuse(store, refusal, deps.now());
  return { verdict: 'skip', reason: refusal.reason };
}

/**
 * The gate of one delivery, in one step: the method first, then the secret file, the signature, the filter and the age;
 * a secret or signature refusal is counted, an accepted delivery's time is recorded, and a delivery inside the
 * coalescing window of its hook is coalesced. Only a verdict and the parsed hint leave the step.
 */
async function gateRequest(request, deps, store) {
  if (!isPost(request.method)) return { verdict: 'skip', reason: 'the webhook request is not a POST' };
  // No delivery id means the fixed trigger key `github/none`: the run ends skipped before any clock or board read.
  const delivery = headerOf(request.headers, 'x-github-delivery');
  if (delivery === undefined || delivery === '') return { verdict: 'skip', reason: 'the delivery has no id' };
  const secret = await readSecret(deps, deps.t3Home);
  if (!secret.ok) return refused(store, { kind: 'secret', reason: secret.reason }, deps);
  const body = Buffer.from(request.body, 'utf8');
  if (!verify(secret.secret, body, headerOf(request.headers, 'x-hub-signature-256'))) {
    return refused(store, { kind: 'signature', reason: 'the webhook signature does not match its body' }, deps);
  }
  const accepted = accept(request.headers, request.body, deps.now());
  if (!accepted.ok) return refused(store, acceptRefusal(accepted.reason), deps);
  await recordAccepted(store, accepted.repo, deps.now());
  if ((await coalesce(store, accepted.hookId, deps.now())) === 'coalesced') {
    return { verdict: 'skip', reason: 'a delivery of this hook was accepted within 120 seconds' };
  }
  return { verdict: 'tick', hint: { repo: accepted.repo, hookId: accepted.hookId, delivery: accepted.delivery } };
}

/** The webhook gate: `tick` to go on, or the run's `skipped` end, before any GitHub read of a board. */
export function* webhookGate(input, deps) {
  if (input.trigger !== 'webhook') return 'tick';
  const request = input.request;
  const gate = yield* attempt('webhook-gate', (io) => gateRequest(request, deps, io.store));
  if (isFailure(gate)) return yield* skip(`the webhook gate failed: ${gate.failed}`);
  return gate.verdict === 'tick' ? 'tick' : yield* skip(gate.reason);
}

/**
 * The board a hand tick names, as discovery names one: its parsed parts and its project node id. The URL is taken in
 * its canonical form, so a view suffix, another letter case or leading zeroes read and lock the same board.
 */
async function boardRef(deps, given) {
  const url = canonicalBoard(given)?.url ?? given;
  const { login, number } = parseBoardUrl(url);
  const head = await readBoardHead(deps.gh, url);
  return { url, id: head.projectId, owner: login, number };
}

/** The boards this tick conducts: the one a hand tick names, or every candidate discovery lists for a timer or delivery. */
function* discover(input, deps) {
  if (input.trigger !== 'hand') {
    const listed = yield* attempt('discover', () => listBoards(deps));
    return isFailure(listed) ? { failed: `the board listing failed: ${listed.failed}` } : { boards: listed };
  }
  const ref = yield* attempt('hand-board', () => boardRef(deps, input.board));
  return isFailure(ref) ? { failed: `the board ${input.board} cannot be read: ${ref.failed}` } : { boards: [ref] };
}

/**
 * The tick: the webhook gate first, then the boards. A timer or a delivery conducts every board whose settings block
 * names this server; a hand tick conducts only the board it names. A failed listing ends the tick with no write.
 */
export function* tick(input, runId, deps) {
  const gated = yield* webhookGate(input, deps);
  if (gated !== 'tick') return gated;
  const boards = yield* discover(input, deps);
  if (isFailure(boards)) return { outcome: 'stopped', reason: boards.failed };
  const results = [];
  for (const board of boards.boards) results.push(yield* conductBoard(board, input, runId, deps));
  return { outcome: 'completed', results };
}

/** A phase's step name, unique in one run: the board's canonical URL and the phase. */
function phaseName(url, phase) {
  return `${phase} ${boardKey(url)}`;
}

/** Ends the board's part with the failure that a step answered, so the tick never pauses inside the lock. */
function failed(result, failure) {
  result.failed = failure.failed;
  return result;
}

/** The preflight and the first board read: null when the board is not this server's or a read failed. */
function* openBoard(board, deps, result) {
  const pre = yield* attempt(phaseName(board.url, 'preflight'), () => preflight(deps, board));
  if (isFailure(pre)) {
    failed(result, pre);
    return null;
  }
  result.phases.push('preflight');
  result.gaps.push(...pre.boardGaps);
  // The step's value is JSON, so the repository gaps cross it as a list; the keys let the project phase skip them.
  result.gaps.push(...pre.repoGaps.flatMap((gaps) => gaps.gaps));
  const gapped = pre.repoGaps.map((gaps) => gaps.repo);
  if (!pre.identity || pre.settings === null) {
    result.notes.push(`${board.url} does not name this server`);
    return null;
  }
  const read = yield* attempt(phaseName(board.url, 'read'), () => readBoardItems(deps, board.url));
  if (isFailure(read)) {
    failed(result, read);
    return null;
  }
  result.phases.push('read');
  return { settings: pre.settings, read, gapped, boardGaps: pre.boardGaps, repoGaps: pre.repoGaps };
}

/**
 * The T3 project of each repository of the board, by `projectOf`: the entry, or one keeper turn, then the code's
 * checks. A repository the preflight already reported a gap for runs no helper turn, and a project gap joins the
 * repository's own gaps in the result.
 */
function* projectPhase(ctx, result) {
  for (const repo of repositoriesOf(ctx.board.items)) {
    if (ctx.gapped.includes(repo)) continue;
    const outcome = yield* projectOf(ctx, repo);
    if (isFailure(outcome)) return outcome;
    if ('gap' in outcome) result.gaps.push(projectGapMessage(repo, outcome));
  }
  return null;
}

/** How a step that can stop the board's part early ends: it holds, it stopped the part, or it failed. */

/** The board and its claimed items read again, so a board renamed or a claim Repair ended drives no later phase. */
function* readAgain(ctx, result) {
  const again = yield* attempt(phaseName(ctx.board.ref.url, 'read-again'), async (io) => {
    const board = await readBoardItems(ctx.deps, ctx.board.ref.url);
    const items = await readItems(ctx.deps, io, board);
    return { board, items };
  });
  if (isFailure(again)) return again;
  result.phases.push('read-again');
  ctx.board = again.board;
  ctx.items = again.items;
  return 'ok';
}

/** Whether the board still names this server, asked of the read again; false stops the board's part with a note. */
function* stillOurs(ctx, result) {
  const holds = yield* attempt(phaseName(ctx.board.ref.url, 'identity-again'), () =>
    identityHolds(ctx.deps, ctx.board.readme),
  );
  if (isFailure(holds)) return holds;
  result.phases.push('identity-again');
  if (holds) return 'ok';
  result.notes.push(`${ctx.board.ref.url} no longer names this server`);
  return 'stopped';
}

/**
 * Every phase after the first board read, in the order the spec fixes: `done` when the whole board ran, `stopped` when
 * an early step ended the board's part, and the failure that ended it otherwise.
 */
function* phases(ctx, result) {
  const early = [
    ['repair', () => repairPhase(ctx)],
    ['settle', () => settlePhase(ctx)],
  ];
  for (const [phase, run] of early) {
    const value = yield* run();
    if (isFailure(value)) return value;
    result.phases.push(phase);
  }
  const again = yield* readAgain(ctx, result);
  if (isFailure(again)) return again;
  if (again === 'stopped') return 'stopped';
  const ours = yield* stillOurs(ctx, result);
  if (isFailure(ours)) return ours;
  if (ours === 'stopped') return 'stopped';
  const projects = yield* projectPhase(ctx, result);
  if (projects !== null) return projects;
  result.phases.push('projects');
  const ended = yield* boardEnded(ctx);
  if (isFailure(ended)) return ended;
  result.phases.push('end-of-board');
  const later = yield* laterPhases(ctx, result, ended);
  if (later !== null) return later;
  const missed = yield* missedPhases(ctx, result, ended);
  if (missed !== null) return missed;
  const hand = yield* handPhases(ctx, result);
  return hand === null ? 'done' : hand;
}

/**
 * Repair's phase: the one read of the board's claimed items, then Repair's rules over them. A failed item read ends
 * the board's part, as every other read inside the lock does.
 */
function* repairPhase(ctx) {
  const items = yield* attempt(phaseName(ctx.board.ref.url, 'items'), (io) => readItems(ctx.deps, io, ctx.board));
  if (isFailure(items)) return { failed: `the item read failed: ${items.failed}` };
  ctx.items = items;
  yield* repair(ctx);
  return undefined;
}

/** Settle's phase: the same item read, over the merged work of every item it covers. */
function* settlePhase(ctx) {
  yield* settle(ctx);
  return undefined;
}

/** Reconcile, Stuck, Refresh, Start and Parked in the spec's order; Stuck, Refresh and Start skip an ended board. */
function* laterPhases(ctx, result, ended) {
  const later = [
    ['reconcile', true, () => reconcilePhase(ctx)],
    ['stuck', !ended, () => stuckPhase(ctx)],
    ['refresh', !ended, () => refreshPhase(ctx)],
    ['start', !ended, () => startPhase(ctx, result)],
    ['parked', true, () => parkedPhase(ctx, result)],
  ];
  for (const [phase, runs, run] of later) {
    if (!runs) continue;
    const value = yield* run();
    if (isFailure(value)) return value;
    result.phases.push(phase);
  }
  return null;
}

/** Start's phase: its report lands in the board's result, and a failure ends the board's part. */
function* startPhase(ctx, result) {
  const value = yield* start(ctx);
  if (isFailure(value)) return value;
  result.start = value;
  return undefined;
}

/** The automatic trigger check of a timer tick, on a missed event only, and never on an ended board. */
function* missedPhases(ctx, result, ended) {
  if (ctx.input.trigger !== 'timer' || ended) return null;
  const missed = yield* missedEvent(ctx);
  result.phases.push('missed-event');
  if (!missed) return null;
  const value = yield* triggerCheck(ctx);
  if (isFailure(value)) return value;
  result.phases.push('trigger');
  return null;
}

/** A hand tick's report: whether discovery lists its board, which timer and webhook ticks need. */
function* handPhases(ctx, result) {
  if (ctx.input.trigger !== 'hand') return null;
  const listed = yield* attempt(phaseName(ctx.board.ref.url, 'listed'), () =>
    notListed(ctx.deps, ctx.board.ref, repositoriesOf(ctx.board.items)).then((missing) => !missing),
  );
  if (isFailure(listed)) return listed;
  result.phases.push('listed');
  if (!listed) result.notes.push(NOT_LISTED);
  return null;
}

/** One board's part of a tick, inside the board's lock `project-conductor/board/<canonical board URL>`. */
export function* conductBoard(board, input, runId, deps) {
  return yield* within(boardPool(board.url), () => boardWork(board, input, runId, deps));
}

/**
 * The pace of a timer tick: true when the board's last full pass is under `reconcileMinutes` ago, and the board is
 * skipped with the reason. A webhook or hand tick always conducts the board, and a failed pace read conducts it too.
 */
function* paced(board, input, deps, result) {
  if (input.trigger !== 'timer') return false;
  const reason = yield* attempt(phaseName(board.url, 'pace'), (io) => timerPace(deps, io.store, board));
  if (isFailure(reason)) {
    result.notes.push(`the pace read failed, the board is conducted: ${reason.failed}`);
    return false;
  }
  if (reason === null) return false;
  // Only a skipped board lists the pace among its phases: a conducted board's phases start with the preflight.
  result.phases.push('pace');
  result.skipped = reason;
  return true;
}

/** Records the board's full pass, by any trigger; a failed write is a note, and the next timer tick conducts the board. */
function* passPhase(board, startedAt, result) {
  const written = yield* attempt(phaseName(board.url, 'pass'), (io) => recordPass(io.store, board.url, startedAt));
  if (written !== null) result.notes.push(`the pass record was not written: ${written.failed}`);
  else result.phases.push('pass');
}

function* boardWork(board, input, runId, deps) {
  const result = { board: board.url, phases: [], gaps: [], notes: [] };
  // Recorded, so a replay keeps the time; the pass is stamped with it when the part runs through the sweep.
  const startedAt = yield* step(phaseName(board.url, 'started'), async () => deps.now().toISOString());
  if (yield* paced(board, input, deps, result)) return result;
  const opened = yield* openBoard(board, deps, result);
  if (opened === null) return result;
  const ctx = {
    deps,
    runId,
    input,
    board: opened.read,
    settings: opened.settings,
    boardGaps: opened.boardGaps,
    gapped: opened.gapped,
    repoGaps: opened.repoGaps,
    items: [],
    gate: (item) => restartGate(ctx, item),
    stuck: (item) => {
      const read = ctx.items.find((candidate) => candidate.item.id === item.id);
      return read === undefined ? 'unknown' : judgeStuck(read, ctx.deps.now());
    },
    reports: [],
    notes: [],
  };
  const end = yield* phases(ctx, result);
  reportRestarts(ctx, input, result);
  if (isFailure(end)) return failed(result, end);
  // A board whose part stopped early is swept by the next tick, not this one.
  if (end === 'stopped') return result;
  yield* sweepRecords(ctx);
  result.phases.push('sweep');
  yield* passPhase(board, startedAt, result);
  return result;
}

/** Stuck's phase: the idle threads and the restart gate. */
function* stuckPhase(ctx) {
  yield* stuckAndRestart(ctx);
  return undefined;
}

/** Refresh's phase: the review cell updates for the planning threads that work. */
function* refreshPhase(ctx) {
  yield* refresh(ctx);
  return undefined;
}

/** Reconcile's phase: the owner table and the ended runs, which answer nothing of their own. */
function* reconcilePhase(ctx) {
  yield* reconcile(ctx);
  return undefined;
}

/** One restart report as the result prints it: the item, its attempt, what it came to and the owner's command. */
export function restartLine(report) {
  const said = report.reason === undefined ? report.outcome : `${report.outcome}: ${report.reason}`;
  const named =
    report.runId !== undefined
      ? ` (run ${report.runId})`
      : report.thread !== undefined
        ? ` (thread ${report.thread})`
        : '';
  return `restart ${report.issue} attempt ${report.attempt}: ${said}${named}; ${report.command}`;
}

/** The restarts Stuck and the gate made, in the result; a hand tick's restart hint takes its own report. */
function reportRestarts(ctx, input, result) {
  if (ctx.notes !== undefined) result.notes.push(...ctx.notes);
  const reports = ctx.reports ?? [];
  if (reports.length === 0) return;
  result.restarts = reports;
  result.notes.push(...reports.map(restartLine));
  if (input.trigger !== 'hand' || input.restart === undefined) return;
  const hint = input.restart;
  result.restart = reports.find(
    (report) =>
      report.issue.toLowerCase() === `${hint.repo}#${hint.issue}`.toLowerCase() && report.attempt === hint.attempt,
  );
}

/** Parked's phase: the board's parked and taken-over items, the list the status prints. */
function* parkedPhase(ctx, result) {
  const read = yield* attempt(phaseName(ctx.board.ref.url, 'parked'), (io) => parkedItems(ctx.deps, ctx.board, io));
  if (isFailure(read)) return { failed: `the parked list cannot be read: ${read.failed}` };
  result.parked = read.parked;
  return undefined;
}

/** The automatic trigger check of a timer tick that found a missed event; its findings join the result's notes. */
export function* triggerCheck(ctx) {
  const check = yield* attempt(phaseName(ctx.board.ref.url, 'trigger'), (io) =>
    checkTriggers(ctx.deps, io.store, ctx.board.ref.url, { repair: false }),
  );
  if (isFailure(check)) return check;
  ctx.notes = [...(ctx.notes ?? []), ...check.findings.map((entry) => entry.text)];
  // The unattended form's line, when the triggers are fine and only the deliveries are missing.
  const wrong = check.findings.some((entry) => entry.repo !== null && entry.state !== 'ok');
  if (!wrong) {
    const missing = (ctx.missed ?? []).map((repo) => `deliveries missing for ${repo}: check its GitHub webhook`);
    ctx.notes.push(...missing);
  }
  return undefined;
}

/** Whether the board has ended, read fresh; a failed read ends the board's part rather than ending the board. */
export function* boardEnded(ctx) {
  const read = yield* attempt(phaseName(ctx.board.ref.url, 'board-ended'), (io) =>
    readBoardEnd(ctx.deps, io, ctx.board),
  );
  if (isFailure(read)) return read;
  return endOfBoard(ctx.board, read.runs, { threads: new Map(read.threads), agent: read.agent });
}

/** Whether a close or merge older than 10 minutes came after the last delivery of its hook, and no bound explains it. */
export function* missedEvent(ctx) {
  const now = ctx.deps.now();
  const missed = yield* attempt(phaseName(ctx.board.ref.url, 'missed-event'), async (io) =>
    missedEvents(await triggerRead(io.store, ctx.board, now), now),
  );
  if (isFailure(missed)) return false;
  ctx.missed = [...new Set(missed.map((entry) => entry.repo))];
  return missed.length > 0;
}
