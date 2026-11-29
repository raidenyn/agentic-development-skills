// Temp folders for tests. A fake repo creates an empty `.git/` folder and runs no git: the unit
// preload answers git lookups from the file system. A real repo runs git init/config/commit.
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export interface TempDir {
  dir: string;
  write(rel: string, text: string): Promise<void>;
  cleanup(): Promise<void>;
}

export interface TempRepo extends TempDir {
  git(...args: string[]): string;
}

async function makeDir(opts: { git?: boolean; files?: Record<string, string> } = {}): Promise<TempDir> {
  const dir = await mkdtemp(join(tmpdir(), 'agent-harness-'));
  if (opts.git) mkdirSync(join(dir, '.git'), { recursive: true });
  const write = async (rel: string, text: string): Promise<void> => {
    const file = join(dir, rel);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  for (const [rel, text] of Object.entries(opts.files ?? {})) await write(rel, text);
  return { dir, write, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/** A plain temp folder. `git: true` adds an empty `.git/` folder; no git runs. */
export function tempDir(opts: { git?: boolean; files?: Record<string, string> } = {}): Promise<TempDir> {
  return makeDir(opts);
}

/** A temp folder shaped like a repo (empty `.git/`) with optional files. Unit tests only. */
export function fakeRepo(opts: { files?: Record<string, string> } = {}): Promise<TempDir> {
  return makeDir({ git: true, files: opts.files });
}

/** A temp folder initialized as a git repo with one commit (unless `commit: false`). */
export async function tempRepo({
  commit = true,
  files = {},
}: {
  commit?: boolean;
  files?: Record<string, string>;
} = {}): Promise<TempRepo> {
  const dir = await mkdtemp(join(tmpdir(), 'agent-harness-'));
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = async (rel: string, text: string): Promise<void> => {
    const file = join(dir, rel);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  for (const [rel, text] of Object.entries(files)) await write(rel, text);
  if (commit) {
    await write('README.md', '# test\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'init');
  }
  return { dir, git, write, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/** A linked worktree of `r` on a new branch, in its own temp folder. Integration only. */
export async function linkedWorktree(
  r: { dir: string },
  { branch = 'wt' }: { branch?: string } = {},
): Promise<TempRepo> {
  const parent = await mkdtemp(join(tmpdir(), 'agent-harness-wt-'));
  const dir = join(realpathSync(parent), 'wt');
  execFileSync('git', ['worktree', 'add', '-q', '-b', branch, dir], { cwd: r.dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = async (rel: string, text: string): Promise<void> => {
    const file = join(dir, rel);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  const cleanup = async (): Promise<void> => {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', dir], { cwd: r.dir, stdio: 'ignore' });
    } catch {}
    await rm(parent, { recursive: true, force: true });
  };
  return { dir, git, write, cleanup };
}

export const resolveIn = (dir: string, rel: string): string => resolve(dir, rel);
