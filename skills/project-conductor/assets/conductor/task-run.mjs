// Generated from src/conductor/task-run.mts by scripts/build.mts. Do not edit.
import { checkPlanDone, issueState, mergedIdentity, VIEW_FIELDS, viewPullRequest } from './lib/advance.mjs';
import { factsOp, judgeLook, ownedOp, readLook, turnGuard } from './lib/claim.mjs';
import { agent, ask, named, owned, prWait, sleep, step, stopRun, wait } from './lib/ops.mjs';
import { findPullRequest } from './lib/pr.mjs';
import { validateResult } from './lib/result.mjs';
import { runNaming } from './lib/run-key.mjs';
import { threadShow } from './lib/server.mjs';
import { afterSwitcher, confirmSwitch, isIdle, switchGuard, switchId } from './lib/switch.mjs';

const CLAIM_WRITES = [
  ['claim-assign', 'assign'],
  ['claim-status', 'status'],
  ['claim-attempt', 'attempt'],
  ['claim-phase', 'phase'],
  ['claim-branch', 'branch'],
];
const TURN_TIMEOUT = '12 hours';
const CHECKS_TIMEOUT = '2 hours';
const CHANNEL_TIMEOUT = '24 hours';
const GO_ON = 'go on waiting';
const NO_REASON = 'no reason given';
const SWITCH_TIMEOUT = '45 minutes';
const MAX_SWITCHES = 3;
const IDLE_LOOKS = 30;

const isEnd = (r) => 'outcome' in r;
const turnEnded = (o) => o.outcome === 'completed' || o.outcome === 'stopped';

function newState(input, runId, deps) {
  return {
    input,
    runId,
    deps,
    facts: null,
    done: [],
    turn: 0,
    guards: {},
    ask: 0,
    switches: 0,
    switchDetail: null,
    thread: null,
    threadId: null,
    confirmed: null,
    cutoff: null,
    acked: [],
  };
}

/** One owned transition: a write or a skip makes it done; anything else stops the run. */
function* transition(s, name, t, value) {
  const r = yield* owned(ownedOp(name, t, s.facts, [...s.done], s.deps, value, s.input));
  if (r.action !== 'write' && r.action !== 'skip') return yield* stopRun(r.detail);
  s.done.push(value === undefined ? { t } : { t, value });
  return null;
}

/** The run's name, the look, the facts and the five claim writes; true once the task is claimed. */
function* lookAndClaim(s) {
  const { input, deps } = s;
  yield* named(runNaming(input));
  const look = yield* step('look', async () => judgeLook(await readLook(deps, input), input));
  if (!look.ok) return yield* stopRun(look.reason);
  s.facts = look.facts;
  const recorded = yield* owned(factsOp(look.facts));
  if (recorded.action !== 'write' && recorded.action !== 'skip') return yield* stopRun(recorded.detail);
  for (const [name, t] of CLAIM_WRITES) {
    const ended = yield* transition(s, name, t);
    if (ended !== null) return ended;
  }
  return true;
}

function briefBase(s) {
  const f = s.facts;
  return {
    repo: f.repo,
    issue: f.issue,
    attempt: f.attempt,
    branch: f.branch,
    boardUrl: s.input.board,
    runId: s.runId,
    turn: s.turn,
  };
}

/** `guard-<t>-<g>`: the turn's guard, model and brief from one read. */
function* guardTurn(s, spec) {
  const t = s.turn;
  const g = (s.guards[t] ?? 0) + 1;
  s.guards[t] = g;
  const base = briefBase(s);
  const facts = s.facts;
  const done = [...s.done];
  return yield* step(`guard-${t}-${g}`, () => turnGuard(s.deps, facts, done, base, spec));
}

function guardStop(g) {
  return g.kind === 'fail' ? g.reason : `the turn guard answered ${g.kind}`;
}

/** The plan turn: a new thread in a worktree on the task branch, with the plan model. */
function planTurnOp(s, g) {
  const { branch, project, launchKey } = s.facts;
  return {
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    project,
    model: g.model.engine,
    workspace: { type: 'worktree', baseRef: `origin/${branch}`, startFromOrigin: true, branch },
    title: launchKey,
    timeout: TURN_TIMEOUT,
  };
}

/** The reason of a `stopped` result, decided before validation, so an empty reason still stops. */
function stoppedReason(out) {
  const v = out.value;
  if (out.outcome !== 'done' || typeof v !== 'object' || v === null || v.kind !== 'stopped') return null;
  return typeof v.reason === 'string' && v.reason !== '' ? v.reason : NO_REASON;
}

/** `settled-<t>` (or `name`): the merged pull request's identity, then the issue's state; the run ends. */
function* settle(s, url, number, head, name = `settled-${s.turn}`) {
  const { deps } = s;
  const facts = s.facts;
  const r = yield* step(name, async () => {
    const view = await viewPullRequest(deps.gh, url, VIEW_FIELDS);
    const reason = mergedIdentity(view, facts, head, number);
    return reason === null ? { ok: true, issueState: await issueState(deps.gh, facts) } : { ok: false, reason };
  });
  if (!r.ok) return yield* stopRun(r.reason);
  return { outcome: 'completed', issueState: r.issueState, pullRequest: url };
}

/** A later turn's outcome as a result: a stop, a failure or an invalid value ends the run. */
function* turnResult(s, phase, out) {
  const stopped = stoppedReason(out);
  if (stopped !== null) return { kind: 'stopped', reason: stopped };
  const at = ` (thread ${s.threadId})`;
  if (out.outcome === 'failed') return yield* stopRun(`the ${phase} turn failed: ${out.reason ?? NO_REASON}${at}`);
  const result = validateResult(out.value, phase);
  return result.ok ? result.value : yield* stopRun(`${result.reason}${at}`);
}

/** `guard-<t>-<g>`, then turn `t` in the run's thread: its raw outcome, or the guard's end (merged settles). */
function* guardedTurn(s, spec) {
  s.turn += 1;
  const g = yield* guardTurn(s, spec);
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
  if (g.kind !== 'turn') return yield* stopRun(guardStop(g));
  return yield* agent({
    name: `turn-${s.turn}`,
    kind: 'task',
    brief: g.brief,
    thread: s.thread,
    timeout: TURN_TIMEOUT,
  });
}

/** The next turn and its validated result, or the end of the run. */
function* nextTurn(s, phase, spec) {
  const out = yield* guardedTurn(s, spec);
  return turnEnded(out) ? out : yield* turnResult(s, phase, out);
}

/** `ask-<q>`: the owner's answer gives an answer turn; a takeover one record-only turn, then the stop. */
function* questionRoute(s, phase, q) {
  const a = yield* ask({
    name: `ask-${++s.ask}`,
    title: `Question from ${s.facts.launchKey}`,
    choices: [{ value: 'answer', requireReason: true }, 'take over'],
    data: { question: q.text, parked: q.parked ?? null },
  });
  if (a === null || (a.choice !== 'answer' && a.choice !== 'take over')) return yield* stopRun('question not answered');
  const takeover = a.choice === 'take over';
  const answer = { question: q.text, answer: a.reason ?? '', answeredBy: a.answeredBy ?? '', takeover };
  const spec = { brief: 'answer', phase, ...answer };
  if (!takeover) return yield* nextTurn(s, phase, spec);
  const out = yield* guardedTurn(s, spec);
  return turnEnded(out) ? out : yield* stopRun('taken over by the owner');
}

/** `ask-<q>` after a wait timed out: true when the owner chose to go on waiting. */
function* goOnWaiting(s, w) {
  const a = yield* ask({
    name: `ask-${++s.ask}`,
    title: `The wait of ${s.facts.launchKey} timed out`,
    choices: [GO_ON, 'stop'],
    data: { waitingFor: w.for, turn: s.turn },
  });
  return a?.choice === GO_ON;
}

const notRenewed = (w) => `the wait for ${w.for} timed out and was not renewed`;

/** `wait-<t>-<r>` on the turn's channel, renewed only by the owner; a signal gives a continue turn. */
function* waitRoute(s, phase, w) {
  const t = s.turn;
  for (let r = 1; ; r++) {
    const signal = yield* wait(`wait-${t}-${r}`, `${s.runId}/turn-${t}`, CHANNEL_TIMEOUT);
    if (signal !== null) return yield* nextTurn(s, phase, { brief: 'continue', phase, waitedFor: w.for });
    if (!(yield* goOnWaiting(s, w))) return yield* stopRun(notRenewed(w));
  }
}

/** `pr-find-<t>-<r>`: the one open pull request of the task, or the end of the run. */
function* findOpenPr(s, r) {
  const facts = s.facts;
  const gh = s.deps.gh;
  const found = yield* step(`pr-find-${s.turn}-${r}`, () => findPullRequest(gh, facts));
  if (found.kind === 'none') return yield* stopRun(`no pull request of ${facts.branch} closes issue ${facts.issue}`);
  if (found.kind === 'many') {
    return yield* stopRun(`${found.count} pull requests of ${facts.branch} close issue ${facts.issue}`);
  }
  if (found.pr.state === 'MERGED') return yield* settle(s, found.pr.url, found.pr.number, null);
  if (found.pr.state === 'CLOSED') return yield* stopRun('the pull request was closed without merging');
  return found.pr;
}

/** The lookup and `turn-checks-<t>-<r>`, renewed only by the owner; settled checks give a continue turn. */
function* checksRoute(s, phase, w) {
  for (let r = 1; ; r++) {
    const pr = yield* findOpenPr(s, r);
    if ('outcome' in pr) return pr;
    const standing = yield* prWait({
      name: `turn-checks-${s.turn}-${r}`,
      project: s.facts.project,
      url: pr.url,
      until: 'checks',
      timeout: CHECKS_TIMEOUT,
    });
    if (standing?.state === 'merged') return yield* settle(s, pr.url, pr.number, null);
    if (standing?.state === 'closed') return yield* stopRun('the pull request was closed without merging');
    if (standing !== null) return yield* nextTurn(s, phase, { brief: 'continue', phase, waitedFor: w.for });
    if (!(yield* goOnWaiting(s, w))) return yield* stopRun(notRenewed(w));
  }
}

/** Routes results until a `done` comes back or the run ends. */
function* routeResult(s, phase, result) {
  let current = result;
  for (;;) {
    if (current.kind === 'done') return current;
    if (current.kind === 'stopped') return yield* stopRun(`${current.reason} (thread ${s.threadId})`);
    let next;
    if (current.kind === 'question') next = yield* questionRoute(s, phase, current);
    else if (current.for === 'checks') next = yield* checksRoute(s, phase, current);
    else next = yield* waitRoute(s, phase, current);
    if (isEnd(next)) return next;
    current = next;
  }
}

/** `idle-<k>-<i>` up to 30 looks, a minute apart: true once the thread is idle. */
function* idleWait(s, k) {
  const { t3 } = s.deps;
  const threadId = s.threadId;
  for (let i = 1; i <= IDLE_LOOKS; i++) {
    if (yield* step(`idle-${k}-${i}`, async () => isIdle(await threadShow(t3, threadId)))) return true;
    yield* sleep(`idle-sleep-${k}-${i}`, '1 minute');
  }
  return false;
}

/** The switcher's own detail, or the agent's failure reason; null when empty. */
function switcherDetail(out) {
  const v = out.value;
  const detail = out.outcome === 'failed' ? out.reason : typeof v?.detail === 'string' ? v.detail : undefined;
  return detail === undefined || detail === '' ? null : detail;
}

/** `switch-<k>`: the switcher on the switch model, in the project folder. */
function* switcher(s, k, g) {
  const { project, launchKey } = s.facts;
  return yield* agent({
    name: `switch-${k}`,
    kind: 'switch',
    brief: g.brief,
    project,
    workspace: { type: 'root' },
    model: g.switcher.engine,
    title: `${launchKey} switch ${k}`,
    timeout: SWITCH_TIMEOUT,
  });
}

/** `confirm-<k>`: the switcher's result, the idle end and the thread's newest messages. */
function* confirm(s, k, r, idleEnded, g) {
  const { deps, runId } = s;
  const threadId = s.threadId;
  return yield* step(`confirm-${k}`, async () =>
    confirmSwitch(r, idleEnded, await threadShow(deps.t3, threadId, 4), g.impl, switchId(runId, k)),
  );
}

/** Switch attempt `k`: its guard, the switcher, the idle looks when its turn did not end, then the confirmation. */
function* switchAttempt(s, k) {
  const { deps, runId } = s;
  const facts = s.facts;
  const threadId = s.threadId;
  const done = [...s.done];
  const g = yield* step(`guard-switch-${k}`, () => switchGuard(deps, facts, done, k, threadId, runId));
  if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null, 'settled');
  if (g.kind !== 'ready') return yield* stopRun(g.reason);
  const out = yield* switcher(s, k, g);
  const route = afterSwitcher(out);
  const failed = { failed: switcherDetail(out) };
  if (route === 'retry') return failed;
  const idleEnded = route === 'idle-check';
  if (idleEnded && !(yield* idleWait(s, k))) return failed;
  const c = yield* confirm(s, k, out.value, idleEnded, g);
  if (!c.ok) return { failed: c.detail === '' ? null : c.detail };
  s.confirmed = g.impl;
  return true;
}

/** Switch attempts until one is confirmed, at most 3 over the whole run; then the stop. */
function* switchModel(s) {
  while (s.switches < MAX_SWITCHES) {
    const r = yield* switchAttempt(s, ++s.switches);
    if (r === true || 'outcome' in r) return r;
    s.switchDetail = r.failed;
  }
  return yield* stopRun(`the switch did not succeed: ${s.switchDetail ?? 'no detail'}`);
}

/** `guard-<t>-<g>` of the apply turn until it gives the turn; a reswitch switches again first. */
function* applyGuarded(s, change, head) {
  for (;;) {
    const first = s.guards[s.turn] === undefined;
    const g = yield* guardTurn(s, { brief: 'apply', head, change, confirmed: s.confirmed, first });
    if ((g.kind === 'turn' || g.kind === 'reswitch') && s.cutoff === null) s.cutoff = g.cutoff;
    if (g.kind === 'merged') return yield* settle(s, g.url, g.number, null);
    if (g.kind === 'fail') return yield* stopRun(g.reason);
    if (g.kind === 'turn') {
      return yield* agent({
        name: `turn-${s.turn}`,
        kind: 'task',
        brief: g.brief,
        thread: s.thread,
        timeout: TURN_TIMEOUT,
      });
    }
    const switched = yield* switchModel(s);
    if (switched !== true) return switched;
  }
}

/** The switch, `phase-implement`, the apply turn and the routes of its results. */
function* applyTurn(s, check, head) {
  const switched = yield* switchModel(s);
  if (switched !== true) return switched;
  if (!s.done.some((d) => d.t === 'phase-implement')) {
    const ended = yield* transition(s, 'phase-implement', 'phase-implement');
    if (ended !== null) return ended;
  }
  s.turn += 1;
  const out = yield* applyGuarded(s, check.change, head);
  if (turnEnded(out)) return out;
  const result = yield* turnResult(s, 'implement', out);
  if (isEnd(result)) return result;
  const done = yield* routeResult(s, 'implement', result);
  if ('outcome' in done) return done;
  return yield* stopRun('not yet built: care');
}

/** The plan turn's routes, then `check-<t>` on its `done`. */
function* planRoutes(s, result) {
  const done = yield* routeResult(s, 'plan', result);
  if ('outcome' in done) return done;
  const { deps } = s;
  const facts = s.facts;
  const threadId = s.threadId;
  const transitions = [...s.done];
  const head = done.head;
  const check = yield* step(`check-${s.turn}`, () => checkPlanDone(deps, facts, transitions, threadId, head));
  if (!check.ok) return yield* stopRun(check.reason);
  return yield* applyTurn(s, check, head);
}

/** After the plan turn: a stop, the Run thread, then the failure, the invalid result or the route. */
function* afterPlanTurn(s, out) {
  const id = out.threadId;
  const failure = `the plan turn failed: ${out.reason ?? NO_REASON}`;
  const stopped = stoppedReason(out);
  if (stopped !== null) return yield* stopRun(`${stopped} (thread ${id ?? 'unknown'})`);
  if (id === undefined) return yield* stopRun(failure);
  s.thread = out.thread;
  s.threadId = id;
  const ended = yield* transition(s, 'run-thread', 'run-thread', id);
  if (ended !== null) return ended;
  if (out.outcome === 'failed') return yield* stopRun(`${failure} (thread ${id})`);
  const result = validateResult(out.value, 'plan');
  if (!result.ok) return yield* stopRun(`${result.reason} (thread ${id})`);
  return yield* planRoutes(s, result.value);
}

/** `guard-1-1`, the plan turn `turn-1`, and what follows it. */
function* planTurn(s) {
  s.turn = 1;
  const g = yield* guardTurn(s, { brief: 'start' });
  if (g.kind !== 'turn') return yield* stopRun(guardStop(g));
  const out = yield* agent(planTurnOp(s, g));
  return yield* afterPlanTurn(s, out);
}

/** The task run: look, claim, the plan turn, the Run thread and the routes of its results. */
export function* taskRun(input, runId, deps) {
  const s = newState(input, runId, deps);
  const claimed = yield* lookAndClaim(s);
  if (claimed !== true) return claimed;
  return yield* planTurn(s);
}
