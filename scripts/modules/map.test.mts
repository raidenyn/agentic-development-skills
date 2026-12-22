// Unit tests for the generated block of each module's AGENTS.md, rendered from the module's manifest.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../tests/support/temp.mts';
import { loadModules } from './manifest.mts';
import { applyBlock, BLOCK_END, BLOCK_START, checkMap, MODULE_ORDER, renderBlock, writeMap } from './map.mts';
import { type Json, manifest, tree } from './test-fixtures.mts';

const mods: Json[] = [
  manifest('zeta'),
  manifest('hook-runtime', { layer: 'foundation', uses: ['telemetry'] }),
  manifest('telemetry', { layer: 'foundation' }),
  manifest('execution', { layer: 'workflow', uses: ['hook-runtime'] }),
];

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

function readZeta(root: string): string {
  return readFileSync(join(root, 'modules/zeta/AGENTS.md'), 'utf8');
}

async function fresh(): Promise<Record<string, string>> {
  return withSet({}, (set) => agentsFor(set));
}

test('current blocks pass', async () => {
  assert.deepEqual(await withSet(await fresh(), (set) => checkMap(set)), []);
});

test('reports a stale block', async () => {
  const files = await fresh();
  files['modules/zeta/AGENTS.md'] = `# zeta\n\n${BLOCK_START}\nold\n${BLOCK_END}\n`;
  const found = await withSet(files, (set) => checkMap(set));
  assert.deepEqual(found, [{ rule: 'map', file: 'modules/zeta/AGENTS.md', target: 'stale' }]);
});

test('reports a block without markers', async () => {
  const files = await fresh();
  files['modules/zeta/AGENTS.md'] = '# zeta\n';
  const found = await withSet(files, (set) => checkMap(set));
  assert.deepEqual(found, [{ rule: 'map', file: 'modules/zeta/AGENTS.md', target: 'markers' }]);
});

test('writeMap changes only the AGENTS.md blocks and keeps hand-written text', async () => {
  const files = await fresh();
  files['modules/zeta/AGENTS.md'] = `# zeta\n\nScope.\n\n${BLOCK_START}\nold\n${BLOCK_END}\n`;
  const out = await withSet(files, (set) => {
    const written = writeMap(set);
    return { written, after: checkMap(set), docs: existsSync(join(set.root, 'docs')), zeta: readZeta(set.root) };
  });
  assert.deepEqual(out.written, []);
  assert.deepEqual(out.after, []);
  assert.equal(out.docs, false);
  assert.match(out.zeta, /^# zeta\n\nScope\.\n\n/);
});
