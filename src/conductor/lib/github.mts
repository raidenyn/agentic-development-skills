import { execFile } from 'node:child_process';
import type { CallResult, Caller, ExecError, ExecFile } from './conductor.types.mts';

const MAX_BUFFER = 16 * 1024 * 1024;
const SETTLE_MS = 100;
const STDERR_LIMIT = 300;
const LIMITS = { gh: 60_000, git: 15_000, t3: 30_000 } as const;

export class CommandError extends Error {}

// The CallResult of one finished `execFile`.
function toResult(file: string, error: ExecError, stdout: string, stderr: string): CallResult {
  const result: CallResult = { code: 0, stdout, stderr, timedOut: false };
  if (error === null) return result;
  result.code = typeof error.code === 'number' ? error.code : null;
  result.timedOut = error.killed === true;
  if (typeof error.code === 'string') result.error = error.code === 'ENOENT' ? `spawn ${file} ENOENT` : error.message;
  return result;
}

/** One async child per call, `GH_PROMPT_DISABLED=1`, `GIT_TERMINAL_PROMPT=0`, killed at `timeoutMs`; never rejects. */
export function commandCaller(file: 'gh' | 'git' | 't3', defaultTimeoutMs: number, exec: ExecFile = execFile): Caller {
  return (args, opts = {}) => {
    const timeoutMs = opts.timeoutMs ?? defaultTimeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut: CallResult = { code: null, stdout: '', stderr: '', timedOut: true };
    const settle = new Promise<CallResult>((resolve) => {
      timer = setTimeout(resolve, timeoutMs + SETTLE_MS, timedOut);
    });
    const run = new Promise<CallResult>((resolve) => {
      const env = { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' };
      const options = { cwd: opts.cwd, env, timeout: timeoutMs, maxBuffer: MAX_BUFFER, encoding: 'utf8' as const };
      try {
        const child = exec(file, [...args], options, (error, stdout, stderr) => {
          resolve(toResult(file, error as ExecError, String(stdout), String(stderr)));
        });
        if (opts.input !== undefined) {
          // A child that exits without reading its input raises EPIPE here; the exit code still comes by the callback.
          child.stdin?.on('error', () => {});
          child.stdin?.end(opts.input);
        }
      } catch (error) {
        resolve({ ...timedOut, timedOut: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    return Promise.race([run, settle]).finally(() => clearTimeout(timer));
  };
}

export const ghCaller = (exec?: ExecFile): Caller => commandCaller('gh', LIMITS.gh, exec);
export const gitCaller = (exec?: ExecFile): Caller => commandCaller('git', LIMITS.git, exec);
export const t3Caller = (exec?: ExecFile): Caller => commandCaller('t3', LIMITS.t3, exec);

const SECRETS = [
  /[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@\S*/gi,
  /\bgh[pousr]_\w+/g,
  /\bgithub_pat_\w+/g,
  /Authorization:[^\n]*/gi,
];

/** Credentials URLs, `gh[pousr]_…`, `github_pat_…` and `Authorization:` lines → `[redacted]`; then cut to 300 characters. */
export function redact(text: string): string {
  let out = text;
  for (const pattern of SECRETS) out = out.replace(pattern, '[redacted]');
  return out.slice(0, STDERR_LIMIT);
}

/** Throws CommandError(`<name>: exit <code>[ (time limit)]: <redacted stderr>`). */
export function fail(name: string, r: CallResult): never {
  const limit = r.timedOut ? ' (time limit)' : '';
  throw new CommandError(`${name}: exit ${r.code}${limit}: ${redact((r.stderr || r.error || '').trim())}`);
}

export function decodeJson(name: string, r: CallResult): unknown {
  if (r.code !== 0) fail(name, r);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new CommandError(`${name}: exit 0: output is not JSON`);
  }
}

export function decodeGraphql(name: string, r: CallResult): any {
  const body = decodeJson(name, r) as { errors?: unknown; data?: unknown } | null;
  if (body === null || typeof body !== 'object' || body.errors !== undefined) {
    throw new CommandError(`${name}: exit 0: the answer holds errors`);
  }
  if (body.data === undefined || body.data === null)
    throw new CommandError(`${name}: exit 0: the answer holds no data`);
  return body.data;
}

export function isNotFound(r: CallResult): boolean {
  return r.code === 1 && r.stderr.includes('HTTP 404');
}

/** True for the 403 and 404 answers GitHub gives when the token may not read the repository's hooks. */
export function isForbidden(r: CallResult): boolean {
  return r.code === 1 && (r.stderr.includes('HTTP 403') || isNotFound(r));
}
