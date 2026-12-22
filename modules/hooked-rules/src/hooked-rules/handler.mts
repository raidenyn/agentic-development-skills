// The hooked-rules handler (design D2–D5): delivers rule texts at a skill, a `/<skill>` prompt or
// a successful command, denies a gated command once, denies every edit of a protected path without
// state, and keeps one ledger per agent context. It also
// keeps the session file, shared by the session's agent contexts, that records the apply flag and the
// change names the turn end reads. Outside an applying `requires` gate any failure passes the host's
// call with the manual text (design D6); a gate arms fail-closed, resolves its proofs in parallel
// under a cutoff 1.5 s before its deadline, and declares a 20 s `tool.before` budget.
import {
  blockText,
  CONDUCTOR_LINE,
  decide,
  protectedDenial,
  requiredRules,
  requiresDenial,
  stopText,
  PROOF_RESERVE_MS,
} from './lib/deliver.mts';
import { shellChildRole } from './lib/children.mts';
import { applyFinished, childAfter, childBefore, childClose, childUndo } from './lib/children-state.mts';
import { foregroundDeny } from './lib/foreground.mts';
import { HEAD_REVIEW } from './lib/head-review.mts';
import { proofRunner, resolveHeadReview } from './lib/head-review-proof.mts';
import { bump, holdLock, readLedgerState, withLedger } from './lib/ledger.mts';
import { ownerMatches, readRunMarkWithId, readRunOwner, writeRunOwner } from './lib/run-mark.mts';
import { loadRules, ruleOptions, ruleText, shippedNames } from './lib/rules.mts';
import { readSession, recordSession, SESSION_LOST, sessionDir, withSession, writeSession } from './lib/session.mts';
import { changeRoots, finalizePending } from './lib/stops.mts';
import { CONDUCTOR_PHASE_OPEN, stopsConfig } from './lib/stops-config.mts';
import type { Decision, DecisionResult, Ledger } from './lib/deliver.types.mts';
import type {
  EventPayload,
  Handler,
  HandlerContext,
  HandlerResult,
  WorkerContext,
} from '../../../hook-runtime/api/lib/handler.types.mts';
import type { Clock } from './lib/clock.types.mts';
import type { Runner } from './lib/head-review.types.mts';
import type { LedgerOperation, LedgerOptions } from './lib/ledger.types.mts';
import type { MarkRead, RunOwner } from './lib/run-mark.types.mts';
import type { Rule, RuleIssue, RuleLoad, RuleOptions } from './lib/rules.types.mts';
import type { SessionOperation, SessionState, StopRecord, UseSession } from './lib/session.types.mts';
import type { ConductorInput, Env, LoadRules, StopBlock, StopPart } from './handler.types.mts';

type Ctx = HandlerContext & Partial<Pick<WorkerContext, 'lock' | 'spawn'>> & { stateDir: string };

const EVENTS: Handler['events'] = ['tool.before', 'tool.after', 'prompt', 'turn.end', 'compact', 'session.start'];
const MANUAL = 'Read the hooked rules listed in AGENTS.md (.agents/hooked-rules/) by hand at the moments they name.';
const LOST = 'the ledger lock could not be won in time';
const CONFIG = '.agents/harness.json';
// The tool's own folder, whose `rules/` holds its shipped rules in `dist/` and in the installed copy.
const TOOL_DIR = import.meta.dirname;
// The finalize predicate's name, the newest record kept in each stop list, and the release's own
// window from the moment it is called.
const FINALIZE_PENDING = 'superspec-finalize-pending';
const STOP_CAP = 40;
const RELEASE_MS = 1000;

const issueKey = (issue: RuleIssue) => `${issue.path}: ${issue.message}`;
// The handler's time seam: the factory's clock, else the real functions read per call.
const realClock = (): Clock => ({ now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout });
const clockOf = (env: Env): Clock => env.clock ?? realClock();
const nowOf = (env: Env): number => (env.clock?.now ?? Date.now)();
const expired = (env: Env, ctx: Ctx) => ctx.signal.aborted || nowOf(env) >= ctx.deadline;
const isRoot = (ctx: Ctx) => (ctx.agentId ?? 'main') === 'main';
// The Git-common session directory, shared by every agent context of the session in this repository's
// worktrees; it is read from the filesystem, so the handler never runs git.
const sessionOf = (ctx: Ctx) => sessionDir({ repoRoot: ctx.repoRoot, host: ctx.host, sessionId: ctx.sessionId });

// A stop record's phase: the change name, the newest apply iteration and the verify state. The NUL
// separates the fields, so no name and number pair can spell another pair.
const phaseKey = (change: string, iteration: number, verify: StopRecord['verify']): string =>
  `${change}\0${iteration}\0${verify}`;

// A stop record id that is unique within and across dispatches; the release removes by exactly this.
let stopCounter = 0;
const newStopId = (): string =>
  `${process.pid}-${Date.now().toString(36)}-${stopCounter++}-${Math.random().toString(36).slice(2)}`;

const errText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Resolve each distinct proof name once, in parallel, racing every call against one timer at the
 * deadline's proof reserve (design D3). A proof still pending at the cutoff becomes
 * `<name>: proof timed out`, and a rejected or synchronously throwing call becomes `<name>: <error>`.
 * Both handlers are attached before the race, so a proof that settles after the cutoff can never
 * reject unhandled; the timer is cleared once every race has settled.
 */
async function resolveProofs(names: string[], ctx: Ctx, clock: Clock): Promise<Map<string, string | null>> {
  if (names.length === 0) return new Map();
  let timer: unknown;
  const cutoff = new Promise<null>((resolve) => {
    timer = clock.setTimer(() => resolve(null), Math.max(0, ctx.deadline - PROOF_RESERVE_MS - clock.now()));
  });
  try {
    const entries = await Promise.all(
      names.map(async (name) => {
        // `Promise.resolve().then` catches a proof that throws synchronously; the rejection handler
        // below makes a late rejection a value instead of an unhandled rejection.
        const proof = Promise.resolve()
          .then(() => ctx.proof(name))
          .then(
            (value) => value ?? null,
            (error) => `${name}: ${errText(error)}`,
          );
        const value = await Promise.race([proof, cutoff.then(() => `${name}: proof timed out`)]);
        return [name, value] as const;
      }),
    );
    return new Map(entries);
  } finally {
    clock.clearTimer(timer);
  }
}

// Every proof the applying rules name: the runtime ones through `resolveProofs`, and the reserved
// `head-review` by the built-in check in parallel, so `ctx.proof('head-review')` is never called.
async function resolveAll(
  env: Env,
  applied: Rule[],
  names: string[],
  command: string,
  ctx: Ctx,
): Promise<Map<string, string | null>> {
  const builtIn = names.includes(HEAD_REVIEW);
  const [proofs, headReview] = await Promise.all([
    resolveProofs(
      names.filter((name) => name !== HEAD_REVIEW),
      ctx,
      clockOf(env),
    ),
    builtIn ? resolveHeadReview(applied, command, ctx, proofRunner(env.runner, ctx, env.clock), clockOf(env)) : null,
  ]);
  if (builtIn) proofs.set(HEAD_REVIEW, headReview);
  return proofs;
}

// A folder that cannot be read at all is not an invalid rule among valid siblings: it rejects, so the
// runtime emits its fail-open notice with this handler's manual. Individual file errors stay in the
// load result, so valid siblings keep delivering and the startup report names each bad file.
function loadChecked(load: LoadRules, ctx: Ctx, options: RuleOptions): RuleLoad {
  const result = load(ctx.repoRoot, options);
  const failed = result.errors.find((issue) => issue.directory);
  if (failed) throw new Error(`${failed.path} ${failed.message}`);
  return result;
}

// The session-start report of the issues this context has not been told about yet: invalid rule
// files and an invalid config section, each keyed by its path so it is reported once.
function reportText(errors: RuleIssue[]): string {
  const what = errors.length === 1 ? '1 issue' : `${errors.length} issues`;
  const fix = errors.length === 1 ? 'it' : 'them';
  const lines = errors.map((issue) => `- ${issueKey(issue)}`).join('\n');
  return `hooked-rules: ${what} found; fix ${fix} so the rules deliver again:\n\n${lines}\n\n${MANUAL}`;
}

const resultOf = (value: DecisionResult): HandlerResult | null => {
  if (value === null) return null;
  return 'deny' in value ? { deny: value.deny } : { context: value.context };
};

/**
 * A moment or a gate: decide on the ledger under its lock, then record what the call decided, and
 * keep the session-wide facts (the apply flag and the change names) that the turn end reads. The
 * deadline and abort check sits right before the write, so a result the runtime drops is not
 * recorded as delivered. A match or persistence failure rejects, so the runtime shows the manual
 * notice and the host's call still passes. Most shell events match no rule: an unlocked read of both
 * files proves that and skips both locks, so a sibling shell call cannot contend for either. A gate
 * passes the rules it matched and the proofs it resolved, so nothing is reloaded between the arming
 * and the decision.
 */
async function deliver(
  env: Env,
  stateDir: string,
  event: EventPayload,
  ctx: Ctx,
  options: RuleOptions,
  rules?: Rule[],
  proofs?: ReadonlyMap<string, string | null>,
): Promise<HandlerResult | null> {
  const check = (ledger: Ledger): Decision =>
    decide(rules ?? loadChecked(env.load, ctx, options).rules, ledger, event, proofs);
  const operation: LedgerOperation<DecisionResult> = (ledger, locked) =>
    decideLocked(check(ledger), ledger, env, ctx, locked);
  const ledgerOptions: LedgerOptions = {
    live: () => !expired(env, ctx),
    lock: ctx.lock,
    clock: env.clock,
    hooks: env.ledgerHooks,
    skip: (ledger: Ledger, corrupt: boolean) => skipDecision(check, env, ctx, ledger, corrupt),
  };

  // Only an intact file can prove that nothing changes: a broken one is repaired under its lock.
  const session = sessionOf(ctx);
  const ledgerPeek = readLedgerState(stateDir);
  const sessionPeek = readSession(session);
  const decision = check(ledgerPeek.ledger);
  const recorded = recordSession(sessionPeek.state, event);
  const ledgerChanges = ledgerPeek.corrupt || decision.ledger !== ledgerPeek.ledger;
  const sessionChanges = sessionPeek.corrupt || recorded !== sessionPeek.state;
  if (!sessionChanges && !ledgerChanges) return resultOf(decision.result);
  if (expired(env, ctx)) return null;
  // The session holds the facts that cannot be recovered, and a ledger write lost after it only
  // delivers again, so the session is written first. The lock order is therefore session, then
  // ledger, the only order any path takes, so it cannot deadlock with a turn end that takes only the
  // session lock. An event that changes only the ledger keeps the ledger's own lost-lock behaviour.
  if (!sessionChanges) return resultOf(await withLedger<DecisionResult>(stateDir, operation, ledgerOptions));
  return writeSessionThenLedger(env, session, stateDir, event, ctx, operation, ledgerOptions);
}

// The decision a lock run records, and the ledger to write: a lost lock must not swallow a gate, and
// an expired event records nothing.
function decideLocked(
  decision: Decision,
  ledger: Ledger,
  env: Env,
  ctx: Ctx,
  locked: boolean,
): { ledger: Ledger; value: DecisionResult } | null {
  if (!locked) {
    // A lost lock must not swallow a gate: the runtime's failure notice names the manual. A
    // moment still returns its context, which costs at most a second delivery in that event.
    if (decision.result !== null && 'deny' in decision.result) throw new Error(LOST);
    if (expired(env, ctx)) return null;
    return { ledger, value: decision.result };
  }
  if (expired(env, ctx)) return null;
  return { ledger: decision.ledger, value: decision.result };
}

// The unlocked peek: only an intact ledger that no event would change skips the lock.
function skipDecision(
  check: (ledger: Ledger) => Decision,
  env: Env,
  ctx: Ctx,
  ledger: Ledger,
  corrupt: boolean,
): boolean {
  if (expired(env, ctx)) return true;
  if (corrupt) return false;
  const decision = check(ledger);
  return decision.result === null && decision.ledger === ledger;
}

// The session write, then the ledger under the same liveness, in the session-then-ledger order.
async function writeSessionThenLedger(
  env: Env,
  session: string,
  stateDir: string,
  event: EventPayload,
  ctx: Ctx,
  operation: LedgerOperation<DecisionResult>,
  ledgerOptions: LedgerOptions,
): Promise<HandlerResult | null> {
  const held = await holdLock(session, { live: () => !expired(env, ctx), lock: ctx.lock, clock: env.clock });
  try {
    // Nothing is written under a lost session lock, so the runtime shows the manual notice and both
    // files are left as they were: the rule stays undelivered and delivers at the next matching event.
    if (!held.locked) throw new Error(SESSION_LOST);
    // Recomputed under the lock: the unlocked result only decided that a lock was needed, so two
    // parallel `openspec --change` calls never lose a name and a parallel arming is not lost.
    const current = readSession(session);
    const next = recordSession(current.state, event);
    // Ownership and then liveness are the last reads before the write: a lock another dispatch took
    // over rejects here, and an event that expired during the lock or the recomputation writes
    // nothing. Liveness is last so a slow ownership read cannot let an expired event write.
    if (!held.owned()) throw new Error(SESSION_LOST);
    if (expired(env, ctx)) return null;
    if (current.corrupt || next !== current.state) writeSession(session, next);
    return resultOf(await withLedger<DecisionResult>(stateDir, operation, ledgerOptions));
  } finally {
    await held.release();
  }
}

// A `requires` gate (design D2–D4) on a shell command: the applying rules and their proofs resolve
// before the ledger lock, the handler arms fail-closed first, and the whole delivery is wrapped so a
// failure after the gate matched cannot pass the command. The step-1 rules and the proof map go into
// every decision, so a rule edited between two loads cannot drop the denial.
async function gatedCommand(
  env: Env,
  stateDir: string,
  event: EventPayload,
  ctx: Ctx,
  options: RuleOptions,
): Promise<HandlerResult | null> {
  const rules = loadChecked(env.load, ctx, options).rules;
  const command = typeof event.command === 'string' ? event.command : '';
  const applied = requiredRules(rules, command);
  if (applied.length === 0) return deliver(env, stateDir, event, ctx, options);
  const names = [...new Set(applied.flatMap((rule) => rule.requires))];
  // This text is not capped: it is the last thing the agent reads if the handler dies before it
  // returns, and it names every rule the command would have checked.
  const texts = applied.map((rule) => ruleText(rule.body)).join('\n\n');
  ctx.failClosed?.(`${texts}\n\nhooked-rules could not check ${names.join(', ')}; retry the command`);
  const proofs = await resolveAll(env, applied, names, command, ctx);
  const denial = requiresDenial(applied, proofs);
  try {
    const result = await deliver(env, stateDir, event, ctx, options, rules, proofs);
    if (result !== null && 'deny' in result) return result;
    return denial === null ? result : { deny: denial };
  } catch {
    // A lock that cannot be won, a lock taken over, an expired call, or a state file that cannot be
    // read or written must not pass a failing gate: the denial is returned unrecorded. When every
    // proof held the 0.2.0 fail-open still applies, and a deny-once rule matched by the same command
    // stays unrecorded, so it denies at its next matching call.
    return denial === null ? null : { deny: denial };
  }
}

// The newest stop or run stop records kept, as `STOP_CAP` bounds both lists.
const keepNewest = <T,>(records: T[]): T[] =>
  records.length > STOP_CAP ? records.slice(records.length - STOP_CAP) : records;

// A run stop record's phase: the launch key and phase, NUL-separated so no pair can spell another.
const runKey = (launchKey: string, phase: string): string => `${launchKey}\0${phase}`;

// Whether the run is owned elsewhere: the owner record matches this mark and names another host or
// session. The record is read only for an open phase, and a missing, unreadable, invalid or stale
// record is no owner, so the predicate holds as before. It never throws.
function ownedElsewhere(read: MarkRead, ctx: Ctx): boolean {
  if (read.mark.handoff !== null) return false;
  const owner = readRunOwner(read.gitDir);
  if (owner === null || !ownerMatches(owner, read)) return false;
  return owner.host !== ctx.host || owner.sessionId !== ctx.sessionId;
}

// The conductor predicate's part: the open run phase when its key has no run stop record, and the
// record the same write adds. The mark is the arming, so the session's apply flag is not consulted.
function conductorPart(state: SessionState, conductor: ConductorInput): StopPart | null {
  const { mark, rules } = conductor;
  if (mark === null || mark.handoff !== null) return null;
  const key = runKey(mark.launchKey, mark.phase);
  const recorded = new Set((state.runStops ?? []).map((record) => runKey(record.launchKey, record.phase)));
  if (recorded.has(key)) return null;
  const id = newStopId();
  const record = { launchKey: mark.launchKey, phase: mark.phase, id };
  return {
    text: blockText(rules, CONDUCTOR_LINE(mark.launchKey, mark.phase)),
    add: (current) => ({ ...current, runStops: keepNewest([...(current.runStops ?? []), record]) }),
    ids: [id],
  };
}

// The finalize predicate's part: only when a rule names it and the session is armed, the next
// pending change the session has not recorded, and the record the same write adds.
function finalizePart(state: SessionState, ctx: Ctx, rules: Rule[]): StopPart | null {
  if (rules.length === 0 || !state.applied) return null;
  const recorded = new Set(state.stops.map((record) => phaseKey(record.change, record.iteration, record.verify)));
  const target = finalizePending(changeRoots(ctx.repoRoot), state.changes).find(
    (change) => !recorded.has(phaseKey(change.name, change.iteration, change.verify)),
  );
  if (target === undefined) return null;
  const id = newStopId();
  const record = { change: target.name, iteration: target.iteration, verify: target.verify, id };
  return {
    text: stopText(rules, target.name),
    add: (current) => ({ ...current, stops: keepNewest([...current.stops, record]) }),
    ids: [id],
  };
}

// OpenCode releases a superseded block after the event has ended, so the release takes its own
// window from the moment it is called, never the event's deadline or signal. It removes exactly
// the records its block wrote, from both lists; a lost lock, whether at acquisition or at the
// write, keeps them and resolves, which errs toward one missed reminder over a repeated one.
async function releaseStop(env: Env, session: string, ids: string[], lock: Ctx['lock']): Promise<void> {
  const now = env.clock?.now ?? Date.now;
  const until = now() + RELEASE_MS;
  const remove = new Set(ids);
  try {
    await env.useSession(
      session,
      (current, owned) => {
        if (!owned) return null;
        const stops = current.stops.filter((record) => !remove.has(record.id));
        const runStops = (current.runStops ?? []).filter((record) => !remove.has(record.id));
        if (stops.length === current.stops.length && runStops.length === (current.runStops ?? []).length) return null;
        return { state: { ...current, stops, runStops }, value: undefined };
      },
      { live: () => now() < until, lock, clock: env.clock },
    );
  } catch (error) {
    if (!(error instanceof Error && error.message === SESSION_LOST)) throw error;
  }
}

// The locked turn-end write: one part per predicate in predicate-name order, joined with one blank
// line, every record added in the same write, and the one release that removes exactly those ids.
function stopWrite(
  env: Env,
  session: string,
  ctx: Ctx,
  finalizeRules: Rule[],
  conductor: ConductorInput,
): SessionOperation<StopBlock> {
  return (state, locked) => {
    // An event that expired while its queue turn was pending passes without a block.
    if (expired(env, ctx)) return null;
    if (!locked) throw new Error(SESSION_LOST);
    const parts = [conductorPart(state, conductor), finalizePart(state, ctx, finalizeRules)].filter(
      (part): part is StopPart => part !== null,
    );
    if (parts.length === 0) return null;
    // As for a moment, a result the runtime drops is not recorded as delivered.
    if (expired(env, ctx)) return null;
    const next = parts.reduce((current, part) => part.add(current), state);
    const ids = parts.flatMap((part) => part.ids);
    return {
      state: next,
      value: {
        block: parts.map((part) => part.text).join('\n\n'),
        release: () => releaseStop(env, session, ids, ctx.lock),
      },
    };
  };
}

// The turn-end stop reminder: one part per switched-on predicate that has something to say, then
// the records for both. The cheap checks run unlocked and write nothing, so a turn end that cannot
// block costs no lock. The decision and the write are made under the session lock alone; the ledger
// is never touched, so the stop rules stay undelivered and the next matching moment still delivers
// them. The run mark is read once with its identity, outside the lock, and for an open phase its
// owner record: a damaged mark propagates as a StopError, while a damaged owner record is no owner
// and a run owned elsewhere passes as no mark, so a non-owner takes no lock for the conductor. A
// lost lock throws, so the runtime shows the manual notice and neither a block nor a record is
// made; an unreadable receipt propagates for the same reason.
async function stop(env: Env, event: EventPayload, ctx: Ctx, options: RuleOptions): Promise<HandlerResult | null> {
  if (!isRoot(ctx)) return null;
  if (event.background !== 0) return null;
  const stops = options.stops ?? [];
  if (stops.length === 0) return null;
  const rules = loadChecked(env.load, ctx, options).rules;
  const conductorRules = rules.filter((rule) => rule.stops.includes(CONDUCTOR_PHASE_OPEN));
  const finalizeRules = rules.filter((rule) => rule.stops.includes(FINALIZE_PENDING));
  // No rule lists either switched-on predicate: nothing can block, so the turn end must not need the
  // git common dir just to find a session it will not write.
  if (conductorRules.length === 0 && finalizeRules.length === 0) return null;
  // Only `task-run` writes the mark and only the claim writes the owner record, so one read outside
  // the lock is enough. A damaged mark fails the whole turn end open; a run owned elsewhere is held
  // by no session and records nothing in `runStops`.
  const read = conductorRules.length > 0 ? readRunMarkWithId(ctx.repoRoot) : null;
  const mark = read !== null && !ownedElsewhere(read, ctx) ? read.mark : null;
  const session = sessionOf(ctx);
  // The unlocked peeks only decide whether a lock is needed; both are read again under the lock.
  const finalizePeek = finalizeRules.length > 0 && readSession(session).state.applied;
  const conductorPeek = mark !== null && mark.handoff === null;
  if (!finalizePeek && !conductorPeek) return null;
  const conductor: ConductorInput = { mark, rules: conductorRules };
  return env.useSession<StopBlock>(session, stopWrite(env, session, ctx, finalizeRules, conductor), {
    live: () => !expired(env, ctx),
    lock: ctx.lock,
    clock: env.clock,
  });
}

// Whether a `tool.after` may claim the run (design D2): a successful shell call of the main context
// with a session, while the conductor predicate is switched on. `event.ok` is already checked by the
// event switch. The rule that lists the predicate is checked by the claim itself.
function claimable(event: EventPayload, ctx: Ctx, options: RuleOptions): boolean {
  if (!isRoot(ctx)) return false;
  if (event.tool?.kind !== 'shell') return false;
  if (typeof ctx.sessionId !== 'string' || ctx.sessionId === '') return false;
  return (options.stops ?? []).includes(CONDUCTOR_PHASE_OPEN);
}

// The owner claim (design D2): the session whose shell command wrote the current run mark owns the
// run. A matching record is never replaced, so a reviewer's shell call cannot take the run the task
// thread owns; a stale record, or none, is replaced by the event's session. The claim is best effort:
// the rule load, the mark read and the write all sit in one try, and every failure is dropped, so the
// result of the `tool.after` is always the one `deliver` gives without the claim.
function claimRun(env: Env, event: EventPayload, ctx: Ctx, options: RuleOptions): void {
  const sessionId = ctx.sessionId;
  if (!claimable(event, ctx, options) || sessionId === undefined || sessionId === '') return;
  try {
    const listed = loadChecked(env.load, ctx, options).rules.some((rule) => rule.stops.includes(CONDUCTOR_PHASE_OPEN));
    if (!listed) return;
    const read = readRunMarkWithId(ctx.repoRoot);
    if (read === null) return;
    if (ownerMatches(readRunOwner(read.gitDir), read)) return;
    if (expired(env, ctx)) return;
    const owner: RunOwner = {
      launchKey: read.mark.launchKey,
      phase: read.mark.phase,
      mark: read.id,
      host: ctx.host,
      sessionId,
    };
    writeRunOwner(read.gitDir, owner);
  } catch {}
}

// The startup diagnostic is not a moment: it waits until its keys can be recorded, so a lock
// timeout cannot show the same report at the next session start.
function report(
  env: Env,
  stateDir: string,
  ctx: Ctx,
  config: ReturnType<typeof stopsConfig>,
): Promise<HandlerResult | null> {
  return withLedger<DecisionResult>(
    stateDir,
    (ledger, locked) => {
      if (!locked) return null;
      if (expired(env, ctx)) return null;
      const { errors } = loadChecked(env.load, ctx, ruleOptions(config, TOOL_DIR));
      const issues = [...errors, ...config.errors.map((message) => ({ path: CONFIG, message }))];
      const fresh = issues.filter((issue) => !ledger.reported.includes(issueKey(issue)));
      if (fresh.length === 0) return { ledger, value: null };
      const value: DecisionResult = { context: reportText(fresh) };
      return { ledger: { ...ledger, reported: [...ledger.reported, ...fresh.map(issueKey)] }, value };
    },
    { live: () => !expired(env, ctx), lock: ctx.lock, clock: env.clock },
  ).then(resultOf);
}

// A guard notice merged into a result: context texts joined with one blank line, and a block or a deny
// keeps its kind with the notice appended to its text.
function withNotice(result: HandlerResult | null, notice: HandlerResult | null): HandlerResult | null {
  if (notice === null || !('context' in notice)) return result;
  if (result === null) return notice;
  if ('deny' in result) return { deny: `${result.deny}\n\n${notice.context}` };
  if ('block' in result) return { ...result, block: `${result.block}\n\n${notice.context}` };
  return { ...result, context: `${result.context}\n\n${notice.context}` };
}

// An edit call that touches a protected path is denied, every time and without state: no ledger or
// session file is read or written, so no lock can make the denial fail.
function protectedEdit(env: Env, event: EventPayload, ctx: Ctx, options: RuleOptions): HandlerResult | null {
  const files = event.files ?? [];
  if (files.length === 0) return null;
  const denial = protectedDenial(loadChecked(env.load, ctx, options).rules, files);
  return denial === null ? null : { deny: denial };
}

// `tool.before`: the foreground check for a conductor run's background subagent call first, whose deny
// is returned after the writable-child guard's best-effort `finishedIds`/`waitingIds` update and before
// any start is recorded; then the writable-child guard, whose deny is returned as is; then the
// protected paths of an edit call, or the gates of a shell command. A start the guard recorded and a gate then denied is removed again (spec "Undo after
// a gate deny"); only a shell call with a child segment can have been recorded on this path.
async function toolBefore(
  env: Env,
  stateDir: string,
  event: EventPayload,
  ctx: Ctx,
  options: RuleOptions,
): Promise<HandlerResult | null> {
  const foreground = foregroundDeny(event, ctx, options.stops ?? []);
  if (foreground !== null) {
    await applyFinished(env, event, ctx);
    return foreground;
  }
  const guard = await childBefore(env, event, ctx);
  if (guard !== null) return guard;
  if (event.tool?.kind === 'edit') return protectedEdit(env, event, ctx, options);
  // A gate is checked on a shell command only; a read call never denies.
  if (event.tool?.kind !== 'shell') return null;
  const result = await gatedCommand(env, stateDir, event, ctx, options);
  const callId = event.tool.callId;
  if (result !== null && 'deny' in result && typeof callId === 'string' && shellChildRole(event.command ?? '') !== null)
    await childUndo(env, ctx, callId);
  return result;
}

// `tool.after`: the guard closes or updates the call's entry whatever the call's outcome, then a
// successful call claims the run and delivers.
async function toolAfter(
  env: Env,
  stateDir: string,
  event: EventPayload,
  ctx: Ctx,
  options: RuleOptions,
): Promise<HandlerResult | null> {
  const notice = await childAfter(env, event, ctx);
  if (event.ok !== true) return notice;
  claimRun(env, event, ctx, options);
  return withNotice(await deliver(env, stateDir, event, ctx, options), notice);
}

// `session.start`: the guard's close first, then the compaction bump or the main context's report.
// OpenCode emits session.start for each child session too; only the main context reports.
async function sessionStart(
  env: Env,
  stateDir: string,
  event: EventPayload,
  ctx: Ctx,
  config: ReturnType<typeof stopsConfig>,
): Promise<HandlerResult | null> {
  await childClose(env, event, ctx);
  if (event.afterCompact) {
    await bump(stateDir, { signal: ctx.signal, deadline: ctx.deadline, clock: env.clock });
    return null;
  }
  if (!isRoot(ctx)) return null;
  return report(env, stateDir, ctx, config);
}

// The event switch: each event reaches its one delivery path, in the order the host sends them. The
// writable-child guard runs first on every event but `compact`, whose repeated delivery reaches a
// later event; `childClose` never returns a result of its own.
async function handleEvent(env: Env, event: EventPayload, ctx: Ctx): Promise<HandlerResult | null> {
  const stateDir = ctx?.stateDir;
  if (typeof stateDir !== 'string' || stateDir === '') return null;
  // The config section is read once per event: an invalid one switches nothing on and enables no
  // shipped rule, and the session-start report names its errors.
  const config = stopsConfig(ctx.config, shippedNames(TOOL_DIR));
  const options = ruleOptions(config, TOOL_DIR);
  switch (event?.type) {
    case 'compact':
      await bump(stateDir, { signal: ctx.signal, deadline: ctx.deadline, clock: env.clock });
      return null;
    case 'session.start':
      return sessionStart(env, stateDir, event, ctx, config);
    case 'tool.before':
      return toolBefore(env, stateDir, event, ctx, options);
    case 'tool.after':
      return toolAfter(env, stateDir, event, ctx, options);
    case 'prompt':
      await childClose(env, event, ctx);
      return deliver(env, stateDir, event, ctx, options);
    case 'turn.end':
      await childClose(env, event, ctx);
      return stop(env, event, ctx, options);
    default:
      return null;
  }
}

/**
 * The hooked-rules handler; `loadRules` lets a test supply the rules it matches, `withSession` lets it
 * drive the session lock's late-takeover path without a real race, `ledgerHooks` passes the
 * ledger's test seam into its locked operation, `runner` runs the head-review check's processes
 * instead of the supervisor's `ctx.spawn`, and `clock` replaces the real timers and readings.
 */
export function createHookedRulesHandler({
  loadRules: load = loadRules,
  withSession: useSession = withSession,
  ledgerHooks,
  runner,
  clock,
}: {
  loadRules?: LoadRules;
  withSession?: UseSession;
  ledgerHooks?: LedgerOptions['hooks'];
  runner?: Runner;
  clock?: Clock;
} = {}): Handler {
  const env: Env = { load, useSession, ledgerHooks, runner, clock };
  return {
    name: 'hooked-rules',
    events: [...EVENTS],
    timeouts: { 'tool.before': 20000 },
    manual: MANUAL,
    handle(event: EventPayload, ctx: Ctx) {
      return handleEvent(env, event, ctx);
    },
  };
}
export default createHookedRulesHandler();
