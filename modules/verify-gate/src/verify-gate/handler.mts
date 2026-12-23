// The verify gate handler (design D5): one configured command on an edit, on a ticked task and at
// every turn end, or the fast level of `gates` on a tick and at a turn end, with the no-change
// shortcut, bounded blocks and the proofs of a pass. It runs in a hook-runtime worker;
// `context.spawn` and `context.lock` go through the supervisor. In process (tests) it falls back to
// a local spawn and the local gate lock.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readHarnessConfig } from '../../../hook-runtime/api/lib/config.mts';
import {
  chargeBlock,
  confirmCharge,
  CONFIG_KEYS as COMMAND_KEYS,
  CONTENDED,
  DEFAULTS,
  failureKey,
  localLock,
  localSpawn,
  MANUAL,
  normalizeConfig,
  readJson,
  refundCharge,
  resolveConfig,
  runGate,
  verifyPass,
  waitLock,
} from './lib/gate.mts';
import { commonSessionDir, writeJsonAtomic } from '../../../hook-runtime/api/lib/state.mts';
import { detectTicks, itemCounts, matchesGlob, matchesPathGlob, suppressSeen } from './lib/triggers.mts';
import {
  fingerprintFile,
  isEdited,
  markEdited,
  pendingFingerprints,
  sessionEdited,
  worktreeFingerprint,
} from './lib/edits.mts';
import { hookTimeoutSeconds, isTiered, parseLevels } from './lib/levels.mts';
import {
  chargedResult as chargedTier,
  chargeFailures,
  failingOf,
  neutralNotice,
  tickNotice,
  traceOf,
  unchargedNotice,
} from './lib/tier-blocks.mts';
import { ACCEPT_DENIED, flaggedTurnEnd, isAcceptCall } from './lib/flagged.mts';
import { flaggedText } from './lib/guard.mts';
import type { Flagged } from './lib/guard.types.mts';
import { NEEDS_TIERS, runTier, tierProof } from './lib/tiers.mts';
import { aggregate, runRecord, withRecords } from './lib/report.mts';
import type { Charge } from './lib/report.mts';
import type {
  EventPayload,
  Handler,
  HandlerContext,
  HandlerResult,
  HarnessEvent,
  WorkerContext,
} from '../../../hook-runtime/api/lib/handler.types.mts';
import type { HarnessEventRecord } from '../../../telemetry/api/lib/telemetry.types.mts';
import type { Clock } from './lib/clock.types.mts';
import type { Failure, GateResult } from './lib/gate.mts';
import type { Failing, GroupCharge } from './lib/tier-blocks.mts';
import type { Level, TierContext, TierResult } from './lib/tier.types.mts';
import type { Counts } from './lib/triggers.mts';

type Ctx = HandlerContext & Partial<Pick<WorkerContext, 'spawn' | 'lock'>> & { stateDir: string };
type Deps = Record<string, unknown> & { clock?: Clock };
type Trace = (outcome: string) => void;
type Snapshot = { version: number; files: Record<string, Record<string, any>> };
type Tick = { path: string; key: string };

/** Every key of either form; `check` says which ones go together. */
export const CONFIG_KEYS = Object.freeze([...COMMAND_KEYS, 'gates']);
/** Neither form's own key is required alone: a section has `command` or `gates`. */
export const REQUIRED_KEYS = Object.freeze([]);
export { failureKey, runGate };
export { normalizeTail } from './lib/gate.mts';

const EVENTS: HarnessEvent[] = ['session.start', 'tool.before', 'tool.after', 'turn.end'];
const CALL_MAX_AGE_MS = 3600 * 1000; // before-images whose tool.after never came
const TICK_KEEP_MS = 24 * 3600 * 1000;
const RUN_MARGIN_MS = 1000; // the gate returns this long before the handler deadline
const CLEANUP_MS = 5000;
const SKIP_DIRS = new Set(['.git', 'node_modules']);
const HERE = dirname(fileURLToPath(import.meta.url));

// The state layout (hook-runtime lib/state.mjs): <tool>/sessions/<host>-<session>/<agent>. The block
// ledger is the session's across worktrees: <git common dir>/agent-harness/verify-gate/sessions/
// <host>-<session>, which is the root session folder in a main checkout.
const toolDirOf = (ctx: Ctx) => resolve(ctx.stateDir, '..', '..', '..');
const ledgerDirOf = (ctx: Ctx) =>
  commonSessionDir({ repoRoot: ctx.repoRoot, tool: 'verify-gate', host: ctx.host, sessionId: ctx.sessionId });
const callFile = (ctx: Ctx, callId: unknown) =>
  join(ctx.stateDir, 'calls', `${String(callId).replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
const services = (ctx: Ctx) => ({ spawn: ctx.spawn ?? localSpawn, lock: ctx.lock ?? localLock });

// timeoutSeconds from the installed copy's repo (<repo>/.agents/harness/verify-gate), else 900.
function installedTimeoutSeconds(): number {
  if (basename(dirname(HERE)) !== 'harness' || basename(resolve(HERE, '..', '..')) !== '.agents')
    return DEFAULTS.timeoutSeconds;
  try {
    return hookTimeoutSeconds(readHarnessConfig(resolve(HERE, '..', '..', '..'))['verify-gate']);
  } catch {
    return DEFAULTS.timeoutSeconds;
  }
}

// ---- task files and before-images ---------------------------------------------------------------

type Walk = { root: string; segs: string[]; out: Set<string> };

const readEntries = (dir: string) => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};
const under = (rel: string, name: string) => (rel ? `${rel}/${name}` : name);

function addIfFile(walk: Walk, dir: string, rel: string): void {
  try {
    if (statSync(dir).isFile()) walk.out.add(rel);
  } catch {}
}

function walkGlobstar(walk: Walk, dir: string, i: number, rel: string): void {
  walkPattern(walk, dir, i + 1, rel);
  for (const e of readEntries(dir))
    if (e.isDirectory() && !SKIP_DIRS.has(e.name)) walkPattern(walk, join(dir, e.name), i, under(rel, e.name));
}

function walkSegment(walk: Walk, dir: string, i: number, rel: string): void {
  const seg = walk.segs[i] as string;
  if (!/[*?]/.test(seg)) {
    walkPattern(walk, join(dir, seg), i + 1, under(rel, seg));
    return;
  }
  for (const e of readEntries(dir))
    if (!SKIP_DIRS.has(e.name) && matchesGlob(seg, e.name))
      walkPattern(walk, join(dir, e.name), i + 1, under(rel, e.name));
}

function walkPattern(walk: Walk, dir: string, i: number, rel: string): void {
  if (i === walk.segs.length) addIfFile(walk, dir, rel);
  else if (walk.segs[i] === '**') walkGlobstar(walk, dir, i, rel);
  else walkSegment(walk, dir, i, rel);
}

function listTaskFiles(repoRoot: string, patterns: readonly string[]): string[] {
  const out = new Set<string>();
  for (const pattern of patterns) {
    const segs = String(pattern)
      .replace(/\\/g, '/')
      .split('/')
      .filter((s) => s && s !== '.');
    walkPattern({ root: repoRoot, segs, out }, repoRoot, 0, '');
  }
  return [...out].sort();
}

function countsOf(repoRoot: string, rel: string): Record<string, Counts> {
  try {
    return Object.fromEntries(itemCounts(readFileSync(join(repoRoot, rel), 'utf8')));
  } catch {
    return {};
  }
}

function pruneCalls(dir: string, now: number = Date.now()): void {
  for (const name of (() => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  })()) {
    const f = join(dir, name);
    try {
      if (now - statSync(f).mtimeMs > CALL_MAX_AGE_MS) rmSync(f, { force: true });
    } catch {}
  }
}

// Every agent's calls folder in every session of this worktree.
function pruneAllCalls(toolDir: string): void {
  const sessions = join(toolDir, 'sessions');
  for (const s of (() => {
    try {
      return readdirSync(sessions);
    } catch {
      return [];
    }
  })()) {
    for (const a of (() => {
      try {
        return readdirSync(join(sessions, s));
      } catch {
        return [];
      }
    })())
      pruneCalls(join(sessions, s, a, 'calls'));
  }
}

// A read-only scan, never under the lock (design D5 "Before").
function writeBeforeImage(event: EventPayload, ctx: Ctx): void {
  const cfg = normalizeConfig(ctx.config);
  const dir = join(ctx.stateDir, 'calls');
  mkdirSync(dir, { recursive: true });
  pruneCalls(dir);
  const at = Date.now();
  const files: Record<string, Record<string, Counts>> = {};
  for (const rel of listTaskFiles(ctx.repoRoot, cfg.taskFiles)) files[rel] = countsOf(ctx.repoRoot, rel);
  writeJsonAtomic(callFile(ctx, event.tool!.callId), { version: 1, at, files });
}

// Edit tracking: a shell call may change files without saying which, so a fingerprint of the worktree
// before and after tells whether this agent edited. An agent already marked takes none.
const countsAsEditing = (ctx: Ctx): boolean =>
  (ctx.agentId ?? 'main') === 'main' ? sessionEdited(ctx.stateDir) : isEdited(ctx.stateDir);

// A fingerprint file that is unreadable or of another version yields undefined.
const readFingerprint = (file: string): unknown => {
  const rec = readJson(file);
  return rec?.version === 1 ? rec.fp : undefined;
};

async function recordShellBefore(event: EventPayload, ctx: Ctx): Promise<void> {
  if (countsAsEditing(ctx)) return;
  const fp = await worktreeFingerprint({ repoRoot: ctx.repoRoot, spawn: services(ctx).spawn, signal: ctx.signal });
  writeJsonAtomic(fingerprintFile(ctx.stateDir, event.tool!.callId), { version: 1, fp });
}

async function settleShellAfter(event: EventPayload, ctx: Ctx): Promise<void> {
  const file = fingerprintFile(ctx.stateDir, event.tool?.callId);
  try {
    if (countsAsEditing(ctx)) return;
    const before = readFingerprint(file);
    const now =
      typeof before === 'string'
        ? await worktreeFingerprint({ repoRoot: ctx.repoRoot, spawn: services(ctx).spawn, signal: ctx.signal })
        : null;
    if (typeof before !== 'string' || now !== before) markEdited(ctx.stateDir);
  } finally {
    rmSync(file, { force: true });
  }
}

// Shell calls whose tool.after never came (an interrupted turn): one fresh fingerprint settles all of
// them, and the agent counts as editing when any differs, was not taken or cannot be read.
async function settlePending(ctx: Ctx): Promise<void> {
  const files = pendingFingerprints(ctx.stateDir);
  if (!files.length) return;
  try {
    if (countsAsEditing(ctx)) return;
    const now = await worktreeFingerprint({ repoRoot: ctx.repoRoot, spawn: services(ctx).spawn, signal: ctx.signal });
    if (files.some((f) => now === null || readFingerprint(f) !== now)) markEdited(ctx.stateDir);
  } finally {
    for (const f of files) rmSync(f, { force: true });
  }
}

const emptySnapshot = (): Snapshot => ({ version: 1, files: {} });
function readSnapshot(toolDir: string): Snapshot {
  const v = readJson(join(toolDir, 'tasks.json'));
  return v && typeof v.files === 'object' && v.files ? v : emptySnapshot();
}

// session.start: create tasks.json if absent, when the lock is free right now.
async function ensureSnapshot(ctx: Ctx): Promise<void> {
  const toolDir = toolDirOf(ctx);
  const file = join(toolDir, 'tasks.json');
  if (existsSync(file)) return;
  mkdirSync(toolDir, { recursive: true });
  const held = await services(ctx).lock.acquire(toolDir);
  if (!held) return;
  try {
    if (existsSync(file)) return;
    const snap = emptySnapshot();
    for (const rel of listTaskFiles(ctx.repoRoot, normalizeConfig(ctx.config).taskFiles)) {
      snap.files[rel] = Object.fromEntries(
        Object.entries(countsOf(ctx.repoRoot, rel)).map(([k, c]) => [k, { ...c, ticks: [] }]),
      );
    }
    writeJsonAtomic(file, snap);
  } finally {
    await held.release();
  }
}

// The ticks of this call, minus ticks of the same items recorded after its before-image. Returns
// {ticks: [{path, key}]} or {contended: true}.
async function detect(
  event: EventPayload,
  ctx: Ctx,
  until: number,
  clock?: Clock,
): Promise<{ ticks: Tick[]; contended?: undefined } | { contended: true; ticks?: undefined }> {
  const image = event.tool?.callId != null ? readJson(callFile(ctx, event.tool.callId)) : null;
  if (!image?.files) return { ticks: [] };
  const raw: Tick[] = [];
  const afterCounts: Record<string, Record<string, Counts>> = {};
  for (const [rel, before] of Object.entries(image.files)) {
    afterCounts[rel] = countsOf(ctx.repoRoot, rel);
    for (const key of detectTicks(before, afterCounts[rel])) raw.push({ path: rel, key });
  }
  const done = () => rmSync(callFile(ctx, event.tool!.callId), { force: true });
  if (!raw.length) {
    done();
    return { ticks: [] };
  }
  const toolDir = toolDirOf(ctx);
  const held = await waitLock(services(ctx).lock, toolDir, until, { signal: ctx.signal, clock });
  if (!held) return { contended: true };
  try {
    const snap = readSnapshot(toolDir);
    const now = Date.now();
    const ticks: Tick[] = [];
    for (const rel of Object.keys(afterCounts)) {
      const keys = raw.filter((t) => t.path === rel).map((t) => t.key);
      const entry = snap.files[rel] ?? {};
      for (const key of suppressSeen(keys, snap, image.at, rel)) {
        entry[key] ??= { ticked: 0, unticked: 0, ticks: [] };
        entry[key].ticks.push(now);
        ticks.push({ path: rel, key });
      }
      for (const [key, rec] of Object.entries(entry)) {
        const c = afterCounts[rel]![key] ?? { ticked: 0, unticked: 0 };
        entry[key] = {
          ticked: c.ticked,
          unticked: c.unticked,
          ticks: (rec.ticks ?? []).filter((at: number) => now - at < TICK_KEEP_MS),
        };
      }
      snap.files[rel] = entry;
    }
    writeJsonAtomic(join(toolDir, 'tasks.json'), snap);
    done();
    return { ticks };
  } finally {
    await held.release();
  }
}

// ---- runs ---------------------------------------------------------------------------------------

function gateOptions(ctx: Ctx, deps: Deps) {
  const { spawn, lock } = services(ctx);
  return {
    repoRoot: ctx.repoRoot,
    config: ctx.config,
    stateDir: toolDirOf(ctx),
    signal: ctx.signal,
    deadline: ctx.deadline - RUN_MARGIN_MS,
    cleanupDeadline: ctx.deadline + CLEANUP_MS,
    phasesFile: join(toolDirOf(ctx), 'phases.jsonl'),
    spawn,
    lock,
    ...deps,
  };
}

const realClock = (): Clock => ({ now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout });

function tierContext(ctx: Ctx, deps: Deps): TierContext {
  return {
    repoRoot: ctx.repoRoot,
    stateDir: toolDirOf(ctx),
    trigger: 'turn-end',
    hook: true,
    clock: deps.clock ?? realClock(),
    signal: ctx.signal,
    deadline: ctx.deadline,
    ...(deps.runCommand ? { runCommand: deps.runCommand as TierContext['runCommand'] } : {}),
    ...services(ctx),
  };
}

const levelProof = (level: Level, ctx: Ctx, deps: Deps): Promise<string | null> =>
  tierProof(ctx.config, level, tierContext(ctx, deps));

// Runs the fast level for a hook. `failing` is what the result is about: the failed commands, or the
// synthetic key of a run its budget or its input ended. `onFailing` is called under the gate lock.
async function fastTier(
  ctx: Ctx,
  deps: Deps,
  trigger: 'task' | 'turn-end',
  onFailing: (failing: Failing[]) => Promise<void> = async () => {},
  onFlagged?: TierContext['onFlagged'],
): Promise<{ r: TierResult; failing: Failing[] }> {
  let failing: Failing[] = [];
  const settle = (found: Failing[]) => {
    failing = found;
    return onFailing(found);
  };
  const r = await runTier(parseLevels(ctx.config), 'turn-end', {
    ...tierContext(ctx, deps),
    trigger,
    deadline: ctx.deadline - RUN_MARGIN_MS,
    cleanupDeadline: ctx.deadline + CLEANUP_MS,
    onStableFailure: (outcomes) => settle(failingOf(outcomes, ctx.repoRoot)),
    onIncomplete: (key) => settle([{ key, label: key }]),
    onFlagged,
  });
  return { r, failing };
}

async function tierTick(
  ticks: Tick[],
  ctx: Ctx,
  deps: Deps,
  trace: Trace,
  records: HarnessEventRecord[],
): Promise<HandlerResult | null> {
  const { r, failing } = await fastTier(ctx, deps, 'task');
  note(records, runRecord(aggregate(r, new Set()), 'task', ctx));
  trace(traceOf(r));
  if (r.status === 'flagged') return flaggedTick(ticks, 'turn-end', r.flagged!);
  const [first] = failing;
  return first ? tickNotice(tickedItems(ticks), first.label, r) : neutralNotice(r);
}

// The group's charge as the block fields of its record: those of the first charged failure.
function recordCharge(failing: Failing[], charge: GroupCharge | undefined): Charge | undefined {
  if (!charge) return undefined;
  const first = failing.find((f) => charge.charged.includes(f.key));
  if (first) return { charged: true, n: charge.counts[first.key] };
  return { charged: false, limit: charge.limit, busy: charge.busy };
}

async function tierTurnEnd(
  event: EventPayload,
  ctx: Ctx,
  deps: Deps,
  trace: Trace,
  records: HarnessEventRecord[],
): Promise<HandlerResult | null> {
  const { maxBlocks } = parseLevels(ctx.config);
  const { lock } = services(ctx);
  const { charging, background } = await attribution(event, ctx);
  let ledger: string | undefined;
  const sessionDir = () => (ledger ??= ledgerDirOf(ctx));
  let charge: GroupCharge | undefined;
  let flaggedCharge: Charge | undefined;
  const onFailing = async (found: Failing[]) => {
    if (!charging) return;
    const keys = found.map((f) => f.key);
    charge = await chargeFailures(keys, sessionDir(), lock, maxBlocks);
  };
  const onFlagged = async (flagged: Flagged) => {
    if (charging) flaggedCharge = await chargeFlagged(flagged, sessionDir(), lock);
  };
  const { r, failing } = await fastTier(ctx, deps, 'turn-end', onFailing, onFlagged);
  const settle = settlement(lock, sessionDir);
  const charged = new Set(failing.filter((f) => charge?.charged.includes(f.key)).map((f) => f.label));
  note(records, runRecord(aggregate(r, charged), 'turn-end', ctx, recordCharge(failing, charge)));
  trace(traceOf(r));
  if (r.status === 'flagged') return flaggedTurnEnd('turn-end', r.flagged!, flaggedCharge, settle);
  const [first] = failing;
  if (!first) return neutralNotice(r);
  if (!charge) return unchargedNotice(first.label, background, r);
  return chargedTier(r, failing, charge, maxBlocks, settle);
}

const body = (r: GateResult) => `${r.detail}.${r.tail ? `\n\n${r.tail}` : ''}`;

// Push the record of a gate run that started the command; skipped and contended runs add none.
function note(records: HarnessEventRecord[], record: HarnessEventRecord | null): void {
  if (record) records.push(record);
}

const tickedItems = (ticks: Tick[]): string => ticks.map((t) => `"${t.key}" in ${t.path}`).join(', ');

const flaggedTick = (ticks: Tick[], what: string, flagged: Flagged): HandlerResult => ({
  context: flaggedText(what, flagged, `a task was ticked. Ticked: ${tickedItems(ticks)}. `),
});

// Same content blocks once per session; it counts toward the session's cap.
const chargeFlagged = (flagged: Flagged, sessionDir: string, lock: ReturnType<typeof services>['lock']) =>
  chargeBlock({ lock, sessionDir, key: flagged.key, max: 1 });

const settlement = (lock: ReturnType<typeof services>['lock'], sessionDir: () => string) => ({
  ack: (id: string) => confirmCharge({ lock, sessionDir: sessionDir(), id }),
  release: (id: string) => refundCharge({ lock, sessionDir: sessionDir(), id }),
});

const gateTrace = (r: GateResult): string => {
  if (r.status === 'skipped') return 'no-change';
  return r.status === 'contended' || r.status === 'flagged' ? r.status : 'ran';
};

async function taskTickResult(
  ticks: Tick[],
  ctx: Ctx,
  deps: Deps,
  trace: Trace,
  records: HarnessEventRecord[],
  cmd: string,
): Promise<HandlerResult | null> {
  const r = await runGate({ ...gateOptions(ctx, deps), trigger: 'task' });
  note(records, runRecord(r, 'task', ctx));
  trace(gateTrace(r));
  if (r.status === 'contended') return { context: CONTENDED };
  if (r.status === 'flagged') return flaggedTick(ticks, cmd, r.flagged!);
  if (r.status !== 'failed') return null;
  return {
    context: `verify: a task was ticked while verification fails. Ticked: ${tickedItems(ticks)}. ${cmd} failed: ${body(r)}`,
  };
}

function editTargets(event: EventPayload, cfg: ReturnType<typeof resolveConfig>): { all: string[]; files: string[] } {
  const all = event.files ?? [];
  const globs = cfg.editFiles;
  return { all, files: globs ? all.filter((f) => globs.some((g) => matchesPathGlob(g, f))) : all };
}

type EditOutcome = { ran: boolean; contended: boolean; texts: string[] };

function noteEdit(out: EditOutcome, r: GateResult, file: string, cmd: string): void {
  if (r.status === 'contended') out.contended = true;
  if (r.status === 'passed' || r.status === 'failed') out.ran = true;
  if (r.status === 'passed' && String(r.tail ?? '').trim()) {
    out.texts.push(`verify: ${cmd} passed after the edit of ${file}:\n\n${r.tail}`);
  }
  if (r.status === 'failed') out.texts.push(`verify: ${cmd} failed after the edit of ${file}: ${body(r)}`);
}

async function editResult(
  event: EventPayload,
  ctx: Ctx,
  deps: Deps,
  trace: Trace,
  records: HarnessEventRecord[],
  cmd: string,
  cfg: ReturnType<typeof resolveConfig>,
): Promise<HandlerResult | null> {
  const { all, files } = editTargets(event, cfg);
  if (all.length && !files.length) {
    trace('edit-skipped');
    return null;
  }
  const out: EditOutcome = { ran: false, contended: false, texts: [] };
  for (const file of files) {
    const r = await runGate({ ...gateOptions(ctx, deps), trigger: 'edit', file });
    note(records, runRecord(r, 'edit', ctx));
    noteEdit(out, r, file, cmd);
  }
  if (!all.length) return null;
  trace(out.ran ? 'ran' : out.contended ? 'contended' : 'no-change');
  if (out.contended) out.texts.push(CONTENDED);
  return out.texts.length ? { context: out.texts.join('\n\n') } : null;
}

async function afterTool(
  event: EventPayload,
  ctx: Ctx,
  deps: Deps,
  trace: Trace,
  records: HarnessEventRecord[],
): Promise<HandlerResult | null> {
  const kind = event.tool?.kind;
  if (kind !== 'shell' && kind !== 'edit') return null;
  const cfg = isTiered(ctx.config) ? null : resolveConfig(ctx.config);
  if (kind === 'edit' && event.files?.length) markEdited(ctx.stateDir);
  if (kind === 'shell') await settleShellAfter(event, ctx);
  const found = await detect(event, ctx, ctx.deadline - RUN_MARGIN_MS, deps.clock);
  if (found.contended) {
    trace('contended');
    return { context: CONTENDED };
  }
  if (!cfg) return found.ticks!.length ? tierTick(found.ticks!, ctx, deps, trace, records) : null;
  const cmd = cfg.command.join(' ');
  if (found.ticks!.length) return await taskTickResult(found.ticks!, ctx, deps, trace, records, cmd);
  if (kind !== 'edit') return null;
  return await editResult(event, ctx, deps, trace, records, cmd, cfg);
}

function uncharged(cmd: string, background: number, r: GateResult): HandlerResult {
  if (background > 0) {
    return {
      context: `verify: ${cmd} fails while ${background} subagent(s) still run; verification runs again at the next turn end. ${body(r)}`,
    };
  }
  return {
    context: `verify: ${cmd} fails, but this agent edited no files, so this turn end is not blocked. ${body(r)}`,
  };
}

type ChargedEnv = {
  cmd: string;
  max: number;
  stale: string;
  lock: ReturnType<typeof services>['lock'];
  sessionDir: () => string;
};

function chargedResult(r: GateResult, { cmd, max, stale, lock, sessionDir }: ChargedEnv): HandlerResult {
  const c = r.charge as { charged?: boolean; busy?: boolean; limit?: number; n?: number; id: string } | undefined;
  if (c?.busy) {
    return {
      context: `verify: ${cmd} failed, and the block counter was busy, so this turn end is not blocked. ${MANUAL}\n\n${cmd} failed: ${body(r)}`,
      stale,
    };
  }
  if (!c?.charged) {
    return {
      context: `verify: still failing after ${c?.limit ?? max} blocks; continuing. ${MANUAL}\n\n${cmd} failed: ${body(r)}`,
      stale,
    };
  }
  return {
    block: `verify: ${cmd} failed (attempt ${c!.n} of ${max}). Fix the failure before ending the turn: ${body(r)}`,
    stale,
    ack: () => confirmCharge({ lock, sessionDir: sessionDir(), id: c!.id }),
    release: () => refundCharge({ lock, sessionDir: sessionDir(), id: c!.id }),
  };
}

// A root turn end with running subagents, or an agent that edited nothing, is a notice and is never
// charged. `background` counts the subagents only where they are the reason.
async function attribution(event: EventPayload, ctx: Ctx): Promise<{ charging: boolean; background: number }> {
  const root = (ctx.agentId ?? 'main') === 'main';
  const background = root && Number.isInteger(event.background) ? Math.max(0, event.background as number) : 0;
  await settlePending(ctx);
  return { charging: !background && countsAsEditing(ctx), background };
}

async function turnEnd(
  event: EventPayload,
  ctx: Ctx,
  deps: Deps,
  trace: Trace,
  records: HarnessEventRecord[],
): Promise<HandlerResult | null> {
  if (isTiered(ctx.config)) return tierTurnEnd(event, ctx, deps, trace, records);
  const cfg = resolveConfig(ctx.config);
  const cmd = cfg.command.join(' ');
  const { lock } = services(ctx);
  // Looked up only when a charge is made or settled: it costs a git call.
  let ledger: string | undefined;
  const sessionDir = () => (ledger ??= ledgerDirOf(ctx));
  const max = cfg.maxBlocks;
  const { charging, background } = await attribution(event, ctx);
  const onFailure = charging
    ? async (failure: Failure) => ({
        charge: await chargeBlock({ lock, sessionDir: sessionDir(), key: failureKey(failure, ctx.repoRoot), max }),
      })
    : undefined;
  const onFlagged = charging
    ? async (flagged: Flagged) => ({ charge: await chargeFlagged(flagged, sessionDir(), lock) })
    : undefined;
  const r = await runGate({ ...gateOptions(ctx, deps), trigger: 'turn-end', onFailure, onFlagged });
  note(records, runRecord(r, 'turn-end', ctx, r.charge as Charge | undefined));
  trace(gateTrace(r));
  if (r.status === 'contended') return { context: CONTENDED };
  if (r.status === 'flagged')
    return flaggedTurnEnd(cmd, r.flagged!, r.charge as Charge | undefined, settlement(lock, sessionDir));
  if (r.status !== 'failed' || r.aborted) return null;
  // Shown if a newer turn supersedes this result; it names no attempt and asks for no fix.
  const stale = `verify: the check at the end of the previous turn failed and was not counted; the next turn end checks again. ${cmd} failed: ${body(r)}`;
  if (!charging) return uncharged(cmd, background, r);
  return chargedResult(r, { cmd, max, stale, lock, sessionDir });
}

/**
 * The verify-gate handler. `runCommand`, `contentKey` and `changedFiles` replace the gate's git and run
 * steps, and `clock` replaces the real timers and readings of the gate, the lock waits and the run.
 */
export function createVerifyHandler({
  runCommand,
  contentKey,
  changedFiles,
  timeoutSeconds,
  clock,
}: {
  runCommand?: unknown;
  contentKey?: unknown;
  changedFiles?: unknown;
  timeoutSeconds?: number;
  clock?: Clock;
} = {}): Handler {
  const deps: Deps = {
    ...Object.fromEntries(Object.entries({ runCommand, contentKey, changedFiles }).filter(([, v]) => v)),
    clock,
  };
  const budget = (timeoutSeconds ?? installedTimeoutSeconds()) * 1000 + 10000;
  return {
    name: 'verify-gate',
    events: [...EVENTS],
    timeouts: { 'tool.after': budget, 'turn.end': budget },
    manual: MANUAL,
    proofs: {
      'verify-pass': (ctx: HandlerContext) =>
        isTiered(ctx.config)
          ? levelProof('turn-end', ctx as Ctx, deps)
          : verifyPass({
              repoRoot: ctx.repoRoot,
              config: ctx.config,
              stateDir: toolDirOf(ctx as Ctx),
              signal: ctx.signal,
              deadline: ctx.deadline,
              ...services(ctx as Ctx),
              ...(deps.contentKey ? { contentKey: deps.contentKey as never } : {}),
              clock: deps.clock,
            }),
      'verify-task-end-pass': (ctx: HandlerContext) =>
        isTiered(ctx.config) ? levelProof('task-end', ctx as Ctx, deps) : NEEDS_TIERS,
    },
    async handle(event: EventPayload, ctx: Ctx) {
      const trace = (o: string) => ctx.trace?.(o);
      switch (event?.type) {
        case 'session.start':
          pruneAllCalls(toolDirOf(ctx));
          await ensureSnapshot(ctx);
          return null;
        case 'tool.before':
          if (event.tool?.kind === 'shell' && isAcceptCall(event.command) && countsAsEditing(ctx))
            return { deny: ACCEPT_DENIED };
          if ((event.tool?.kind === 'shell' || event.tool?.kind === 'edit') && event.tool.callId != null) {
            writeBeforeImage(event, ctx);
            if (event.tool.kind === 'shell') await recordShellBefore(event, ctx);
          }
          return null;
        case 'tool.after':
          return withRecords(ctx, (records) => afterTool(event, ctx, deps, trace, records));
        case 'turn.end':
          return withRecords(ctx, (records) => turnEnd(event, ctx, deps, trace, records));
        default:
          return null;
      }
    },
  };
}

export default createVerifyHandler();
