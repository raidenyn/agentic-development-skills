// Generated from modules/execution/src/conductor/lib/coverage.mts by scripts/build.mts. Do not edit.
import { fail } from './github.mjs';
import { reviewedHeads } from './pr.mjs';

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
export function stopUncleared(body) {
  return body
    .replaceAll('\r\n', '\n')
    .split('\n')
    .some((line) => STOPPED.test(line) && !line.includes(CLEARED));
}

const at = (git, project, args) => git(['-C', project, ...args]);

async function fetchRefs(git, v, baseRef, headRef) {
  const r = await at(git, v.project, [
    ...FETCH,
    `+refs/heads/${v.base}:${baseRef}`,
    `+refs/heads/${v.branch}:${headRef}`,
  ]);
  if (r.code !== 0) fail('git fetch', r);
}

async function removeRefs(git, project, refs) {
  let failed = null;
  for (const ref of refs) {
    const r = await at(git, project, ['update-ref', '-d', ref]);
    if (r.code !== 0 && failed === null) failed = r;
  }
  if (failed !== null) fail('git update-ref', failed);
}

async function parentsOf(git, project, commit) {
  const r = await at(git, project, ['rev-list', '--parents', '-n', '1', commit]);
  if (r.code !== 0) fail('git rev-list', r);
  return r.stdout.trim().split(/\s+/).filter(Boolean).slice(1);
}

async function isAncestor(git, project, a, b) {
  const r = await at(git, project, ['merge-base', '--is-ancestor', a, b]);
  if (r.code === 0) return true;
  if (r.code === 1) return false;
  fail('git merge-base', r);
}

async function cleanMerge(git, project, commit, parents, baseRef) {
  const [first, second] = parents;
  if (!(await isAncestor(git, project, second, baseRef))) return false;
  const merged = await at(git, project, ['merge-tree', '--write-tree', first, second]);
  if (merged.code === 1) return false;
  if (merged.code !== 0) fail('git merge-tree', merged);
  const tree = await at(git, project, ['rev-parse', `${commit}^{tree}`]);
  if (tree.code !== 0) fail('git rev-parse', tree);
  return merged.stdout.split('\n')[0].trim() === tree.stdout.trim();
}

async function walk(git, project, head, baseRef, named) {
  let current = head;
  for (let i = 0; i < MAX_COMMITS; i++) {
    if (named.some((sha) => current.toLowerCase().startsWith(sha))) return true;
    const parents = await parentsOf(git, project, current);
    if (parents.length !== 2) return false;
    if (!(await cleanMerge(git, project, current, parents, baseRef))) return false;
    current = parents[0];
  }
  return false;
}

/**
 * Whether `head` is covered: a `Head review:` line names it, or first-parent clean merges of the base leave a named
 * head, at most 50 commits back. An uncleared stop is never covered.
 */
export async function covered(git, v) {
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
