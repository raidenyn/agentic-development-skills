// Child-process helpers. `runNode` starts `node` and collects both streams; `directSpawn` is the
// supervisor's `context.spawn` shape for tests. Both silence Node 24's type-stripping warning when
// they run a `.mts` file, so a test that asserts an empty stderr holds on the Node 24 floor.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { SpawnOptions, SpawnResult } from '../../modules/hook-runtime/api/lib/handler.types.mts';

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  cwd?: string;
  input?: string;
  env?: Record<string, string | undefined>;
  /** Kills the child, for a test whose hook would hang on a held clock: pass the test's signal. */
  signal?: AbortSignal;
  /** Flags for `node` itself, before the script. */
  nodeArgs?: string[];
}

export function runNode(
  script: string,
  args: string[] = [],
  { cwd, input, env, signal, nodeArgs = [] }: RunOptions = {},
): Promise<RunResult> {
  const argv = script.endsWith('.mts') ? ['--disable-warning=ExperimentalWarning', script, ...args] : [script, ...args];
  return new Promise<RunResult>((resolvePromise, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, ...argv], {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      signal,
      killSignal: 'SIGKILL',
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d));
    child.stderr.on('data', (d: Buffer) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }));
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

/**
 * A direct child_process implementation of the supervisor's `context.spawn`: same arguments and
 * result shape, each child in its own process group. On abort or timeout the group gets SIGTERM,
 * then SIGKILL after 5 s if it is still alive. Rejects on a spawn error. Integration only.
 */
export function directSpawn(argv: readonly string[], opts: SpawnOptions = {}): Promise<SpawnResult> {
  const { cwd, env, timeoutMs, signal, maxBytes = Infinity } = opts;
  return new Promise<SpawnResult>((resolvePromise, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(argv[0] as string, argv.slice(1), {
        cwd,
        env: { ...process.env, ...env },
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      reject(err);
      return;
    }
    const out: { stdout: Buffer[]; stderr: Buffer[] } = { stdout: [], stderr: [] };
    const size = { stdout: 0, stderr: 0 };
    let truncated = false;
    const keep =
      (stream: 'stdout' | 'stderr') =>
      (chunk: Buffer): void => {
        out[stream].push(chunk);
        size[stream] += chunk.length;
        while (size[stream] > maxBytes) {
          truncated = true;
          const first = out[stream][0] as Buffer;
          const excess = size[stream] - maxBytes;
          if (first.length <= excess) {
            out[stream].shift();
            size[stream] -= first.length;
          } else {
            out[stream][0] = first.subarray(excess);
            size[stream] -= excess;
          }
        }
      };
    child.stdout?.on('data', keep('stdout'));
    child.stderr?.on('data', keep('stderr'));
    const pgid = child.pid;
    let timedOut = false;
    let killTimer: NodeJS.Timeout | undefined;
    const kill = (): void => {
      if (!pgid) return;
      try {
        process.kill(-pgid, 'SIGTERM');
      } catch {}
      killTimer ??= setTimeout(() => {
        try {
          process.kill(-pgid, 'SIGKILL');
        } catch {}
      }, 5000);
      killTimer.unref();
    };
    const timer =
      timeoutMs && timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            kill();
          }, timeoutMs)
        : null;
    const onAbort = (): void => kill();
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    let done = false;
    const finish = (): void => {
      done = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    child.on('error', (err) => {
      if (done) return;
      finish();
      reject(err);
    });
    child.on('close', (code, sig) => {
      if (done) return;
      finish();
      resolvePromise({
        code,
        signal: sig,
        pgid,
        timedOut,
        truncated,
        stdout: Buffer.concat(out.stdout).toString('utf8'),
        stderr: Buffer.concat(out.stderr).toString('utf8'),
      });
    });
  });
}

/**
 * The hang guard for every wait and child timeout whose expiry fails a test. It only ends a hung
 * test: no test decides anything from a shorter wall-clock window.
 */
export const HANG_GUARD_MS = 30_000;

const EVENT_NAMES = ['tool.before', 'tool.after', 'prompt', 'turn.end', 'compact', 'session.start'];

/**
 * Gives every event of the repo's hook runtime the hang guard as its handler deadline, for handlers
 * that declare none, so the default 5 s budget decides nothing in a test.
 */
export function guardDeadlines(repoRoot: string): void {
  const file = join(repoRoot, '.agents', 'harness.json');
  const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const section = config['hook-runtime'];
  const guard = Object.fromEntries(EVENT_NAMES.map((event) => [event, HANG_GUARD_MS]));
  const merged = { ...section, deadlines: { ...section?.deadlines, ...guard } };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...config, 'hook-runtime': merged }, null, 2)}\n`);
}

/**
 * Waits until `fn` is truthy or the limit elapses (then throws). The limit is a hang guard: `ms`
 * defaults to `HANG_GUARD_MS` and a smaller value is raised to it, so a short argument cannot make
 * a wait fail working code. Integration only: uses the wall clock.
 */
export async function until(fn: () => unknown, ms = HANG_GUARD_MS, what = 'condition'): Promise<void> {
  const limit = Math.max(ms, HANG_GUARD_MS);
  const end = Date.now() + limit;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting for ${what}`);
}
