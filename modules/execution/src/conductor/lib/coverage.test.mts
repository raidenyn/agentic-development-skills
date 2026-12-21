import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { covered, stopUncleared } from './coverage.mts';
import { reviewedHeads } from './pr.mts';

const PROJECT = '/work/r';
const BASE = 'main';
const BRANCH = 'task/1';
const RUN = 'run-1';
const BASE_REF = `refs/project-conductor/${RUN}/base`;
const HEAD_REF = `refs/project-conductor/${RUN}/head`;
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const OTHER = '0123456789abcdef0123456789abcdef01234567';
const TREE = 'f'.repeat(40);

const v = (over: { head?: string; body?: string } = {}) => ({
  project: PROJECT,
  branch: BRANCH,
  base: BASE,
  head: over.head ?? HEAD,
  body: over.body ?? '',
  runId: RUN,
});

const review = (sha: string): string => `Head review: 1 round, reviewer fable, clean, head ${sha}`;

const fetchLine = `-C ${PROJECT} fetch --no-tags --no-write-fetch-head --no-recurse-submodules --refmap= --quiet origin +refs/heads/${BASE}:${BASE_REF} +refs/heads/${BRANCH}:${HEAD_REF}`;
const deleteBase = `-C ${PROJECT} update-ref -d ${BASE_REF}`;
const deleteHead = `-C ${PROJECT} update-ref -d ${HEAD_REF}`;

test('a named head needs no git call', async () => {
  const git = fakeCaller([]);
  assert.equal(await covered(git, v({ body: review(HEAD) })), true);
  assert.deepEqual(git.calls, []);
});

test('a sha prefix in capitals names the head', async () => {
  const git = fakeCaller([]);
  const body = review(HEAD.slice(0, 7).toUpperCase());
  assert.equal(await covered(git, v({ body })), true);
  assert.deepEqual(git.calls, []);
});

test('an uncleared stop is false with no git call, a cleared one is not', async () => {
  const git = fakeCaller([]);
  const named = review(HEAD);
  const stop = `Head review stopped: 1 round, reviewer fable, open after check x, head ${OTHER}`;
  assert.equal(await covered(git, v({ body: `${named}\n${stop}` })), false);
  assert.deepEqual(git.calls, []);
  assert.equal(await covered(git, v({ body: `${named}\n${stop}, cleared` })), true);
  assert.deepEqual(git.calls, []);
});

test('a failed fetch throws and the refs are still deleted', async () => {
  const git = fakeCaller([[/ fetch /, { code: 1, stderr: 'fatal: nope\n' }]]);
  await assert.rejects(covered(git, v({ body: review(OTHER) })), /git fetch: exit 1: fatal: nope/);
  assert.deepEqual(git.calls, [fetchLine, deleteBase, deleteHead]);
});

test('a clean merge to a named ancestor is covered', async () => {
  const head = '2'.repeat(40);
  const p1 = '1'.repeat(40);
  const p2 = '3'.repeat(40);
  const git = fakeCaller([
    [/ rev-list --parents -n 1 /, { stdout: `${head} ${p1} ${p2}\n` }],
    [/ merge-base --is-ancestor /, { code: 0 }],
    [/ merge-tree --write-tree /, { stdout: `${TREE}\n` }],
    [/ rev-parse \S+\^\{tree\}$/, { stdout: `${TREE}\n` }],
  ]);
  assert.equal(await covered(git, v({ head, body: review(p1) })), true);
  assert.ok(git.calls.includes(`-C ${PROJECT} merge-base --is-ancestor ${p2} ${BASE_REF}`), git.calls.join('\n'));
  assert.ok(git.calls.includes(`-C ${PROJECT} merge-tree --write-tree ${p1} ${p2}`), git.calls.join('\n'));
  assert.ok(git.calls.includes(`-C ${PROJECT} rev-parse ${head}^{tree}`), git.calls.join('\n'));
  assert.deepEqual(git.calls.slice(-2), [deleteBase, deleteHead]);
});

test('51 clean merges give false', async () => {
  const commit = (i: number): string => (0x1000 + i).toString(16).padStart(40, '0');
  const side = (i: number): string => `d${(0x1000 + i).toString(16).padStart(39, '0')}`;
  const parentsOf = new Map<string, string[]>();
  for (let i = 1; i <= 51; i++) parentsOf.set(commit(i), [commit(i - 1), side(i)]);
  const git = fakeCaller([
    [
      / rev-list --parents -n 1 /,
      (args) => {
        const sha = args.at(-1)!;
        const parents = parentsOf.get(sha);
        return parents === undefined
          ? { code: 128, stderr: `unknown ${sha}\n` }
          : { stdout: `${sha} ${parents.join(' ')}\n` };
      },
    ],
    [/ merge-base --is-ancestor /, { code: 0 }],
    [/ merge-tree --write-tree /, { stdout: `${TREE}\n` }],
    [/ rev-parse \S+\^\{tree\}$/, { stdout: `${TREE}\n` }],
  ]);
  const result = await covered(git, v({ head: commit(51), body: review(commit(0)) }));
  assert.equal(result, false);
  assert.equal(git.calls.filter((c) => c.includes(' rev-list --parents -n 1 ')).length, 50);
  assert.deepEqual(git.calls.slice(-2), [deleteBase, deleteHead]);
});

test('a conflict, another tree or a second parent off the base is not covered', async () => {
  const head = '2'.repeat(40);
  const p1 = '1'.repeat(40);
  const p2 = '3'.repeat(40);
  const merge = [/ rev-list --parents -n 1 /, { stdout: `${head} ${p1} ${p2}\n` }] as const;
  const tree = [/ rev-parse \S+\^\{tree\}$/, { stdout: `${TREE}\n` }] as const;
  const body = review(p1);
  const conflict = fakeCaller([
    [...merge],
    [/ merge-base --is-ancestor /, { code: 0 }],
    [/ merge-tree --write-tree /, { code: 1, stdout: `${TREE}\n` }],
    [...tree],
  ]);
  assert.equal(await covered(conflict, v({ head, body })), false);
  const otherTree = fakeCaller([
    [...merge],
    [/ merge-base --is-ancestor /, { code: 0 }],
    [/ merge-tree --write-tree /, { stdout: `${'5'.repeat(40)}\n` }],
    [...tree],
  ]);
  assert.equal(await covered(otherTree, v({ head, body })), false);
  const offBase = fakeCaller([[...merge], [/ merge-base --is-ancestor /, { code: 1 }]]);
  assert.equal(await covered(offBase, v({ head, body })), false);
  assert.ok(!offBase.calls.some((c) => c.includes('merge-tree')));
});

test('a non-answer failure of merge-base or merge-tree throws and deletes the refs', async () => {
  const head = '2'.repeat(40);
  const p1 = '1'.repeat(40);
  const p2 = '3'.repeat(40);
  const body = review(p1);
  const merge = [/ rev-list --parents -n 1 /, { stdout: `${head} ${p1} ${p2}\n` }] as const;
  const badBase = fakeCaller([[...merge], [/ merge-base --is-ancestor /, { code: 2, stderr: 'fatal: bad\n' }]]);
  await assert.rejects(covered(badBase, v({ head, body })), /git merge-base: exit 2: fatal: bad/);
  assert.deepEqual(badBase.calls.slice(-2), [deleteBase, deleteHead]);
  const badTree = fakeCaller([
    [...merge],
    [/ merge-base --is-ancestor /, { code: 0 }],
    [/ merge-tree --write-tree /, { code: 2, stderr: 'fatal: tree\n' }],
  ]);
  await assert.rejects(covered(badTree, v({ head, body })), /git merge-tree: exit 2: fatal: tree/);
  assert.deepEqual(badTree.calls.slice(-2), [deleteBase, deleteHead]);
});

test('reviewedHeads returns each Head review sha lower-cased and ignores other lines', () => {
  const body = [
    'Intro',
    '- Head review: 1 round, clean, head ABCDEF1',
    'Head review: 2 rounds, reviewer fable, head 1234567890ABCDEF',
    'Notes. Head review: x, head abcdef1',
    'Head review: no head',
    'Head review stopped: 1 round, head abcdef1',
  ].join('\r\n');
  assert.deepEqual(reviewedHeads(body), ['abcdef1', '1234567890abcdef']);
});

test('stopUncleared needs a stopped line with no ", cleared"', () => {
  assert.equal(stopUncleared('Head review stopped: 1 round, head abcdef1'), true);
  assert.equal(stopUncleared('Intro\r\nHead review stopped: 1 round\r\n'), true);
  assert.equal(stopUncleared('Head review stopped: 1 round, head abcdef1, cleared'), false);
  assert.equal(stopUncleared('Head review: 1 round, clean, head abcdef1'), false);
});
