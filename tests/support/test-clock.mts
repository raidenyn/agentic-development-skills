// A test-only clock for hooks a test cannot hand a fake clock: a preload a spawned `node` gets
// through `NODE_OPTIONS` (its worker threads and child `node` processes inherit it), so no shipped
// budget decides a test by wall-clock time.
//
// - slow: time runs `SLOW_FACTOR` times slower and long timers are as many times longer, so no budget
//   expires before the real work finishes.
// - held: time stands still and long timers and `AbortSignal.timeout`s wait. After it has seen a checkpoint, the test moves the
//   clock: `advance(file, ms)` jumps `ms` ahead and stays held, so only what is due by then expires;
//   `release(file, ms)` jumps and lets time run at its real speed. A thread sees the move between two
//   turns of its event loop, never within one. So a checkpoint written by a child process also
//   proves that every timer the hook sets in the turn that starts the child is armed before time moves.
//
// Patched: `Date.now`, `setTimeout`, `clearTimeout` and the `timeout` option of `child_process`, the
// clocks and limits the shipped budgets read; and `performance.timeOrigin`, so that no process reads
// a `Date.now` from before its own start. A timer or limit shorter than `LONG_TIMER_MS` keeps its
// real length, so poll and retry loops keep their pace. A `child_process` limit is enforced by the
// system, so it is stretched `SLOW_FACTOR` times in both modes and cannot be advanced to.
// Not patched: `performance.now` (only a recorded duration), `new Date()`, `setInterval` and
// `node:timers` imports; and, on the slow clock, `AbortSignal.timeout` (the telemetry send, which has
// its own test budget).
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { WorkerOptions } from 'node:worker_threads';

export const SLOW_FACTOR = 100;
export const LONG_TIMER_MS = 500;
const MAX_TIMER_MS = 2 ** 31 - 1;
const POLL_MS = 10;

const MODE = 'AGENT_HARNESS_TEST_CLOCK';
const EPOCH = 'AGENT_HARNESS_TEST_CLOCK_EPOCH';
const RELEASE = 'AGENT_HARNESS_TEST_CLOCK_RELEASE';

type Fn = (...args: unknown[]) => void;
type Handle = { hasRef?: () => boolean; unref?: () => unknown };

/** The globals the clock patches; a unit test passes its own. */
export interface ClockTarget {
  Date: { now: () => number };
  setTimeout: (fn: Fn, ms?: number, ...args: unknown[]) => any;
  clearTimeout: (handle: any) => void;
  setInterval: (fn: Fn, ms: number) => any;
  performance: { timeOrigin: number };
  AbortSignal: { timeout: (ms: number) => AbortSignal };
}

const longer = (ms: number | undefined): number | undefined =>
  ms !== undefined && ms >= LONG_TIMER_MS ? Math.min(ms * SLOW_FACTOR, MAX_TIMER_MS) : ms;

const CHILD_CALLS = ['exec', 'execFile', 'execFileSync', 'execSync', 'spawn', 'spawnSync'] as const;

/** The `child_process` functions the limits are read by; a unit test passes its own. */
export type ChildModule = Partial<Record<(typeof CHILD_CALLS)[number], any>>;

// The one plain-object argument with a `timeout` is the options; a long one is stretched in a copy.
function stretchOptions(arg: unknown): unknown {
  if (typeof arg !== 'object' || arg === null || Array.isArray(arg)) return arg;
  const { timeout } = arg as { timeout?: unknown };
  return typeof timeout === 'number' && timeout >= LONG_TIMER_MS ? { ...arg, timeout: longer(timeout) } : arg;
}

/** Stretches the long `timeout` option of every call that starts a program. Returns the restore. */
export function stretchLimits(module: ChildModule): () => void {
  const saved = CHILD_CALLS.filter((name) => module[name]).map((name) => [name, module[name]] as const);
  // A proxy keeps what hangs on the function, such as `util.promisify.custom`.
  for (const [name, fn] of saved)
    module[name] = new Proxy(fn, {
      apply: (call, self, args) => Reflect.apply(call, self, args.map(stretchOptions)),
    });
  return () => {
    for (const [name, fn] of saved) module[name] = fn;
  };
}

const require = createRequire(import.meta.url);

/** `stretchLimits` on the real module, visible to the named imports of ESM code. */
function patchChildProcess(): void {
  stretchLimits(require('node:child_process') as ChildModule);
  syncBuiltinESMExports();
}

// Imported with this query, the module stretches the limits and leaves the clock alone. It needs no
// env variable, so a worker's `env` option is left as given, `SHARE_ENV` included.
const LIMITS = '?limits';
const limitsImport = (): string => `--import=${import.meta.url.split('?')[0]}${LIMITS}`;

// The flags of this process a worker accepts in `execArgv`. Under `node --test` on Node 26 the rest
// make it throw ERR_WORKER_INVALID_EXEC_ARGV.
const WORKER_FLAG =
  /^--(import|require|loader|conditions|disable-warning|experimental-|enable-source-maps|no-warnings)/;
const TAKES_VALUE = new Set(['--import', '--require', '--loader', '--conditions', '--disable-warning']);

/** `process.execArgv` cut to what a worker accepts, with relative module paths made absolute. */
export function inheritedExecArgv(argv: readonly string[], cwd: string): string[] {
  const absolute = (value: string): string => (value.startsWith('.') ? pathToFileURL(resolve(cwd, value)).href : value);
  const kept: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (!WORKER_FLAG.test(arg)) continue;
    const [flag, ...value] = arg.split('=');
    if (value.length) kept.push(`${flag}=${absolute(value.join('='))}`);
    else if (TAKES_VALUE.has(arg)) kept.push(arg, absolute(argv[++i] as string));
    else kept.push(arg);
  }
  return kept;
}

/**
 * Stretches the child process limits of this process and of the workers it starts from now on, for a
 * test that runs shipped code itself: a worker started this late gets no preload from `NODE_OPTIONS`.
 */
export function stretchChildTimeouts(): void {
  const threads = require('node:worker_threads') as typeof import('node:worker_threads');
  const inherited = inheritedExecArgv(process.execArgv, process.cwd());
  threads.Worker = class extends threads.Worker {
    constructor(filename: string | URL, options: WorkerOptions = {}) {
      super(filename, { ...options, execArgv: [...(options.execArgv ?? inherited), limitsImport()] });
    }
  };
  patchChildProcess();
}

function originals(target: ClockTarget): () => void {
  const now = target.Date.now;
  const { setTimeout: set, clearTimeout: clear } = target;
  const { timeout } = target.AbortSignal;
  return () => {
    target.AbortSignal.timeout = timeout;
    target.Date.now = now;
    target.setTimeout = set;
    target.clearTimeout = clear;
  };
}

/**
 * Puts the start of this process on the patched clock, and returns the restore. The clock reads less
 * than the real start in the process that fixed the epoch, a fraction of a ms after it, and far less
 * in a child that inherits it. `Date.now` is not raised to the start instead: a child must agree with
 * its parent about the deadlines it is given.
 */
function alignTimeOrigin(target: ClockTarget): () => void {
  const { performance } = target;
  const own = Object.getOwnPropertyDescriptor(performance, 'timeOrigin');
  const value = Math.min(performance.timeOrigin, target.Date.now());
  Object.defineProperty(performance, 'timeOrigin', { configurable: true, value });
  return () => {
    if (own) Object.defineProperty(performance, 'timeOrigin', own);
    else delete (performance as { timeOrigin?: number }).timeOrigin;
  };
}

/**
 * Multiplies the long timers of this thread only and leaves `Date.now` real, for a test that loads
 * handler workers in its own process: the load budget is a timer of this thread. Returns the restore.
 */
export function stretchTimers(target: ClockTarget = globalThis as unknown as ClockTarget): () => void {
  const restore = originals(target);
  const set = target.setTimeout;
  target.setTimeout = (fn, ms, ...args) => set(fn, longer(ms), ...args);
  return restore;
}

/** Runs `fn` with this thread's long timers stretched. */
export async function withStretchedTimers<T>(fn: () => T): Promise<Awaited<T>> {
  const restore = stretchTimers();
  try {
    return await fn();
  } finally {
    restore();
  }
}

export function installSlow(target: ClockTarget, epoch: number): () => void {
  const restore = stretchTimers(target);
  const now = target.Date.now.bind(target.Date);
  target.Date.now = () => epoch + Math.floor((now() - epoch) / SLOW_FACTOR);
  const restoreOrigin = alignTimeOrigin(target);
  return () => {
    restoreOrigin();
    restore();
  };
}

interface Move {
  /** Total ms the clock has jumped since the epoch. */
  ms: number;
  /** Real time of the release, or 0 while the clock stays held. */
  at: number;
}

interface Held {
  fn: Fn;
  /** When it expires, in ms after the epoch. */
  due: number;
  args: unknown[];
}

/** An `AbortSignal.timeout` on the clock's own timers, unref'd as the real one is. */
function holdAbortTimeouts(target: ClockTarget): void {
  const native = target.AbortSignal.timeout;
  target.AbortSignal.timeout = (ms) => {
    // The real one rejects a fraction or a delay out of range; let it, so no test accepts what would throw.
    if (!(Number.isInteger(ms) && ms >= LONG_TIMER_MS && ms <= 2 ** 32 - 1)) return native.call(target.AbortSignal, ms);
    const controller = new AbortController();
    const abort = () => controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    target.setTimeout(abort, ms).unref?.();
    return controller.signal;
  };
}

/** `read` returns what `advance` or `release` wrote last, or null before the first of them. */
export function installHeld(target: ClockTarget, epoch: number, read: () => string | null): () => void {
  const restore = originals(target);
  const now = target.Date.now.bind(target.Date);
  const { setTimeout: set, clearTimeout: clear } = target;
  const held = new Map<Handle, Held>();
  const replaced = new Map<Handle, unknown>();
  let move: Move = { ms: 0, at: 0 };

  const passed = (): number => move.ms + (move.at ? now() - move.at : 0);
  const resume = (handle: Handle, timer: Held): void => {
    const ref = handle.hasRef?.() ?? true;
    held.delete(handle);
    clear(handle);
    const next = set(timer.fn, Math.max(0, timer.due - passed()), ...timer.args);
    if (!ref) next.unref?.();
    replaced.set(handle, next);
  };
  const check = (): void => {
    if (move.at) return;
    const text = read();
    if (text === null) return;
    const [ms, at] = text.split(' ').map(Number) as [number, number];
    if (ms === move.ms && at === move.at) return;
    move = { ms, at };
    // Earliest first: timers that are all due now then fire in the order they would have.
    for (const [handle, timer] of [...held].sort((a, b) => a[1].due - b[1].due)) {
      if (at || timer.due <= ms) resume(handle, timer);
    }
  };

  // Only here and in the interval below, never in `Date.now` or `setTimeout`: see the header.
  check();
  target.Date.now = () => epoch + passed();
  target.setTimeout = (fn, ms, ...args) => {
    if (move.at || ms === undefined || !(ms >= LONG_TIMER_MS)) return set(fn, ms, ...args);
    const handle = set(fn, MAX_TIMER_MS, ...args);
    held.set(handle, { fn, due: move.ms + ms, args });
    return handle;
  };
  target.clearTimeout = (handle) => {
    held.delete(handle);
    clear(handle);
    if (replaced.has(handle)) clear(replaced.get(handle));
  };
  holdAbortTimeouts(target);
  target.setInterval(check, POLL_MS).unref?.();
  const restoreOrigin = alignTimeOrigin(target);
  return () => {
    restoreOrigin();
    restore();
  };
}

function preloadEnv(mode: 'slow' | 'held', releaseFile: string): Record<string, string> {
  const options = [process.env.NODE_OPTIONS, '--disable-warning=ExperimentalWarning', `--import=${import.meta.url}`];
  return {
    NODE_OPTIONS: options.filter(Boolean).join(' '),
    [MODE]: mode,
    [RELEASE]: releaseFile,
    [EPOCH]: '',
  };
}

/** The env that only stretches the child process limits, for a spawned program that keeps its clock. */
export const childLimitsEnv = (): Record<string, string> => ({
  NODE_OPTIONS: [process.env.NODE_OPTIONS, '--disable-warning=ExperimentalWarning', limitsImport()]
    .filter(Boolean)
    .join(' '),
});

/** The env that runs a spawned hook on the slow clock. */
export const slowClockEnv = (): Record<string, string> => preloadEnv('slow', '');

/** The env that runs a spawned hook on the held clock, released through `file`. */
export const heldClockEnv = (file: string): Record<string, string> => preloadEnv('held', file);

function write(file: string, ms: number, at: number): void {
  writeFileSync(`${file}.tmp`, `${ms} ${at}`);
  renameSync(`${file}.tmp`, file);
}

/** Jumps a held clock to `ms` after its start and keeps it held. Call it only after a checkpoint. */
export const advance = (file: string, ms: number): void => write(file, ms, 0);

/** Jumps a held clock to `ms` after its start and lets it run. Call it only after a checkpoint. */
export const release = (file: string, ms: number): void => write(file, ms, Date.now());

function readRelease(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function preload(mode: string): void {
  patchChildProcess();
  // The first process to load this fixes the epoch for every thread and child it starts.
  const epoch = Number(process.env[EPOCH]) || Math.floor(performance.timeOrigin);
  process.env[EPOCH] = String(epoch);
  const target = globalThis as unknown as ClockTarget;
  if (mode === 'slow') installSlow(target, epoch);
  else installHeld(target, epoch, () => readRelease(process.env[RELEASE] as string));
}

if (import.meta.url.endsWith(LIMITS)) patchChildProcess();
else if (process.env[MODE]) preload(process.env[MODE]);
