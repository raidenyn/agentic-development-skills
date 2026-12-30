// The git checkout helpers the command-hook entries share: which checkout an event belongs to.
import { spawn as spawnChild } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const GIT_TIMEOUT_MS = 2000;

export interface SpawnRun {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  pgid?: number;
}
export type Spawn = (
  argv: string[],
  opts?: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number },
) => Promise<SpawnRun>;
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
export async function findRepoRoot(payload: any, { cwd, spawn }: { cwd: string; spawn: Spawn }): Promise<string> {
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
export async function gitDirs(dir: string, spawn: Spawn): Promise<GitDirs> {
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

// The ancestor of `at` whose real path is `top`, so a worktree reached through a symlink keeps the
// agent's spelling (edit paths are made repo-relative by string); `top` when none matches.
export function spelledAs(at: string, top: string): string {
  for (let dir = resolve(at); ; dir = dirname(dir)) {
    try {
      if (realpathSync(dir) === top) return dir;
    } catch {}
    if (dirname(dir) === dir) return top;
  }
}

export type Comparison = { same: true; top?: string } | { other: string } | { skip: true };

// Where `at` lies relative to the checkout around `home`: the same checkout (`top` is its real top
// level, absent when git could not answer for `home`), another worktree of the same repository
// (`other`, spelled as `at` spells it), or elsewhere (`skip`). Both git calls run in parallel.
export async function compareCheckouts(at: string, home: string, spawn: Spawn): Promise<Comparison> {
  const [here, there] = await Promise.all([gitDirs(at, spawn), gitDirs(home, spawn)]);
  if (!there.ok) return { same: true };
  if (!here.ok) return here.exited ? { skip: true } : { same: true, top: there.top };
  if (here.common !== there.common) return { skip: true };
  return here.top === there.top ? { same: true, top: there.top } : { other: spelledAs(at, here.top) };
}
