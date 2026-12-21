// Generated from modules/execution/src/conductor/care-run.mts by scripts/build.mts. Do not edit.
import { newCareState, seedTried, decideCare, unresolvedChecks } from './lib/care.mjs';
import { careWrite } from './lib/care-writes.mjs';
import { holdChannel, TAKEN_OVER } from './lib/claim.mjs';
import { boardOurs, notify } from './lib/owner.mjs';
import { agent, ask, prWait, step, stopRun, wait } from './lib/ops.mjs';
import { readCare } from './lib/pr.mjs';
import {
  CLOSED_UNMERGED,
  guardStop,
  guardTurn,
  HOLD_TIMEOUT,
  isEnd,
  pauseNotice,
  pullNumber,
  routeResult,
  seenOf,
  setWaitMark,
  settle,
  settled,
  TURN_TIMEOUT,
  turnResult,
  unmarkWaitMark,
} from './turns.mjs';

const CARE_WAIT = '2 minutes';
const CARE_LONG = '24 hours';
const CARE_CHECKS_TIMEOUT = '10 minutes';
const MAX_UPDATE_WAITS = 5;
const GO_ON_AUTO = 'go on';
const STOP_AUTO = 'stop';

function addUnique(list, value) {
  if (!list.includes(value)) list.push(value);
}

/** Marks the early wait's head instant only when this read still has a required check pending or unreported. */
function settleEarlyChecks(state, read) {
  const early = state.earlyChecks;
  if (early === null) return;
  state.earlyChecks = null;
  if (early === read.head && unresolvedChecks(read, state)) addUnique(state.instantWait, early);
}

/** Records what the round's read changed: the first head tried, a thread's auto-merge turn, and the update wait. */
function applyRead(ctx, n, read) {
  if (ctx.updateWait !== null && (read.state !== 'open' || read.head !== ctx.updateWait.head)) ctx.updateWait = null;
  if (read.state !== 'open') {
    ctx.state.earlyChecks = null;
    return;
  }
  settleEarlyChecks(ctx.state, read);
  if (n === 1) seedTried(read, ctx.state, ctx.head);
  const turn = ctx.autoMergeTurn;
  if (turn !== null && turn.round === n && read.head === turn.head && !read.autoMerge) {
    ctx.state.armTried = ctx.state.armTried.filter((head) => head !== read.head);
  }
}

/** Writes the mark of what follows in the round's own recorded step. */
async function setRoundMark(io, runId, n, pr, action) {
  const kind = action.kind === 'checks' && action.wait === 'engine' ? 'checks' : 'care';
  const number = pullNumber(pr.url);
  await setWaitMark(io, runId, `care-${n}`, number === undefined ? { kind } : { kind, pr: number });
}

/** Before update, arm or reviewer, an accepted update waits 2 minutes while the old head is still read. */
function updateWaitFirst(ctx, read, action) {
  const upd = ctx.updateWait;
  if (read.state !== 'open' || upd === null || upd.head !== read.head || upd.count >= MAX_UPDATE_WAITS) return action;
  if (action.kind === 'update' || action.kind === 'arm' || action.kind === 'reviewer') {
    return { kind: 'wait', short: true, notify: [] };
  }
  return action;
}

/** `care-<n>`: the fresh read, the decision and the wait mark of what follows. */
function* careRoundStep(ctx, n) {
  const { s, pr } = ctx;
  const facts = s.facts;
  const cutoff = s.cutoff;
  return yield* step(`care-${n}`, async (io) => {
    const read = await readCare(s.deps, { facts, url: pr.url, cutoff, runId: s.runId });
    applyRead(ctx, n, read);
    const action = updateWaitFirst(ctx, read, decideCare(read, ctx.state));
    await setRoundMark(io, s.runId, n, pr, action);
    return { read, action };
  });
}

function noteDone(ctx, write, read, outcome) {
  if (outcome.kind !== 'done') return;
  if (write === 'auto-off') ctx.state.armTried = ctx.state.armTried.filter((head) => head !== read.head);
  if (write === 'update') ctx.updateWait = { head: read.head, count: 0 };
}

function recordTried(ctx, write, read, outcome) {
  if (outcome.kind !== 'done' && outcome.kind !== 'refused') return;
  if (write === 'update') addUnique(ctx.state.updateTried, `${read.head}/${read.baseTip}`);
  if (write === 'arm') addUnique(ctx.state.armTried, read.head);
  if (write === 'reviewer') ctx.state.reviewerTried = true;
}

/** `care-<n>-unmark` before the question about auto-merge. */
function* unmarkRound(ctx, n) {
  const { s } = ctx;
  yield* step(`care-${n}-unmark`, async (io) => {
    await unmarkWaitMark(io, s.runId, `care-${n}`);
    return { unmarked: true };
  });
}

function* autoOffRefused(ctx, n, reason) {
  const { s } = ctx;
  yield* unmarkRound(ctx, n);
  const q = ++s.ask;
  yield* pauseNotice(
    s,
    `auto-merge-${q}`,
    'an answer whether to go on',
    `Auto-merge of ${s.facts.launchKey} could not be turned off: ${reason}`,
  );
  const a = yield* ask({
    name: `ask-${q}`,
    title: `Auto-merge of ${s.facts.launchKey} could not be turned off`,
    choices: [GO_ON_AUTO, STOP_AUTO],
    data: { pullRequest: ctx.pr.url, reason },
  });
  if (a?.choice === GO_ON_AUTO) return null;
  const code = a?.choice === STOP_AUTO ? 'owner-stop' : 'question-withdrawn';
  return yield* stopRun(s.runId, `auto-merge is still on: ${reason}`, code);
}

function* holdWriteWait(ctx, n) {
  yield* wait({
    name: `care-${n}-hold`,
    channel: holdChannel(ctx.s.runId),
    timeout: HOLD_TIMEOUT,
    waiting: { kind: 'hold' },
  });
}

function* remainingOutcome(ctx, n, outcome) {
  if (outcome.kind === 'hold') {
    yield* holdWriteWait(ctx, n);
    return null;
  }
  if (outcome.kind === 'taken-over') return yield* stopRun(ctx.s.runId, TAKEN_OVER, 'takeover');
  if (outcome.kind === 'fail') return yield* stopRun(ctx.s.runId, outcome.reason, 'guard');
  return yield* settle(ctx.s, outcome.url, outcome.number, null);
}

function* finishWrite(ctx, n, read, write, outcome) {
  noteDone(ctx, write, read, outcome);
  recordTried(ctx, write, read, outcome);
  if (outcome.kind === 'done' || outcome.kind === 'changed') return null;
  if (outcome.kind === 'refused') return write === 'auto-off' ? yield* autoOffRefused(ctx, n, outcome.reason) : null;
  return yield* remainingOutcome(ctx, n, outcome);
}

function* careWriteRound(ctx, n, read, write) {
  const outcome = yield* step(`care-${n}-${write}`, (io) =>
    careWrite(ctx.s.deps, io, {
      write,
      facts: ctx.s.facts,
      done: [...ctx.s.done],
      runId: ctx.s.runId,
      seen: seenOf(ctx.s),
      read,
    }),
  );
  return yield* finishWrite(ctx, n, read, write, outcome);
}

function* careChecks(ctx, n, read, waitKind) {
  const { s, pr, state } = ctx;
  if (waitKind === 'engine') {
    const standing = yield* prWait({
      name: `care-${n}-checks`,
      project: s.facts.project,
      url: pr.url,
      until: 'checks',
      timeout: CARE_CHECKS_TIMEOUT,
    });
    if (standing !== null) state.earlyChecks = read.head;
    return null;
  }
  if (waitKind === 'short') state.shortWaits[read.head] = (state.shortWaits[read.head] ?? 0) + 1;
  yield* wait({
    name: `care-${n}-wait`,
    channel: `${s.runId}/care`,
    timeout: waitKind === 'short' ? CARE_WAIT : CARE_LONG,
  });
  return null;
}

function* careNotice(ctx, n, i, item) {
  const { s, state } = ctx;
  const facts = s.facts;
  const reason = `care-case-${state.notified.length + 1}`;
  const r = yield* step(`care-${n}-notice-${i}`, async (io) => {
    if (!(await boardOurs(s.deps, facts))) return { sent: 'not ours' };
    try {
      const sent = await notify(s.deps, io.store, s.input.board, s.runId, reason, {
        repo: facts.repo,
        issue: String(facts.issue),
        attempt: String(facts.attempt),
        need: 'attention to a care case that is still open',
        textQuoted: `${item.key}\n${item.text}`,
      });
      return { sent };
    } catch {
      return { sent: 'failed' };
    }
  });
  if (r.sent !== 'not ours') addUnique(state.notified, item.key);
}

function* careWait(ctx, n, read, action) {
  const { s } = ctx;
  for (let i = 0; i < action.notify.length; i++) {
    yield* careNotice(ctx, n, i + 1, action.notify[i]);
  }
  const upd = ctx.updateWait;
  const usingUpdate = upd !== null && upd.head === read.head && upd.count < MAX_UPDATE_WAITS;
  if (usingUpdate) upd.count += 1;
  const timeout = usingUpdate || action.short ? CARE_WAIT : CARE_LONG;
  yield* wait({ name: `care-${n}-wait`, channel: `${s.runId}/care`, timeout });
  return null;
}

function* careTurnDone(ctx, n, read, cases) {
  const { s, state } = ctx;
  const ended = yield* step(`care-${n}-turn-end`, async () => s.deps.now().toISOString());
  state.lastTurnEnded = ended;
  for (const c of cases) state.handled[c.key] = (state.handled[c.key] ?? 0) + 1;
  state.shortWaits = {};
  if (read.autoMerge) ctx.autoMergeTurn = { head: read.head, round: n + 1 };
  return null;
}

function* careTurnRound(ctx, n, read, cases) {
  const { s } = ctx;
  s.turn += 1;
  const reasons = cases.map((c) => `- ${c.kind} \`${c.key}\` ${c.text}`).join('\n');
  const g = yield* guardTurn(
    s,
    { brief: 'care', head: read.head, pullRequest: read.url, reasons },
    { clearWait: `care-${n}`, fixedModel: s.confirmed ?? s.launchModel ?? undefined },
  );
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind === 'taken-over') return yield* stopRun(s.runId, TAKEN_OVER, 'takeover');
  if (g.kind !== 'turn') return yield* stopRun(s.runId, guardStop(g), 'guard');
  const out = yield* agent({
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    thread: s.thread,
    timeout: TURN_TIMEOUT,
  });
  const result = yield* turnResult(s, 'care', out);
  if (isEnd(result)) return result;
  const done = yield* routeResult(s, 'care', result);
  if ('outcome' in done) return done;
  return yield* careTurnDone(ctx, n, read, cases);
}

function* careOpenAction(ctx, n, read, action) {
  switch (action.kind) {
    case 'auto-off':
    case 'update':
    case 'arm':
    case 'reviewer':
      return yield* careWriteRound(ctx, n, read, action.kind);
    case 'turn':
      return yield* careTurnRound(ctx, n, read, action.cases);
    case 'checks':
      return yield* careChecks(ctx, n, read, action.wait);
    case 'wait':
      return yield* careWait(ctx, n, read, action);
  }
}

function* careAction(ctx, n, read, action) {
  if (action.kind === 'merged') return yield* settled(ctx.s, ctx.pr.url);
  if (action.kind === 'closed') return yield* stopRun(ctx.s.runId, CLOSED_UNMERGED, 'pr-closed');
  if (read.state !== 'open') return yield* stopRun(ctx.s.runId, CLOSED_UNMERGED, 'pr-closed');
  return yield* careOpenAction(ctx, n, read, action);
}

/** The care loop: rounds of a fresh read, a pure decision, one action and its wait, until the run ends. */
export function* careLoop(s, pr, head) {
  const ctx = {
    s,
    pr,
    head,
    state: newCareState(),
    updateWait: null,
    autoMergeTurn: null,
  };
  for (let n = 1; ; n++) {
    const round = yield* careRoundStep(ctx, n);
    applyRead(ctx, n, round.read);
    const ended = yield* careAction(ctx, n, round.read, round.action);
    if (ended !== null) return ended;
  }
}
