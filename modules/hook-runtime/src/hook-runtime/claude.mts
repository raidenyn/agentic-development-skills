// Claude Code entry: one command for every hook event (design D3). It reads the hook payload from
// stdin, dispatches it to the installed handlers and prints the host's hook JSON. It exits 0 on
// every path: a hook never blocks the host on its own failure.
import { spawn as spawnChild } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import { existsSync, readFileSync, realpathSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ADAPTER, CLAUDE_EVENTS, crashOutput, HOST, toEvent, toOutput } from './lib/claude-adapter.mts';
import { claudeUsage, pruneClaudeUsage } from './lib/claude-usage.mts';
import { requirementNotice } from './lib/requirements.mts';
import { anyHandlerWants, createRuntime, failureNotice, loadHandlers, OUTPUT_MS, writeTrace } from './lib/runtime.mts';
import { startSender } from './lib/send-start.mts';
import { reportSessionStart } from './lib/versions.mts';
import type { Clock } from './lib/runtime.types.mts';
import type { DispatchResult, EventPayload, Report } from '../../api/lib/handler.types.mts';
import type { AdapterDeclaration } from './lib/requirements.types.mts';

interface SpawnRun {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  pgid?: number;
}
type Spawn = (
  argv: string[],
  opts?: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number },
) => Promise<SpawnRun>;
export interface MainResult {
  text: string;
  ack: (() => Promise<void>) | null;
  release: (() => Promise<void>) | null;
  cleanupDeadline: number;
  // The reports of this dispatch, sent after the output was written (design D3a).
  reports?: Report[];
  // Records the usage of a turn end once the output was written, and returns what to send.
  usage?: () => Report[];
}
type MainState = {
  merged: DispatchResult | undefined;
  type: string;
  orphaned: Awaited<ReturnType<typeof loadHandlers>>['handlers'] | undefined;
  handlers: Awaited<ReturnType<typeof loadHandlers>>['handlers'] | undefined;
};

const HOST_MARGIN_MS = 7000; // work deadline = host deadline - 7 s (cleanup 6 s + output 1 s)
const GIT_TIMEOUT_MS = 2000;
// Published with {handler, phase} when a handler's tool.before call holds an armed deny, at its arm
// and at its result. It costs nothing without a subscriber; the runtime itself never subscribes.
export const ARM_CHANNEL_NAME = 'agent-harness:hook-runtime:arm';
const ARM_CHANNEL = channel(ARM_CHANNEL_NAME);
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

type CleanupOpts = { cleanupDeadline?: number };
interface Closable {
  close(opts?: CleanupOpts): Promise<void>;
}

// Every runtime main() created, kept until the process exits: a signal listener may still need its
// workers for the ack or release that follows the stdout write.
const runtimes = new Set<Closable>();
// The entry of another worktree of the same repository, when main() delegates to it (design D2).
let delegate: { closeAll?: (opts?: CleanupOpts) => Promise<void> } | null = null;
let signalled = false;
// The result main() returned but runAsScript has not finished writing yet. stdout writes are
// synchronous on Linux, so it is pending until the write returns, and a signal can still arrive
// after the bytes are written; the listener releases it because delivery cannot be confirmed.
let pending: { release: (() => Promise<void>) | null } | null = null;

// The output slot shared by a delegating and a delegated module instance: the handlers that armed a
// tool.before call and whether the merged output was already written. A crash turns the armed texts
// into a deny instead of letting the call open.
const SLOT = Symbol.for('agent-harness.hook-output');
type OutputSlot = { armed: Record<string, string>; written: boolean };
const existingSlot: OutputSlot | undefined = (globalThis as any)[SLOT];
const slot: OutputSlot = existingSlot ?? { armed: {}, written: false };
if (!existingSlot) (globalThis as any)[SLOT] = slot;

// Every stdout write goes through here, so a crash listener knows whether output already reached the
// host. Synchronous, because the crash and signal paths exit right after it.
function emit(text: string): void {
  if (!text) return;
  slot.written = true;
  const bytes = Buffer.from(text);
  let offset = 0;
  while (offset < bytes.length) offset += writeSync(1, bytes, offset, bytes.length - offset);
}

// The matching hook timeouts in one settings file: every command that runs `claude.mjs`, with its
// numeric timeout or the mapped fallback.
function hookTimeout(hook: any, fallback: number): number | undefined {
  if (typeof hook?.command !== 'string' || !hook.command.includes('claude.mjs')) return undefined;
  const value =
    typeof hook.timeout === 'number' && Number.isFinite(hook.timeout) && hook.timeout > 0 ? hook.timeout : fallback;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function settingsTimeouts(file: string, name: string, fallback: number): number[] {
  let parsed: any;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  const hooks = parsed?.hooks?.[name];
  if (!Array.isArray(hooks)) return [];
  const values: number[] = [];
  for (const entry of hooks) {
    if (!Array.isArray(entry?.hooks)) continue;
    for (const hook of entry.hooks) {
      const value = hookTimeout(hook, fallback);
      if (value !== undefined) values.push(value);
    }
  }
  return values;
}

// The smallest timeout the session project's `.claude/settings.json` or `.claude/settings.local.json`
// gives this runtime's own hook, or undefined when no such entry exists. A missing or invalid timeout
// counts as 10 s at PreToolUse (the older mapped value) and as the mapped timeout elsewhere.
function configuredTimeout(name: string, env: NodeJS.ProcessEnv): number | undefined {
  const project = env.CLAUDE_PROJECT_DIR;
  if (!project) return undefined;
  const fallback = name === 'PreToolUse' ? 10 : CLAUDE_EVENTS[name];
  let smallest: number | undefined;
  for (const file of ['settings.json', 'settings.local.json']) {
    for (const value of settingsTimeouts(join(project, '.claude', file), name, fallback)) {
      smallest = smallest === undefined ? value : Math.min(smallest, value);
    }
  }
  return smallest;
}

// Close every runtime this process created, and the delegated copy's runtimes too. One failure does
// not skip the others; the caller only needs them settled.
export async function closeAll(opts: CleanupOpts = {}): Promise<void> {
  const calls = [...runtimes].map((rt) =>
    Promise.resolve()
      .then(() => rt.close(opts))
      .catch(() => {}),
  );
  if (typeof delegate?.closeAll === 'function') {
    const theirs = delegate.closeAll;
    calls.push(
      Promise.resolve()
        .then(() => theirs.call(delegate, opts))
        .catch(() => {}),
    );
  }
  await Promise.allSettled(calls);
}

// Delivers nothing more when the host signals the hook: release a result that was not written yet
// (bounded at 1 s), then close the runtimes with a 4.5 s cleanup deadline and exit 0.
export async function onSignal({
  pending: undelivered,
  closeAll: close,
  exit,
  clock,
}: {
  pending: { release: (() => Promise<void>) | null } | null;
  closeAll: (o: { cleanupDeadline: number }) => Promise<void>;
  exit: (code: number) => void;
  clock?: Clock;
}): Promise<void> {
  const release = undelivered?.release;
  if (release) {
    // The 1 s release bound runs on the given clock; the 4.5 s cleanup deadline stays real because it
    // is only exercised across processes (design D1, Context).
    const bound: Clock = clock ?? { now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout };
    await new Promise<void>((resolve) => {
      const t = bound.setTimer(resolve, 1000);
      Promise.resolve()
        .then(release)
        .catch(() => {})
        .finally(() => {
          bound.clearTimer(t);
          resolve();
        });
    });
  }
  await close({ cleanupDeadline: Date.now() + 4500 });
  exit(0);
}

// spawn(argv, {cwd, env, timeoutMs}) -> Promise<{code, signal, stdout, stderr, pgid}>
export function defaultSpawn(
  argv: string[],
  { cwd, env, timeoutMs }: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number } = {},
): Promise<SpawnRun> {
  return new Promise((resolve, reject) => {
    const child = spawnChild(argv[0] as string, argv.slice(1), {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const t = timeoutMs ? setTimeout(() => child.kill('SIGKILL'), timeoutMs) : null;
    child.stdout.on('data', (d: Buffer) => {
      stdout += d;
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d;
    });
    child.on('error', (err) => {
      if (t) clearTimeout(t);
      reject(err);
    });
    child.on('close', (code, signal) => {
      if (t) clearTimeout(t);
      resolve({ code, signal, stdout, stderr, pgid: child.pid });
    });
  });
}

// Without CLAUDE_PROJECT_DIR: the top level of the git checkout around payload.cwd, else that folder.
async function findRepoRoot(payload: any, { cwd, spawn }: { cwd: string; spawn: Spawn }): Promise<string> {
  const start = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : cwd;
  try {
    const r = await spawn(['git', 'rev-parse', '--show-toplevel'], { cwd: start, timeoutMs: GIT_TIMEOUT_MS });
    const top = r.code === 0 ? r.stdout.trim() : '';
    if (top) return top;
  } catch {}
  return start;
}

type GitDirs = { ok: true; top: string; common: string } | { ok: false; exited: boolean };

// `git rev-parse --show-toplevel --git-common-dir` in dir, as real paths. No --path-format: older git
// echoes an unknown option and exits 0. The common dir prints relative in a main checkout.
async function gitDirs(dir: string, spawn: Spawn): Promise<GitDirs> {
  let r: SpawnRun;
  try {
    r = await spawn(['git', 'rev-parse', '--show-toplevel', '--git-common-dir'], {
      cwd: dir,
      timeoutMs: GIT_TIMEOUT_MS,
    });
  } catch {
    return { ok: false, exited: false };
  }
  if (r.signal || r.code === null) return { ok: false, exited: false };
  if (r.code !== 0) return { ok: false, exited: true };
  const lines = r.stdout.split('\n').filter((l) => l !== '');
  if (lines.length !== 2) return { ok: false, exited: false };
  try {
    return {
      ok: true,
      top: realpathSync(resolve(dir, lines[0] as string)),
      common: realpathSync(resolve(dir, lines[1] as string)),
    };
  } catch {
    return { ok: false, exited: false };
  }
}

// The checkout this event belongs to (design D1): CLAUDE_PROJECT_DIR as given while the agent is in
// that checkout, the top level of payload.cwd when it is another worktree of the same repository,
// and `skip` when cwd is outside any checkout or in another repository. Whenever git cannot answer,
// CLAUDE_PROJECT_DIR is kept. Both git calls run in parallel, each bounded at GIT_TIMEOUT_MS.
async function resolveCheckout(
  payload: any,
  { cwd, env, spawn }: { cwd: string; env: NodeJS.ProcessEnv; spawn: Spawn },
): Promise<{ root: string } | { skip: true }> {
  const project = env.CLAUDE_PROJECT_DIR;
  if (!project) return { root: await findRepoRoot(payload, { cwd, spawn }) };
  const at = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : '';
  if (!at || at === project) return { root: project };
  const [here, home] = await Promise.all([gitDirs(at, spawn), gitDirs(project, spawn)]);
  if (!home.ok) return { root: project };
  if (!here.ok) return here.exited ? { skip: true } : { root: project };
  if (here.common !== home.common) return { skip: true };
  return here.top === home.top ? { root: project } : { root: spelledAs(at, here.top) };
}

// The ancestor of `at` whose real path is `top`, so a worktree reached through a symlink keeps the
// agent's spelling (edit paths are made repo-relative by string); `top` when none matches.
function spelledAs(at: string, top: string): string {
  for (let dir = resolve(at); ; dir = dirname(dir)) {
    try {
      if (realpathSync(dir) === top) return dir;
    } catch {}
    if (dirname(dir) === dir) return top;
  }
}

// Resolves once fn() settles or the deadline passes, whichever is first; never rejects.
function bounded(fn: () => unknown, until: number): () => Promise<void> {
  return () =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, Math.max(0, until - Date.now()));
      Promise.resolve()
        .then(fn)
        .catch(() => {})
        .finally(() => {
          clearTimeout(t);
          resolve();
        });
    });
}

const parse = (text: string): any => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

// The host and cleanup deadlines for this event: the host's own deadline when a delegating entry
// already computed one, else the resolved or mapped timeout. `configured` is read either way.
function hostDeadlines(
  name: string,
  {
    start,
    processStart,
    resolved,
    givenHostDeadline,
    env,
  }: {
    start: number;
    processStart: number | undefined;
    resolved: boolean;
    givenHostDeadline: number | undefined;
    env: NodeJS.ProcessEnv;
  },
): { hostDeadline: number; cleanupDeadline: number } {
  const base = processStart === undefined ? start : Math.min(start, processStart);
  const configured = configuredTimeout(name, env);
  const hostDeadline =
    givenHostDeadline ??
    (resolved
      ? start + (name === 'PreToolUse' ? 10000 : (CLAUDE_EVENTS[name] as number) * 1000)
      : base + Math.min(CLAUDE_EVENTS[name] as number, configured ?? Infinity) * 1000);
  return { hostDeadline, cleanupDeadline: hostDeadline - OUTPUT_MS };
}

// Another worktree of the same repository: its own copy handles the event (design D2). The listener
// reaches this copy's closeAll through the module-level delegate (design D4).
async function delegateToWorktree(
  repoRoot: string,
  opts: {
    stdin: unknown;
    cwd: string;
    env: NodeJS.ProcessEnv;
    spawn: Spawn;
    now: () => number;
    start: number;
    hostDeadline: number;
    empty: MainResult;
  },
): Promise<MainResult> {
  const entry = join(repoRoot, '.agents', 'harness', 'hook-runtime', 'claude.mjs');
  if (!existsSync(entry)) return opts.empty;
  const mod = await import(pathToFileURL(entry).href);
  if (typeof mod.main !== 'function') throw new Error(`${entry} exports no main`);
  delegate = mod;
  let first = true;
  const startClock = () => {
    if (!first) return opts.now();
    first = false;
    return opts.start;
  };
  return await mod.main({
    stdin: opts.stdin,
    cwd: opts.cwd,
    env: { ...opts.env, CLAUDE_PROJECT_DIR: repoRoot },
    spawn: opts.spawn,
    now: startClock,
    resolved: true,
    hostDeadline: opts.hostDeadline,
  });
}

// No installed handler wants this event: return before loading any handler (design D2).
function skipUnsubscribed(
  repoRoot: string,
  type: string,
  event: EventPayload,
  opts: { start: number; env: NodeJS.ProcessEnv; now: () => number; empty: MainResult },
): MainResult | null {
  if (type !== 'tool.before' && type !== 'tool.after') return null;
  if (anyHandlerWants(repoRoot, event)) return null;
  writeTrace(
    repoRoot,
    {
      event: type,
      processStart: performance.timeOrigin,
      receivedAt: opts.start,
      settledAt: opts.now(),
      skipped: 'no-subscriber',
      outcomes: {},
    },
    opts.env,
  );
  return opts.empty;
}

// Load the handlers, hand them to a runtime and dispatch. The orphaned record covers a throw between
// the load and the runtime owning them, so their workers do not keep an in-process caller alive.
// A root session start reports `harness.versions` beside the dispatch (design D2); the settings decide
// whether a request is made, and the finally awaits the send because `claude.mjs` exits after writing.
async function dispatchEvent(
  state: MainState,
  opts: {
    repoRoot: string;
    event: EventPayload;
    sessionId: string;
    agentId: string;
    hostDeadline: number;
    env: NodeJS.ProcessEnv;
    now: () => number;
    // The runtime's receipt time of the hook input (design D6).
    start: number;
  },
): Promise<number> {
  const report =
    opts.event.type === 'session.start'
      ? reportSessionStart({
          repoRoot: opts.repoRoot,
          host: HOST,
          sessionId: opts.sessionId,
          agentId: opts.agentId,
          afterCompact: opts.event.afterCompact,
          env: opts.env,
        })
      : null;
  try {
    const { handlers, problems } = await loadHandlers(opts.repoRoot);
    state.handlers = handlers;
    state.orphaned = handlers;
    const handlersLoadedAt = opts.now();
    const runtime = createRuntime({
      repoRoot: opts.repoRoot,
      host: HOST,
      handlers,
      problems,
      now: opts.now,
      env: opts.env,
    });
    runtimes.add(runtime);
    state.orphaned = undefined;
    state.merged = await runtime.dispatch(opts.event, {
      sessionId: opts.sessionId,
      agentId: opts.agentId,
      hostDeadline: opts.hostDeadline,
      workDeadline: opts.hostDeadline - HOST_MARGIN_MS,
      received: { receivedAt: opts.start },
      onArm: (handler, text, phase) => {
        if (text === null) delete slot.armed[handler];
        else slot.armed[handler] = text;
        // An observation for diagnostics: the armed slot is set before any subscriber runs.
        if (text !== null && ARM_CHANNEL.hasSubscribers) ARM_CHANNEL.publish({ handler, phase });
      },
    });
    return handlersLoadedAt;
  } finally {
    if (report) await report;
  }
}

// Write the trace and the merged result. The trace write and its now() read stay after `state.merged`
// was assigned, so a throw there still reaches the catch with the deny or release it holds.
async function toMainResult(
  state: MainState,
  opts: {
    name: string;
    start: number;
    handlersLoadedAt: number;
    repoRoot: string;
    env: NodeJS.ProcessEnv;
    now: () => number;
    cleanupDeadline: number;
    adapter: AdapterDeclaration;
  },
): Promise<MainResult> {
  const merged = state.merged as DispatchResult;
  writeTrace(
    opts.repoRoot,
    {
      event: state.type,
      processStart: performance.timeOrigin,
      receivedAt: opts.start,
      handlersLoadedAt: opts.handlersLoadedAt,
      settledAt: opts.now(),
      outcomes: merged.outcomes ?? {},
    },
    opts.env,
  );
  // The requirement check runs at session.start and adds a context line when something is missing.
  const missing = state.type === 'session.start' ? requirementNotice(opts.adapter, state.handlers ?? []) : null;
  if (missing) state.merged = { ...merged, notices: [...(merged.notices ?? []), missing] };
  const result = state.merged as DispatchResult;
  const out = toOutput(opts.name, result);
  const text = out ? JSON.stringify(out) : '';
  const written = out && typeof out.reason === 'string' && out.decision === 'block';
  if (!written && result.release) await bounded(result.release, opts.cleanupDeadline)();
  return {
    text,
    ack: written && result.ack ? bounded(result.ack, opts.cleanupDeadline) : null,
    release: written && result.release ? bounded(result.release, opts.cleanupDeadline) : null,
    cleanupDeadline: opts.cleanupDeadline,
    reports: result.reports,
  };
}

// Every failure path: release a block merged before the throw, close orphaned handlers, then answer
// with the merged deny, the armed deny, or the ordinary failure notice.
async function failureResult(
  state: MainState,
  opts: { err: unknown; empty: MainResult; name: string; cleanupDeadline: number },
): Promise<MainResult> {
  if (state.merged?.release) await bounded(state.merged.release, opts.cleanupDeadline)();
  if (state.orphaned) {
    await Promise.allSettled(
      state.orphaned.map((handler) =>
        Promise.resolve()
          .then(() => handler.close?.())
          .catch(() => {}),
      ),
    );
  }
  const reason = errText(opts.err);
  // A dispatch that already merged still has reports to send with its (failure) result.
  const reports = state.merged?.reports;
  // A deny the dispatch already merged is still the answer, even when the failure came later.
  if (typeof state.merged?.deny === 'string') {
    const out = toOutput(opts.name, state.merged);
    return {
      ...opts.empty,
      text: out ? JSON.stringify(out) : '',
      cleanupDeadline: opts.cleanupDeadline,
      reports,
    };
  }
  const armedNames = Object.keys(slot.armed).sort();
  if (armedNames.length) {
    const denial = `${armedNames.map((n) => slot.armed[n]).join('\n\n')}\n\nhook-runtime failed on tool.before: ${reason}`;
    const out = toOutput(opts.name, { deny: denial });
    return { ...opts.empty, text: out ? JSON.stringify(out) : '', cleanupDeadline: opts.cleanupDeadline, reports };
  }
  const out = toOutput(opts.name, { notices: [failureNotice('hook-runtime', state.type, reason)] });
  return { ...opts.empty, text: out ? JSON.stringify(out) : '', cleanupDeadline: opts.cleanupDeadline, reports };
}

// The usage recording a result carries: read after the output was written, on success and failure.
function withUsage(
  result: MainResult,
  opts: {
    mapped: { event: EventPayload; sessionId: string; agentId: string } | null;
    payload: Record<string, unknown>;
    repoRoot: string;
    env: NodeJS.ProcessEnv;
    now: () => number;
  },
): MainResult {
  const { mapped, ...turn } = opts;
  if (!mapped) return result;
  const { event, sessionId, agentId } = mapped;
  if (event.type === 'turn.end') return { ...result, usage: () => claudeUsage({ ...turn, sessionId, agentId }) };
  if (event.type !== 'session.start' || agentId !== 'main' || event.afterCompact) return result;
  return { ...result, usage: () => pruneClaudeUsage(turn.repoRoot, sessionId, turn.now()) };
}

// main({stdin, cwd, env, spawn, now, adapter}) -> {text, ack, release, cleanupDeadline}. `ack`
// is called once `text` was written, `release` when it could not be; both are bounded by
// cleanupDeadline.
export async function main({
  stdin,
  cwd = process.cwd(),
  env = process.env,
  spawn = defaultSpawn,
  now = Date.now,
  adapter = ADAPTER,
  resolved = false,
  processStart,
  hostDeadline: givenHostDeadline,
}: {
  stdin?: unknown;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  spawn?: Spawn;
  now?: () => number;
  adapter?: AdapterDeclaration;
  resolved?: boolean; // addition: CLAUDE_PROJECT_DIR is already the agent's checkout
  processStart?: number; // epoch ms of process start, from performance.timeOrigin in the script
  hostDeadline?: number; // epoch ms a delegating entry already computed
} = {}): Promise<MainResult> {
  // A fresh in-process run starts with no armed texts: a previous run's deny must never leak.
  if (!resolved) {
    slot.armed = {};
    slot.written = false;
  }
  // Keep this the first now() call: a delegating entry passes a clock whose first reading is the
  // moment it received the event.
  const start = now();
  const empty: MainResult = { text: '', ack: null, release: null, cleanupDeadline: start };
  const payload = parse(String(stdin ?? ''));
  const name = payload?.hook_event_name;
  if (!Object.hasOwn(CLAUDE_EVENTS, name ?? '')) return empty;
  const { hostDeadline, cleanupDeadline } = hostDeadlines(name, {
    start,
    processStart,
    resolved,
    givenHostDeadline,
    env,
  });
  // One record for the values the catch reads. `type` starts as the generic event name; handlers are
  // orphaned only between the load and the runtime that owns them.
  const state: MainState = { merged: undefined, type: 'event', orphaned: undefined, handlers: undefined };
  // The turn end whose usage is recorded, once the event is mapped to this copy's checkout.
  const turn: Parameters<typeof withUsage>[1] = { mapped: null, payload, repoRoot: '', env, now };
  try {
    const found =
      resolved && env.CLAUDE_PROJECT_DIR
        ? { root: env.CLAUDE_PROJECT_DIR }
        : await resolveCheckout(payload, { cwd, env, spawn });
    if ('skip' in found) return empty;
    const repoRoot = found.root;
    const mapped = toEvent(payload, repoRoot);
    if (!mapped) return empty;
    state.type = mapped.event.type;
    if (env.CLAUDE_PROJECT_DIR && repoRoot !== env.CLAUDE_PROJECT_DIR) {
      return await delegateToWorktree(repoRoot, { stdin, cwd, env, spawn, now, start, hostDeadline, empty });
    }
    const skipped = skipUnsubscribed(repoRoot, state.type, mapped.event, { start, env, now, empty });
    if (skipped) return skipped;
    Object.assign(turn, { mapped, repoRoot });
    const handlersLoadedAt = await dispatchEvent(state, {
      repoRoot,
      event: mapped.event,
      sessionId: mapped.sessionId,
      agentId: mapped.agentId,
      hostDeadline,
      env,
      now,
      start,
    });
    const done = await toMainResult(state, {
      name,
      start,
      handlersLoadedAt,
      repoRoot,
      env,
      now,
      cleanupDeadline,
      adapter,
    });
    return withUsage(done, turn);
  } catch (err) {
    return withUsage(await failureResult(state, { err, empty, name, cleanupDeadline }), turn);
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

// The handler reports go out first; reading transcripts afterwards cannot make their deadline pass.
function sendAll(result: Pick<MainResult, 'reports' | 'usage'>): void {
  startSender(result.reports);
  // One sender per usage report: each already holds no more than one send takes.
  for (const report of result.usage?.() ?? []) startSender([report]);
}

async function runAsScript(): Promise<void> {
  // Installed before stdin is read, so a host that signals a stuck hook still cleans up. Only the
  // script installs them: main() in process stays listener-free.
  const onSignalEvent = () => {
    if (signalled) {
      process.exit(0);
      return;
    }
    signalled = true;
    // As soon as a signal arrives, an armed call is a deny: write it before the release and close.
    const armed = crashOutput(slot);
    if (armed) {
      try {
        emit(armed);
      } catch {}
    }
    const undelivered = pending;
    pending = null;
    setTimeout(() => process.exit(0), 5000);
    onSignal({ pending: undelivered, closeAll, exit: (code) => process.exit(code) }).catch(() => process.exit(0));
  };
  for (const sig of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.on(sig, onSignalEvent);

  let result: Pick<MainResult, 'text' | 'ack' | 'release' | 'reports' | 'usage'> = {
    text: '',
    ack: null,
    release: null,
  };
  try {
    result = await main({ stdin: await readStdin(), processStart: performance.timeOrigin });
  } catch (err) {
    const armed = crashOutput({ ...slot, reason: errText(err) });
    if (armed) {
      try {
        emit(armed);
      } catch {}
    }
  }
  // The listener released the undelivered result and owns the exit (design D4).
  if (signalled) return;
  pending = { release: result.release };
  const finish = async (err?: unknown) => {
    const undelivered = pending;
    pending = null;
    if (signalled) return;
    try {
      if (err) await undelivered?.release?.();
      else await result.ack?.();
    } catch {}
    // A signal arrived while the ack ran: the listener's closeAll still has to finish.
    if (signalled) return;
    process.exit(0);
  };
  if (!result.text) {
    // Nothing to write is still a delivered (empty) result: the reports go out after it.
    if (!signalled) sendAll(result);
    return finish();
  }
  try {
    emit(result.text);
    // The result reached the host: the detached sender starts now, before the ack runs (design D3a).
    if (!signalled) sendAll(result);
    finish();
  } catch (err) {
    finish(err);
  }
}

const isScript = (() => {
  try {
    return process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isScript) {
  const crash = (err: unknown) => {
    const armed = crashOutput({ ...slot, reason: errText(err) });
    if (armed) {
      try {
        emit(armed);
      } catch {}
    }
    process.exit(0);
  };
  process.on('uncaughtException', crash);
  process.on('unhandledRejection', crash);
  runAsScript();
}
