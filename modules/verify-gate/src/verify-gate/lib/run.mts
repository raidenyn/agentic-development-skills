// Runs the verify command (design D5 "Every run", D3 "Cleanup"). The process is started through the
// injected `spawn` (the supervisor's `context.spawn` in a worker), which puts it in its own process
// group and sends the group SIGTERM when its `signal` aborts. runCommand owns the schedule after
// that: SIGKILL to the group after min(5 s, cleanupDeadline - now - 1 s), counted from the SIGTERM
// and not cancelled when the leader exits, and it resolves only once the group is empty.

import type { SpawnOptions, SpawnResult, WorkerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { Clock } from './clock.types.mts';

export type ExitKind = 'spawn-error' | 'aborted' | 'timeout' | 'signal' | 'exit';
export interface RunOptions {
  spawn: WorkerContext['spawn'];
  argv: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  signal?: AbortSignal;
  deadline?: number;
  cleanupDeadline?: number;
  maxBytes?: number;
  tailLines?: number;
  /** The run's timers and readings; absent uses the real functions read per call. */
  clock?: Clock;
}
export interface RunResult {
  code: number | null;
  exitKind: ExitKind;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  spawnError: string | null;
  tail: string;
}

const KILL_AFTER_MS = 5000;
const CONFIRM_MS = 1000;
const POLL_MS = 50;
const MAX_TIMER_MS = 2 ** 31 - 1;

// The real clock, built per call so a test that replaces Date.now or the timer functions is seen.
const realClock = (): Clock => ({ now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout });

const sleep = (ms: number, clock: Clock) => new Promise<void>((r) => clock.setTimer(() => r(), ms));
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function signalGroup(pgid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(-pgid, sig);
  } catch {}
}

// Waits until the group is empty. `killStart` is when SIGTERM went out (null after a normal exit,
// in which case leftover members get SIGTERM now). The wait is bounded by the cleanup deadline, or
// by 1 s after SIGKILL when that is later, so a member the kernel cannot reap never hangs the gate.
async function settleGroup(
  pgid: number,
  killStart: number | null,
  cleanupDeadline: number | undefined,
  clock: Clock,
): Promise<void> {
  if (!groupAlive(pgid)) return;
  if (killStart === null) {
    killStart = clock.now();
    signalGroup(pgid, 'SIGTERM');
  }
  const room = Number.isFinite(cleanupDeadline) ? cleanupDeadline! - killStart - CONFIRM_MS : KILL_AFTER_MS;
  const killAt = killStart + Math.max(0, Math.min(KILL_AFTER_MS, room));
  const giveUpAt = Math.max(
    killAt + CONFIRM_MS,
    Number.isFinite(cleanupDeadline) ? cleanupDeadline! : killAt + KILL_AFTER_MS,
  );
  let killed = false;
  while (groupAlive(pgid) && clock.now() < giveUpAt) {
    if (!killed && clock.now() >= killAt) {
      signalGroup(pgid, 'SIGKILL');
      killed = true;
      continue;
    }
    await sleep(Math.max(1, Math.min(POLL_MS, killed ? POLL_MS : killAt - clock.now())), clock);
  }
}

// The last `maxBytes` of the output, then its last `tailLines` lines. stdout comes before stderr,
// because the supervisor's spawn keeps the two streams apart.
function tailOf(stdout: string, stderr: string, maxBytes: number, tailLines: number): string {
  let text = stdout && stderr && !stdout.endsWith('\n') ? `${stdout}\n${stderr}` : `${stdout}${stderr}`;
  const buf = Buffer.from(text, 'utf8');
  if (buf.length > maxBytes) text = buf.subarray(buf.length - maxBytes).toString('utf8');
  const lines = text.split('\n');
  const endsWithNewline = lines.at(-1) === '';
  if (endsWithNewline) lines.pop();
  const kept = lines.slice(-tailLines).join('\n');
  return endsWithNewline && kept ? `${kept}\n` : kept;
}

interface RunState {
  reason: string | null;
  killStart: number | null;
}

function stopWith(state: RunState, ctl: AbortController, why: string, clock: Clock): void {
  if (state.reason) return;
  state.reason = why;
  state.killStart = clock.now();
  ctl.abort(new Error(why));
}

// The run's time budget: the smaller of the timeout and the time left before the hook deadline.
function runLimit(timeoutMs: number | undefined, deadline: number | undefined, clock: Clock): number {
  return Math.min(
    Number.isFinite(timeoutMs) && timeoutMs! > 0 ? timeoutMs! : Infinity,
    Number.isFinite(deadline) ? deadline! - clock.now() : Infinity,
  );
}

function startTimer(stop: (why: string) => void, limit: number, clock: Clock): unknown {
  return Number.isFinite(limit)
    ? clock.setTimer(() => stop('timeout'), Math.min(MAX_TIMER_MS, Math.max(0, limit)))
    : null;
}

const spawnTimeoutMs = (limit: number): number | undefined =>
  Number.isFinite(limit) ? Math.max(1, Math.ceil(limit)) : undefined;

async function spawnResult(
  spawn: RunOptions['spawn'],
  argv: string[],
  opts: SpawnOptions,
): Promise<{ res: SpawnResult | null; spawnError: string | null }> {
  try {
    return { res: await spawn(argv, opts), spawnError: null };
  } catch (err) {
    return { res: null, spawnError: `could not start ${argv?.[0]}: ${errText(err)}` };
  }
}

function exitKindOf(spawnError: string | null, reason: string | null, res: SpawnResult | null): ExitKind {
  if (spawnError !== null) return 'spawn-error';
  if (reason === 'aborted') return 'aborted';
  if (reason === 'timeout') return 'timeout';
  if (res!.signal) return 'signal';
  return 'exit';
}

export async function runCommand({
  spawn,
  argv,
  cwd,
  env,
  timeoutMs,
  signal,
  deadline,
  cleanupDeadline,
  maxBytes = 1048576,
  tailLines = 60,
  clock = realClock(),
}: RunOptions): Promise<RunResult> {
  const ctl = new AbortController();
  const state: RunState = { reason: null, killStart: null };
  const stop = (why: string) => stopWith(state, ctl, why, clock);
  const limit = runLimit(timeoutMs, deadline, clock);
  const timer = startTimer(stop, limit, clock);
  const onAbort = () => stop('aborted');
  if (signal?.aborted) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });

  const { res, spawnError } = await spawnResult(spawn, argv, {
    cwd,
    env,
    signal: ctl.signal,
    maxBytes,
    timeoutMs: spawnTimeoutMs(limit),
  });
  clock.clearTimer(timer);
  signal?.removeEventListener('abort', onAbort);
  if (res?.timedOut && !state.reason) {
    state.reason = 'timeout';
    state.killStart = clock.now();
  }
  if (res?.pgid) await settleGroup(res.pgid, state.killStart, cleanupDeadline, clock);

  const exitKind = exitKindOf(spawnError, state.reason, res);
  return {
    code: res?.code ?? null,
    exitKind,
    signal: res?.signal ?? null,
    timedOut: exitKind === 'timeout',
    spawnError,
    tail: res ? tailOf(res.stdout ?? '', res.stderr ?? '', maxBytes, tailLines) : '',
  };
}
