// Unit tests for the generated module map and the generated block of each module's AGENTS.md.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import type { Crossing, CrossingList } from './crossings.types.mts';
import { loadModules } from './manifest.mts';
import {
  applyBlock,
  BLOCK_END,
  BLOCK_START,
  checkMap,
  MODULE_ORDER,
  renderBlock,
  renderMap,
  writeMap,
} from './map.mts';
import { type Json, manifest, tree } from './test-fixtures.mts';

const mods: Json[] = [
  manifest('zeta'),
  manifest('hook-runtime', { layer: 'foundation', uses: ['telemetry'] }),
  manifest('telemetry', { layer: 'foundation' }),
  manifest('execution', { layer: 'workflow', uses: ['hook-runtime'] }),
];
const empty: CrossingList = { crossings: [] };

async function withSet<T>(extra: Record<string, string>, fn: (set: ReturnType<typeof loadModules>) => T): Promise<T> {
  const t = await tempDir({ files: { ...tree(mods), ...extra } });
  try {
    return fn(loadModules(t.dir));
  } finally {
    await t.cleanup();
  }
}

test('MODULE_ORDER starts with the fixed order', () => {
  assert.deepEqual(MODULE_ORDER.slice(0, 3), ['telemetry', 'hook-runtime', 'verify-gate']);
  assert.equal(MODULE_ORDER.at(-1), 'onboarding');
});

test('renders modules in the fixed order', async () => {
  const map = await withSet({}, (set) => renderMap(set, empty));
  const at = (name: string) => map.indexOf(`\n## ${name}\n`);
  assert.ok(at('telemetry') > 0);
  assert.ok(at('telemetry') < at('hook-runtime'));
  assert.ok(at('hook-runtime') < at('execution'));
  assert.ok(at('execution') < at('zeta'));
  assert.ok(at('zeta') < at('Repo group'));
  assert.match(map, /^<!-- .*node scripts\/modules\.mts map.* -->\n/);
  assert.match(map, /\(features\.md\)/);
});

test('shows the layer, uses and skills', async () => {
  const map = await withSet({ 'modules/execution/skills/task-run/SKILL.md': '# t\n' }, (set) => renderMap(set, empty));
  const section = map.slice(map.indexOf('\n## execution\n'), map.indexOf('\n## zeta\n'));
  assert.match(section, /- Layer: workflow/);
  assert.match(section, /- Uses: `hook-runtime`/);
  assert.match(section, /- Skills: `task-run`/);
});

test('counts crossings per module', async () => {
  const c = (file: string, module: string): Crossing => ({ rule: 'link', file, target: 'x', module, removedBy: 'y' });
  const list = {
    crossings: [c('modules/execution/skills/a/SKILL.md', 'planning'), c('modules/execution/src/b.mts', 'telemetry')],
  };
  const map = await withSet({}, (set) => renderMap(set, list));
  const section = map.slice(map.indexOf('\n## execution\n'), map.indexOf('\n## zeta\n'));
  assert.match(section, /- Known crossings: 2/);
  assert.match(map.slice(map.indexOf('\n## telemetry\n'), map.indexOf('\n## hook-runtime\n')), /- Known crossings: 0/);
});

test('keeps hand-written text', () => {
  const agents = `# x\n\nScope.\n\n${BLOCK_START}\nold\n${BLOCK_END}\n\nAfter.\n`;
  assert.equal(applyBlock(agents, '\nnew\n'), `# x\n\nScope.\n\n${BLOCK_START}\nnew\n${BLOCK_END}\n\nAfter.\n`);
});

test('a missing marker throws', () => {
  assert.throws(() => applyBlock('# x\n', '\nnew\n'));
});

test('renders the block from the manifest', async () => {
  const block = await withSet({}, (set) => renderBlock(set.modules.get('hook-runtime')!));
  assert.match(block, /- Uses: `telemetry`/);
  assert.ok(block.startsWith('\n') && block.endsWith('\n'));
});

function agentsFor(set: ReturnType<typeof loadModules>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [name, m] of set.modules) {
    files[`modules/${name}/AGENTS.md`] = applyBlock(`# ${name}\n\n${BLOCK_START}${BLOCK_END}\n`, renderBlock(m));
  }
  return files;
}

async function fresh(): Promise<Record<string, string>> {
  return withSet({}, (set) => ({ ...agentsFor(set), 'docs/modules.md': renderMap(set, empty) }));
}

test('a current map and blocks pass', async () => {
  assert.deepEqual(await withSet(await fresh(), (set) => checkMap(set, empty)), []);
});

test('reports a stale map', async () => {
  const files = await fresh();
  const found = await withSet({ ...files, 'modules/execution/skills/new/SKILL.md': '# n\n' }, (set) =>
    checkMap(set, empty),
  );
  assert.deepEqual(found, [{ rule: 'map', file: 'docs/modules.md', target: 'stale' }]);
});

test('reports a stale block', async () => {
  const files = await fresh();
  files['modules/zeta/AGENTS.md'] = `# zeta\n\n${BLOCK_START}\nold\n${BLOCK_END}\n`;
  const found = await withSet(files, (set) => checkMap(set, empty));
  assert.deepEqual(found, [{ rule: 'map', file: 'modules/zeta/AGENTS.md', target: 'stale' }]);
});

test('reports a missing map', async () => {
  const files = await fresh();
  delete files['docs/modules.md'];
  const found = await withSet(files, (set) => checkMap(set, empty));
  assert.deepEqual(found, [{ rule: 'map', file: 'docs/modules.md', target: 'missing' }]);
});

test('reports a block without markers', async () => {
  const files = await fresh();
  files['modules/zeta/AGENTS.md'] = '# zeta\n';
  const found = await withSet(files, (set) => checkMap(set, empty));
  assert.deepEqual(found, [{ rule: 'map', file: 'modules/zeta/AGENTS.md', target: 'markers' }]);
});

test('writeMap makes a stale tree current and keeps hand-written text', async () => {
  const files = await fresh();
  files['modules/zeta/AGENTS.md'] = `# zeta\n\nScope.\n\n${BLOCK_START}\nold\n${BLOCK_END}\n`;
  delete files['docs/modules.md'];
  const after = await withSet(files, (set) => {
    assert.deepEqual(writeMap(set, empty), []);
    return checkMap(set, empty);
  });
  assert.deepEqual(after, []);
});
