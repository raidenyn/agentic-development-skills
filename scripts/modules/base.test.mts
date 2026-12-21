// Unit tests for the base resolver and the shrink-only rule, with a fake git.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import { checkShrink, resolveBase } from './base.mts';
import type { GitRun } from './base.types.mts';
import { loadModules } from './manifest.mts';
import { type Json, manifest, tree } from './test-fixtures.mts';

const SHA = 'a'.repeat(40);
const MB = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);

function fakeGit(map: Record<string, { code?: number; stdout?: string }>): GitRun {
  return (args) => {
    const hit = map[args.join(' ')];
    return hit
      ? { code: hit.code ?? 0, stdout: hit.stdout ?? '', stderr: '' }
      : { code: 128, stdout: '', stderr: 'no' };
  };
}

test('VERIFY_BASE wins', () => {
  const run = fakeGit({
    'rev-parse --verify main~1^{commit}': { stdout: `${SHA}\n` },
    'merge-base HEAD origin/main': { stdout: MB },
  });
  assert.equal(resolveBase(run, { VERIFY_BASE: 'main~1' }), SHA);
});

test('an invalid VERIFY_BASE throws', () => {
  assert.throws(() => resolveBase(fakeGit({}), { VERIFY_BASE: 'nope' }), {
    message: 'VERIFY_BASE nope is not a commit',
  });
});

test('falls back to merge-base', () => {
  const run = fakeGit({
    'merge-base HEAD origin/main': { stdout: `${MB}\n` },
    'rev-parse --verify HEAD^{commit}': { stdout: HEAD },
  });
  assert.equal(resolveBase(run, { VERIFY_BASE: '' }), MB);
});

test('falls back to HEAD when origin/main is missing', () => {
  assert.equal(resolveBase(fakeGit({ 'rev-parse --verify HEAD^{commit}': { stdout: `${HEAD}\n` } }), {}), HEAD);
});

test('empty base when there is no HEAD', () => {
  assert.equal(resolveBase(fakeGit({}), {}), '');
});

const CROSSING = {
  rule: 'skill-name',
  file: 'modules/execution/skills/task-run/SKILL.md',
  target: 'rfc-breakdown',
  module: 'planning',
  removedBy: 'x',
};
const OTHER = { ...CROSSING, target: 'task-publishing' };
const MOVED = { path: 'modules/execution/src/a.mts', target: 'planning', reason: 'later' };

function list(...crossings: Json[]): string {
  return JSON.stringify({ crossings });
}

function baseGit(baseFiles: Record<string, string>): GitRun {
  const map: Record<string, { code?: number; stdout?: string }> = {};
  for (const path of ['modules/crossings.json', 'modules/execution/module.json', 'modules/planning/module.json']) {
    map[`ls-tree --name-only ${SHA} -- ${path}`] = { stdout: path in baseFiles ? `${path}\n` : '' };
  }
  for (const [path, text] of Object.entries(baseFiles)) map[`show ${SHA}:${path}`] = { stdout: text };
  return fakeGit(map);
}

async function shrink(work: Record<string, string>, run: GitRun, base = SHA) {
  const t = await tempDir({ files: work });
  try {
    return checkShrink(loadModules(t.dir), run, base);
  } finally {
    await t.cleanup();
  }
}

const exec = manifest('execution', { layer: 'workflow' });
const plan = manifest('planning', { layer: 'workflow' });
const execMoved = manifest('execution', { layer: 'workflow', misplaced: [MOVED] });
const workTree = (crossings: string, e: Json = exec) => ({ ...tree([e, plan]), 'modules/crossings.json': crossings });
const baseTree = (crossings: string, e: Json = exec) => ({
  'modules/crossings.json': crossings,
  'modules/execution/module.json': JSON.stringify(e),
  'modules/planning/module.json': JSON.stringify(plan),
});

test('the baseline passes', async () => {
  assert.deepEqual(await shrink(workTree(list(CROSSING)), baseGit({})), []);
});

test('an empty base passes', async () => {
  assert.deepEqual(await shrink(workTree(list(CROSSING)), fakeGit({}), ''), []);
});

test('an unreadable base fails', async () => {
  const found = await shrink(workTree(list()), fakeGit({}));
  assert.deepEqual(
    found.map((f) => [f.rule, f.target]),
    [['shrink', 'base-unreadable']],
  );
});

test('an added crossing fails', async () => {
  const found = await shrink(workTree(list(CROSSING, OTHER)), baseGit(baseTree(list(CROSSING))));
  assert.deepEqual(found, [
    { rule: 'shrink', file: 'modules/crossings.json', target: `skill-name ${CROSSING.file} -> task-publishing` },
  ]);
});

test('a substituted entry fails', async () => {
  const found = await shrink(workTree(list(OTHER)), baseGit(baseTree(list(CROSSING))));
  assert.equal(found.length, 1);
});

test('a removed crossing passes, and removedBy is not compared', async () => {
  const found = await shrink(workTree(list({ ...CROSSING, removedBy: 'y' })), baseGit(baseTree(list(CROSSING, OTHER))));
  assert.deepEqual(found, []);
});

test('an added misplaced entry fails', async () => {
  const found = await shrink(workTree(list(), execMoved), baseGit(baseTree(list())));
  assert.deepEqual(found, [
    { rule: 'shrink', file: 'modules/execution/module.json', target: `${MOVED.path} -> planning` },
  ]);
});

test('a module new since the base counts every misplaced entry as added', async () => {
  const base = { 'modules/crossings.json': list(), 'modules/planning/module.json': JSON.stringify(plan) };
  const found = await shrink(workTree(list(), execMoved), baseGit(base));
  assert.equal(found.length, 1);
});

test('an unchanged tree passes', async () => {
  assert.deepEqual(await shrink(workTree(list(CROSSING), execMoved), baseGit(baseTree(list(CROSSING), execMoved))), []);
});

test('invalid JSON at the base is unreadable', async () => {
  const found = await shrink(workTree(list()), baseGit({ ...baseTree(list()), 'modules/crossings.json': '{' }));
  assert.equal(found[0]?.target, 'base-unreadable');
});
