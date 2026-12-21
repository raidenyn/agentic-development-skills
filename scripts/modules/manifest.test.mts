// Unit tests for the module manifest loader: field, type and value validation of module.json and
// modules/repo.json, on fixture trees written to a temp folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import { loadModules } from './manifest.mts';

type Json = Record<string, unknown>;

export function manifest(name: string, extra: Json = {}): Json {
  return {
    name,
    description: `The ${name} module.`,
    layer: 'checks',
    uses: [],
    external: [],
    offers: { api: [], contracts: [], extensionPoints: [] },
    specs: [],
    tools: {},
    misplaced: [],
    ...extra,
  };
}

export function tree(manifests: Json[], repo: Json = { specs: [] }): Record<string, string> {
  const files: Record<string, string> = { 'modules/repo.json': JSON.stringify(repo) };
  for (const m of manifests) files[`modules/${String(m.name)}/module.json`] = JSON.stringify(m);
  return files;
}

async function load(files: Record<string, string>) {
  const t = await tempDir({ files });
  try {
    return loadModules(t.dir);
  } finally {
    await t.cleanup();
  }
}

const commits = manifest('commits', {
  description: 'Checks commit messages and pull request titles against Conventional Commits.',
  uses: ['hook-runtime'],
  specs: ['commit-validation'],
  tools: {
    commits: {
      skill: 'agent-harness-commits',
      copy: [
        'hook-runtime/api/lib/config.mts',
        'hook-runtime/api/lib/state.mts',
        'hook-runtime/api/lib/install.mts',
        'telemetry/api/lib/telemetry.mts',
      ],
    },
  },
});
const base = [commits, manifest('hook-runtime', { layer: 'foundation', uses: ['telemetry'] }), manifest('telemetry')];

test('accepts a complete manifest', async () => {
  const set = await load(tree(base));
  assert.deepEqual(set.findings, []);
  assert.deepEqual(set.modules.get('commits')!.uses, ['hook-runtime']);
});

test('reports an unknown field', async () => {
  const set = await load(tree([{ ...commits, owner: 'x' }, ...base.slice(1)]));
  assert.deepEqual(set.findings, [{ rule: 'files', file: 'modules/commits/module.json', target: 'owner' }]);
});

test('reports a wrong type', async () => {
  const set = await load(tree([{ ...commits, uses: 'hook-runtime' }, ...base.slice(1)]));
  assert.deepEqual(set.findings, [{ rule: 'files', file: 'modules/commits/module.json', target: 'uses' }]);
});

test('reports an unknown layer', async () => {
  const set = await load(tree([{ ...commits, layer: 'core' }, ...base.slice(1)]));
  assert.deepEqual(set.findings, [{ rule: 'files', file: 'modules/commits/module.json', target: 'layer' }]);
});

test('reports a name that differs from its folder', async () => {
  const files = tree(base);
  files['modules/commits/module.json'] = JSON.stringify({ ...commits, name: 'commit' });
  const set = await load(files);
  assert.deepEqual(set.findings, [{ rule: 'files', file: 'modules/commits/module.json', target: 'name' }]);
});

test('reports a use or target naming no module', async () => {
  const bad = {
    ...commits,
    uses: ['hook-runtime', 'reporting'],
    misplaced: [{ path: 'modules/commits/src/x.mts', target: 'nowhere', reason: 'r' }],
  };
  const set = await load(tree([bad, ...base.slice(1)]));
  assert.deepEqual(
    set.findings.map((f) => f.target),
    ['reporting', 'nowhere'],
  );
});

test('reports a nested field of offers, tools or misplaced', async () => {
  const bad = {
    ...commits,
    offers: { api: [], contracts: [], extensionPoints: [{ name: 'x', description: 3 }] },
    tools: { commits: { skill: 'agent-harness-commits', copy: [], extra: true } },
    misplaced: [{ path: 'a', target: 'hook-runtime' }],
  };
  const set = await load(tree([bad, ...base.slice(1)]));
  assert.deepEqual(
    set.findings.map((f) => f.target),
    ['offers.extensionPoints', 'tools.commits', 'misplaced'],
  );
});

test('reports invalid JSON once', async () => {
  const files = tree(base);
  files['modules/commits/module.json'] = '{';
  const set = await load(files);
  assert.deepEqual(set.findings, [{ rule: 'files', file: 'modules/commits/module.json', target: 'json' }]);
  assert.equal(set.modules.has('commits'), false);
});

test('reads repo.json', async () => {
  const ok = await load(tree(base, { specs: ['a'] }));
  assert.deepEqual(ok.repo.specs, ['a']);
  const bad = await load(tree(base, { specs: [], extra: 1 }));
  assert.deepEqual(bad.findings, [{ rule: 'files', file: 'modules/repo.json', target: 'extra' }]);
});
