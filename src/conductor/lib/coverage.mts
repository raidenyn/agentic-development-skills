import { fail } from './github.mts';
import { reviewedHeads } from './pr.mts';
import type { CallResult, Caller } from './conductor.types.mts';

const REF_ROOT = 'refs/project-conductor/';
const MAX_COMMITS = 50;
const STOPPED = /^(?:- )?Head review stopped\b/i;
const CLEARED = ', cleared';
const FETCH = [
  'fetch',
  '--no-tags',
  '--no-write-fetch-head',
  '--no-recurse-submodules',
  '--refmap=',
  '--quiet',
  'origin',
];

/** Whether the body holds a `Head review stopped` line without `, cleared`. */
export function stopUncleared(body: string): boolean {
  return body
    .replaceAll('\r\n', '\n')
    .split('\n')
    .some((line) => STOPPED.test(line) && !line.includes(CLEARED));
}

const at = (git: Caller, project: string, args: readonly string[]): Promise<CallResult> =>
  git(['-C', project, ...args]);

async function fetchRefs(
  git: Caller,
  v: { project: string; branch: string; base: string },
  baseRef: string,
  headRef: string,
): Promise<void> {
  const r = await at(git, v.project, [
    ...FETCH,
    `+refs/heads/${v.base}:${baseRef}`,
    `+refs/heads/${v.branch}:${headRef}`,
  ]);
  if (r.code !== 0) fail('git fetch', r);
}

async function removeRefs(git: Caller, project: string, refs: readonly string[]): Promise<void> {
  let failed: CallResult | null = null;
  for (const ref of refs) {
    const r = await at(git, project, ['update-ref', '-d', ref]);
    if (r.code !== 0 && failed === null) failed = r;
  }
  if (failed !== null) fail('git update-ref', failed);
}

async function parentsOf(git: Caller, project: string, commit: string): Promise<string[]> {
  const r = await at(git, project, ['rev-list', '--parents', '-n', '1', commit]);
  if (r.code !== 0) fail('git rev-list', r);
  return r.stdout.trim().split(/\s+/).filter(Boolean).slice(1);
}

async function isAncestor(git: Caller, project: string, a: string, b: string): Promise<boolean> {
  const r = await at(git, project, ['merge-base', '--is-ancestor', a, b]);
  if (r.code === 0) return true;
  if (r.code === 1) return false;
  fail('git merge-base', r);
}

async function cleanMerge(
  git: Caller,
  project: string,
  commit: string,
  parents: readonly string[],
  baseRef: string,
): Promise<boolean> {
  const [first, second] = parents;
  if (!(await isAncestor(git, project, second!, baseRef))) return false;
  const merged = await at(git, project, ['merge-tree', '--write-tree', first!, second!]);
  if (merged.code === 1) return false;
  if (merged.code !== 0) fail('git merge-tree', merged);
  const tree = await at(git, project, ['rev-parse', `${commit}^{tree}`]);
  if (tree.code !== 0) fail('git rev-parse', tree);
  return merged.stdout.split('\n')[0]!.trim() === tree.stdout.trim();
}

async function walk(
  git: Caller,
  project: string,
  head: string,
  baseRef: string,
  named: readonly string[],
): Promise<boolean> {
  let current = head;
  for (let i = 0; i < MAX_COMMITS; i++) {
    if (named.some((sha) => current.toLowerCase().startsWith(sha))) return true;
    const parents = await parentsOf(git, project, current);
    if (parents.length !== 2) return false;
    if (!(await cleanMerge(git, project, current, parents, baseRef))) return false;
    current = parents[0]!;
  }
  return false;
}

/**
 * Whether `head` is covered: a `Head review:` line names it, or first-parent clean merges of the base leave a named
 * head, at most 50 commits back. An uncleared stop is never covered.
 */
export async function covered(
  git: Caller,
  v: { project: string; branch: string; base: string; head: string; body: string; runId: string },
): Promise<boolean> {
  if (stopUncleared(v.body)) return false;
  const named = reviewedHeads(v.body);
  if (named.some((sha) => v.head.toLowerCase().startsWith(sha))) return true;
  const baseRef = `${REF_ROOT}${v.runId}/base`;
  const headRef = `${REF_ROOT}${v.runId}/head`;
  try {
    await fetchRefs(git, v, baseRef, headRef);
    return await walk(git, v.project, v.head, baseRef, named);
  } finally {
    await removeRefs(git, v.project, [baseRef, headRef]);
  }
}
