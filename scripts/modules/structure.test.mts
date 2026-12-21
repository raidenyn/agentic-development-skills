// Unit tests for the structural rules: files and manifests, spec owners, cycles in `uses`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import { loadModules } from './manifest.mts';
import { type Json, manifest, tree } from './test-fixtures.mts';
import { checkCycles, checkFiles, checkSpecOwners } from './structure.mts';

async function run<T>(files: Record<string, string>, fn: (set: ReturnType<typeof loadModules>) => T): Promise<T> {
  const t = await tempDir({ files });
  try {
    return fn(loadModules(t.dir));
  } finally {
    await t.cleanup();
  }
}

const spec = (name: string) => ({ [`openspec/specs/${name}/spec.md`]: '# x\n' });

test('a stray file', async () => {
  const files = { ...tree([manifest('commits')]), 'modules/notes.md': 'x' };
  const found = await run(files, checkFiles);
  assert.deepEqual(found, [{ rule: 'files', file: 'modules/notes.md', target: 'modules/notes.md' }]);
});

test('repo.json and crossings.json are allowed at the top of modules/', async () => {
  const files = { ...tree([manifest('commits')]), 'modules/crossings.json': '{"crossings":[]}' };
  assert.deepEqual(await run(files, checkFiles), []);
});

test('a folder without manifest', async () => {
  const files = { ...tree([manifest('commits')]), 'modules/orphan/AGENTS.md': 'x' };
  const found = await run(files, checkFiles);
  assert.deepEqual(found, [{ rule: 'files', file: 'modules/orphan', target: 'module.json' }]);
});

test('an offers.api path that does not exist', async () => {
  const m = manifest('hook-runtime', { offers: { api: ['lib/gone.mts'], contracts: [], extensionPoints: [] } });
  const found = await run(tree([m]), checkFiles);
  assert.deepEqual(found, [{ rule: 'files', file: 'modules/hook-runtime/module.json', target: 'api/lib/gone.mts' }]);
});

test('a new spec without an owner', async () => {
  const found = await run({ ...tree([manifest('commits')]), ...spec('new-thing') }, checkSpecOwners);
  assert.deepEqual(found, [{ rule: 'spec-owner', file: 'openspec/specs/new-thing', target: 'new-thing' }]);
});

test('a spec claimed twice', async () => {
  const ms: Json[] = [
    manifest('execution', { specs: ['conductor-phase-stop'] }),
    manifest('hooked-rules', { specs: ['conductor-phase-stop'] }),
  ];
  const found = await run({ ...tree(ms), ...spec('conductor-phase-stop') }, checkSpecOwners);
  assert.deepEqual(found, [
    { rule: 'spec-owner', file: 'openspec/specs/conductor-phase-stop', target: 'execution, hooked-rules' },
  ]);
});

test('the repo group can own a spec', async () => {
  const found = await run({ ...tree([manifest('commits')], { specs: ['x'] }), ...spec('x') }, checkSpecOwners);
  assert.deepEqual(found, []);
});

test('a capability added by an open change', async () => {
  const files = {
    ...tree([manifest('commits')], { specs: ['module-boundary-checks'] }),
    'openspec/changes/modularize-project/specs/module-boundary-checks/spec.md': '## ADDED Requirements\n',
  };
  assert.deepEqual(await run(files, checkSpecOwners), []);
});

test('an abandoned capability', async () => {
  const found = await run(tree([manifest('commits', { specs: ['new-thing'] })]), checkSpecOwners);
  assert.deepEqual(found, [{ rule: 'spec-owner', file: 'modules/commits/module.json', target: 'new-thing' }]);
});

test('an archived change does not count', async () => {
  const files = {
    ...tree([manifest('commits', { specs: ['new-thing'] })]),
    'openspec/changes/archive/2026-01-01-x/specs/new-thing/spec.md': '## ADDED Requirements\n',
  };
  assert.equal((await run(files, checkSpecOwners)).length, 1);
});

test('a delta without an ADDED section does not count', async () => {
  const files = {
    ...tree([manifest('commits', { specs: ['new-thing'] })]),
    'openspec/changes/c/specs/new-thing/spec.md': '## MODIFIED Requirements\n',
  };
  assert.equal((await run(files, checkSpecOwners)).length, 1);
});

test('a cycle', async () => {
  const ms = [
    manifest('hooked-rules', { uses: ['hook-runtime'] }),
    manifest('hook-runtime', { uses: ['hooked-rules'] }),
  ];
  const found = await run(tree(ms), checkCycles);
  assert.deepEqual(found, [
    { rule: 'cycle', file: 'modules/hook-runtime/module.json', target: 'hook-runtime -> hooked-rules -> hook-runtime' },
  ]);
});

test('a use within a layer', async () => {
  const ms = [manifest('verify-gate', { uses: ['commits'] }), manifest('commits')];
  assert.deepEqual(await run(tree(ms), checkCycles), []);
});
