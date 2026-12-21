// Unit-test guard, loaded with `--import` by test:unit. Node loads the preload in every file-based
// Worker too, so both parts reach handler workers.
//
// - No outside program: child_process entry points throw, and an eval worker (which does not load
//   the preload) throws. File workers get the preload plus the Node 24 warning silencer. Never
//   process.execArgv: under `node --test` on Node 26 it holds flags a Worker rejects
//   (ERR_WORKER_INVALID_EXEC_ARGV) and a relative --import that breaks after chdir.
// - Git lookups answer from the file system (Task 4).
// - The test send budget does not reach a unit test (design D3): isolate-home sets it for integration
//   tests, so it is deleted here, keeping the real 1 s report and 900 ms session-start windows.
import { createRequire, syncBuiltinESMExports } from 'node:module';
import type { WorkerOptions } from 'node:worker_threads';
import { setGitLookup } from '../../modules/hook-runtime/api/lib/state.mts';
import { fsGitLookup } from './git.mts';
import './isolate-home.mts';

delete process.env.AGENT_HARNESS_SEND_BUDGET_MS;

const require = createRequire(import.meta.url);
const childProcess = require('node:child_process') as typeof import('node:child_process');
const workerThreads = require('node:worker_threads') as typeof import('node:worker_threads');

const blocked = (...parts: readonly unknown[]): never => {
  throw new Error(`unit test started an outside program: ${parts.join(' ')}`);
};

childProcess.spawn = ((cmd: string, args: readonly string[] = []) =>
  blocked(cmd, ...args)) as unknown as typeof childProcess.spawn;
childProcess.spawnSync = ((cmd: string, args: readonly string[] = []) =>
  blocked(cmd, ...args)) as unknown as typeof childProcess.spawnSync;
childProcess.execFile = ((cmd: string, args: readonly string[] = []) =>
  blocked(cmd, ...args)) as unknown as typeof childProcess.execFile;
childProcess.execFileSync = ((cmd: string, args: readonly string[] = []) =>
  blocked(cmd, ...args)) as unknown as typeof childProcess.execFileSync;
childProcess.exec = ((command: string) => blocked(command)) as unknown as typeof childProcess.exec;
childProcess.execSync = ((command: string) => blocked(command)) as unknown as typeof childProcess.execSync;
childProcess.fork = ((modulePath: string, args: readonly string[] = []) =>
  blocked(modulePath, ...args)) as unknown as typeof childProcess.fork;

class GuardedWorker extends workerThreads.Worker {
  constructor(filename: string | URL, options: WorkerOptions = {}) {
    if (options.eval) throw new Error('unit test started an eval worker');
    super(filename, {
      ...options,
      execArgv: [...(options.execArgv ?? []), '--disable-warning=ExperimentalWarning', '--import', import.meta.url],
    });
  }
}

workerThreads.Worker = GuardedWorker as typeof workerThreads.Worker;
setGitLookup(fsGitLookup());
syncBuiltinESMExports();
