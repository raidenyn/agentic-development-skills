import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { checkPlan } from './plan-check.mts';
import type { Deps } from './conductor.types.mts';

const FACTS = { repo: 'o/r', defaultBranch: 'main', branch: 'feat/7-greet' };
const FOLDER = 'openspec/changes/greet/';
const NONE = { code: 1, stderr: 'gh: Not Found (HTTP 404)' };
const file = (text: string) => ({
  stdout: JSON.stringify({ type: 'file', encoding: 'base64', content: Buffer.from(text).toString('base64') }),
});

interface Tree {
  head?: string | null;
  folders?: string[];
  archived?: string[];
  files?: Record<string, object>;
}
const SUPERSPEC = { '.openspec.yaml': file('schema: superspec\ncreated: 2026-12-22\n') };
const COMPLETE: Record<string, object> = {
  ...SUPERSPEC,
  'tasks.md': file('- [ ] 1.1'),
  'plan.md': file('Planning: detailed'),
};

function check(tree: Tree, head: string | null = 'h1') {
  const list = (names: string[]) => ({ stdout: JSON.stringify(names.map((name) => ({ name, type: 'dir' }))) });
  const remote = tree.head === undefined ? 'h1' : tree.head;
  const gh = fakeCaller([
    [
      /git\/ref\/heads\/feat\/7-greet$/,
      remote === null ? NONE : { stdout: JSON.stringify({ object: { sha: remote } }) },
    ],
    [/compare\//, { stdout: '{"merge_base_commit":{"sha":"b1"},"files":[]}' }],
    [/contents\/openspec\/changes\?ref=h1$/, list(tree.folders ?? ['greet'])],
    [/contents\/openspec\/changes\/archive\?ref=h1$/, list(tree.archived ?? [])],
    [/ref=b1$/, NONE],
    [
      /contents\/openspec\/changes\/greet\/(\S+)\?ref=h1$/,
      (args) => (tree.files ?? COMPLETE)[args[1]!.replace(/^.*greet\/(.*)\?.*$/, '$1')] ?? NONE,
    ],
  ]);
  return checkPlan({ gh } as unknown as Deps, FACTS, head);
}

test('a complete superspec folder passes, for a named head and for the remote head', async () => {
  const passed = { ok: true, head: 'h1', change: 'greet', folder: FOLDER };
  assert.deepEqual(await check({}), passed);
  assert.deepEqual(await check({}, null), passed);
});

test('another schema, or none, needs no plan.md', async () => {
  const tasks = { 'tasks.md': file('- [ ] 1') };
  assert.equal((await check({ files: { ...tasks, '.openspec.yaml': file('schema: spec-driven\n') } })).ok, true);
  assert.equal((await check({ files: tasks })).ok, true);
});

test('each incomplete plan names its reason', async () => {
  const refused = async (tree: Tree, head: string | null = 'h1') => {
    const verdict = await check(tree, head);
    return verdict.ok ? 'passed' : verdict.reason;
  };
  assert.equal(await refused({ folders: [] }), 'the branch adds no change folder');
  assert.equal(
    await refused({ folders: ['a', 'b'] }),
    'the branch adds 2 change folders: openspec/changes/a/, openspec/changes/b/',
  );
  assert.equal(await refused({ files: SUPERSPEC }), `${FOLDER} has no tasks.md`);
  assert.equal(await refused({ files: { ...COMPLETE, 'plan.md': NONE } }), `${FOLDER} has no plan.md`);
  assert.equal(
    await refused({ folders: ['archive'], archived: ['2026-12-22-greet'] }),
    'the change folder is archived already',
  );
  assert.equal(await refused({ head: 'h2' }), 'the branch is at h2, not h1');
  assert.equal(await refused({ head: null }), 'the branch feat/7-greet is not on the remote');
});

test('a quoted schema name counts', async () => {
  const quoted = { 'tasks.md': file('x'), '.openspec.yaml': file("schema: 'superspec' # ours\n") };
  assert.deepEqual(await check({ files: quoted }), { ok: false, head: 'h1', reason: `${FOLDER} has no plan.md` });
});

test('a read that fails throws', async () => {
  const broken = { ...COMPLETE, 'plan.md': { code: 1, stderr: 'HTTP 500' } };
  await assert.rejects(check({ files: broken }), /gh api contents: exit 1: HTTP 500/);
});
