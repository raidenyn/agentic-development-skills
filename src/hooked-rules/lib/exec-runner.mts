// The runner of the `head-review` CLI command: one `execFile` per call in the checkout, with no prompt
// for credentials, a 1 MiB output limit and the same settle rule as the handler's runner (it
// settles 100 ms after the timeout even when the child has not closed). It never rejects.
import { execFile } from 'node:child_process';
import type { RunResult, Runner } from './head-review.types.mts';

const MAX_BYTES = 1048576;
const SETTLE_MS = 100;
const TIMED_OUT: RunResult = { code: null, stdout: '', stderr: '', timedOut: true, truncated: false };

type ExecError = (NodeJS.ErrnoException & { killed?: boolean }) | null;

// The RunResult of one finished `execFile`.
function toResult(file: string, error: ExecError, stdout: string, stderr: string): RunResult {
  const result: RunResult = { code: 0, stdout, stderr, timedOut: false, truncated: false };
  if (error === null) return result;
  result.code = typeof error.code === 'number' ? error.code : null;
  result.timedOut = error.killed === true && error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') result.truncated = true;
  else if (typeof error.code === 'string')
    result.error = error.code === 'ENOENT' ? `spawn ${file} ENOENT` : error.message;
  return result;
}

export function execRunner(cwd: string): Runner {
  return (argv, timeoutMs) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = new Promise<RunResult>((resolve) => {
      timer = setTimeout(resolve, timeoutMs + SETTLE_MS, TIMED_OUT);
    });
    const run = new Promise<RunResult>((resolve) => {
      const file = argv[0] as string;
      const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' };
      const options = { cwd, env, timeout: timeoutMs, maxBuffer: MAX_BYTES, encoding: 'utf8' as const };
      try {
        execFile(file, argv.slice(1), options, (error, stdout, stderr) => {
          resolve(toResult(file, error as ExecError, stdout, stderr));
        });
      } catch (error) {
        resolve({ ...TIMED_OUT, timedOut: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    return Promise.race([run, settle]).finally(() => clearTimeout(timer));
  };
}
