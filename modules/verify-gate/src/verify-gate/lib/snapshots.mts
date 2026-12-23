// What a tiered run verifies, read from git under the gate lock: the branch, HEAD, the strict merge
// base, the paths that differ from it and a fingerprint of every path in the working tree.
import { createHash } from 'node:crypto';
import { assertListable, InputError } from './baselines.mts';
import { policyHash } from './levels.mts';
import { changedFiles, contentKey, gitRunner, splitZ } from './tree.mts';
import type { Clock } from './clock.types.mts';
import type { Spawn } from './gate.mts';
import type { Inputs, Policy } from './tier.types.mts';

type Git = ReturnType<typeof gitRunner>;

// Every git command gets the time that is left, and none starts after the deadline or an abort.
export function boundedSpawn(spawn: Spawn, signal: AbortSignal, clock: Clock, deadline: number): Spawn {
  return async (argv, opts) => {
    signal.throwIfAborted();
    const left = deadline - clock.now();
    if (left <= 0) throw new Error('the verification deadline passed');
    return spawn(argv, { ...opts, signal, ...(Number.isFinite(left) ? { timeoutMs: Math.ceil(left) } : {}) });
  };
}

async function refs(git: Git, target: string): Promise<{ branch: string; head: string; base: string }> {
  const head = await git.head();
  const symbolic = await git.run(['symbolic-ref', '-q', 'HEAD']);
  const merge = head ? await git.run(['merge-base', 'HEAD', target]) : null;
  const base = merge?.code === 0 ? merge.stdout.trim() : '';
  if (!base)
    throw new InputError(
      'base',
      `HEAD has no merge base with ${target}; fetch it or correct verify-gate.base in .agents/harness.json.`,
    );
  return { branch: symbolic.code === 0 ? symbolic.stdout.trim() : head, head, base };
}

// Two names that are not UTF-8 can decode to one path; both then count towards its fingerprint.
async function fingerprintsOf(git: Git, stats: Map<string, string>): Promise<Map<string, string>> {
  const prints = new Map<string, string>();
  for (const line of splitZ(git.ok(await git.priv(['ls-files', '-s', '-z'])))) {
    const tab = line.indexOf('\t');
    const path = line.slice(tab + 1);
    const print = `${prints.get(path) ?? ''}${line.slice(0, tab)} ${stats.get(path) ?? ''}`;
    prints.set(path, createHash('sha256').update(print).digest('base64url'));
  }
  return prints;
}

/** Reads the inputs of one run; throws an InputError when the checkout cannot be verified. */
export async function capture(
  root: string,
  dir: string,
  policy: Policy,
  spawn: Spawn,
  signal: AbortSignal,
  clock: Clock,
  deadline: number,
): Promise<Inputs> {
  const bounded = boundedSpawn(spawn, signal, clock, deadline);
  const input = { repoRoot: root, stateDir: dir, spawn: bounded, signal };
  const git = gitRunner(input);
  const { branch, head, base } = await refs(git, policy.base);
  const key = await contentKey(input);
  const { files } = await changedFiles({ ...input, baseRef: base });
  assertListable(files);
  return {
    branch,
    head,
    base,
    policy: policyHash(policy),
    tree: key.tree,
    stat: key.stat,
    branchPaths: files,
    fingerprints: await fingerprintsOf(git, key.statMap),
    blobs: key.blobs,
  };
}

const SAME: readonly (keyof Inputs)[] = ['branch', 'head', 'base', 'policy', 'tree', 'stat'];

/** Whether two captures saw the same checkout under the same policy. */
export const sameInputs = (a: Inputs, b: Inputs): boolean => SAME.every((field) => a[field] === b[field]);

/**
 * Whether the index and the working tree equal HEAD, nonignored untracked files included. The second
 * check finds edits that an assume-unchanged flag hides from `git status`; it skips deletions,
 * because a sparse checkout lacks files on purpose.
 */
export async function isClean(root: string, dir: string, input: Inputs, spawn: Spawn): Promise<boolean> {
  const git = gitRunner({ repoRoot: root, stateDir: dir, spawn });
  const status = ['status', '--porcelain', '-z', '--untracked-files=all', '--ignore-submodules=none'];
  if (git.ok(await git.run(status))) return false;
  return !git.ok(await git.priv(['diff', '--cached', '--name-only', '-z', '--diff-filter=d', input.head, '--']));
}
