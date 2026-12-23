// Unit tests for misplaced entries and the known-crossings list.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import { applyCrossings, checkMisplaced, readCrossings, writeCrossings } from './crossings.mts';
import type { Crossing, CrossingList } from './crossings.types.mts';
import type { Finding } from './finding.types.mts';
import { loadModules } from './manifest.mts';
import { manifest, tree } from './test-fixtures.mts';

const TASK_RUN = 'modules/execution/skills/task-run/SKILL.md';
const named: Finding = { rule: 'skill-name', file: TASK_RUN, target: 'rfc-breakdown', module: 'planning' };
const entry: Crossing = { ...named, module: 'planning', rule: 'skill-name', removedBy: 'split-conductor' };

async function withDir<T>(files: Record<string, string>, fn: (dir: string) => T): Promise<T> {
  const t = await tempDir({ files });
  try {
    return fn(t.dir);
  } finally {
    await t.cleanup();
  }
}

function hookedRules(misplaced: unknown[]) {
  return tree([manifest('hooked-rules', { misplaced }), manifest('execution', { layer: 'workflow' })]);
}

test('a misplaced entry that holds passes', async () => {
  const files = {
    ...hookedRules([
      { path: 'modules/hooked-rules/src/x.mts', target: 'execution', reason: 'later' },
      {
        path: 'modules/hooked-rules/skills/a/SKILL.md',
        target: 'execution',
        reason: 'later',
        marker: '## In a conductor run',
      },
    ]),
    'modules/hooked-rules/src/x.mts': 'x\n',
    'modules/hooked-rules/skills/a/SKILL.md': '# a\n\n## In a conductor run\n',
  };
  assert.deepEqual(await withDir(files, (dir) => checkMisplaced(loadModules(dir))), []);
});

test('a moved file', async () => {
  const files = hookedRules([{ path: 'modules/hooked-rules/src/x.mts', target: 'execution', reason: 'later' }]);
  const found = await withDir(files, (dir) => checkMisplaced(loadModules(dir)));
  assert.deepEqual(found, [
    {
      rule: 'misplaced',
      file: 'modules/hooked-rules/src/x.mts',
      target: 'modules/hooked-rules/src/x.mts',
      module: 'execution',
    },
  ]);
});

test('a removed section', async () => {
  const files = {
    ...hookedRules([
      {
        path: 'modules/hooked-rules/skills/a/SKILL.md',
        target: 'execution',
        reason: 'later',
        marker: '## In a conductor run',
      },
    ]),
    'modules/hooked-rules/skills/a/SKILL.md': '# a\n',
  };
  const found = await withDir(files, (dir) => checkMisplaced(loadModules(dir)));
  assert.deepEqual(found, [
    {
      rule: 'misplaced',
      file: 'modules/hooked-rules/skills/a/SKILL.md',
      target: '## In a conductor run',
      module: 'execution',
    },
  ]);
});

test('a listed crossing', () => {
  assert.deepEqual(applyCrossings([named], { crossings: [entry] }), []);
});

test('an unlisted crossing stays a finding', () => {
  assert.deepEqual(applyCrossings([named], { crossings: [] }), [named]);
});

test('a crossing that is gone', () => {
  assert.deepEqual(applyCrossings([], { crossings: [entry] }), [
    { rule: 'crossings', file: TASK_RUN, target: 'stale: skill-name rfc-breakdown', module: 'planning' },
  ]);
});

test('a new entry without its owner', () => {
  assert.deepEqual(applyCrossings([named], { crossings: [{ ...entry, removedBy: '' }] }), [
    { rule: 'crossings', file: TASK_RUN, target: 'removedBy: skill-name rfc-breakdown', module: 'planning' },
  ]);
});

test('a broken link is never accepted', () => {
  const broken: Finding = { rule: 'link-broken', file: TASK_RUN, target: '../x/missing.md', module: 'planning' };
  const list = { crossings: [{ ...broken, rule: 'link', module: 'planning', removedBy: 'x' } as Crossing] };
  const found = applyCrossings([broken], list);
  assert.ok(found.some((f) => f.rule === 'link-broken'));
});

test('a missing list fails in check', async () => {
  const files = hookedRules([{ path: 'modules/hooked-rules/src/x.mts', target: 'execution', reason: 'later' }]);
  const found = await withDir(files, (dir) => readCrossings(dir, { allowMissing: false }));
  assert.deepEqual(found, { rule: 'crossings', file: 'modules/crossings.json', target: 'missing' });
});

test('write-crossings creates a missing list', async () => {
  await withDir({}, (dir) => {
    const old = readCrossings(dir, { allowMissing: true }) as CrossingList;
    assert.deepEqual(old, { crossings: [] });
    writeCrossings(dir, [named], old);
    assert.deepEqual(readCrossings(dir, { allowMissing: false }), { crossings: [{ ...entry, removedBy: '' }] });
  });
});

test('an invalid list is a finding', async () => {
  const found = await withDir({ 'modules/crossings.json': '{"crossings": 1}' }, (dir) =>
    readCrossings(dir, { allowMissing: false }),
  );
  assert.deepEqual(found, { rule: 'crossings', file: 'modules/crossings.json', target: 'json' });
});

test('write keeps removedBy, drops other rules, sorts and writes the same bytes twice', async () => {
  await withDir({}, (dir) => {
    const findings: Finding[] = [
      { rule: 'link', file: 'b.md', target: '../y/SKILL.md', module: 'planning' },
      { rule: 'import', file: 'a.mts', target: 'modules/z/api/x.mts', module: 'z' },
      named,
      { rule: 'cycle', file: 'modules/a/module.json', target: 'a -> b -> a' },
      { rule: 'link-broken', file: 'c.md', target: '../q.md' },
    ];
    writeCrossings(dir, findings, { crossings: [entry] });
    const first = readFileSync(join(dir, 'modules/crossings.json'), 'utf8');
    const list = readCrossings(dir, { allowMissing: false }) as CrossingList;
    writeCrossings(dir, findings, list);
    assert.equal(readFileSync(join(dir, 'modules/crossings.json'), 'utf8'), first);
    assert.deepEqual(
      list.crossings.map((c) => [c.file, c.removedBy]),
      [
        ['a.mts', ''],
        ['b.md', ''],
        [TASK_RUN, 'split-conductor'],
      ],
    );
    assert.ok(first.endsWith('}\n'));
    assert.deepEqual(Object.keys(list.crossings[0]!), ['rule', 'file', 'target', 'module', 'removedBy']);
  });
});

test('this repository has no known crossing and no misplaced file', () => {
  const root = join(import.meta.dirname, '..', '..');
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'modules', 'crossings.json'), 'utf8')), { crossings: [] });
  const { modules } = loadModules(root);
  assert.ok(modules.size > 1);
  for (const [name, manifest] of modules) assert.deepEqual(manifest.misplaced, [], name);
});
