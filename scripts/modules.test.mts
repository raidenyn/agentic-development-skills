// Unit tests for the modules CLI: check, check --write-crossings, map and map --check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../tests/support/temp.mts';
import { formatFinding, main } from './modules.mts';
import type { GitRun } from './modules/base.types.mts';
import { BLOCK_END, BLOCK_START } from './modules/map.mts';
import { manifest, tree } from './modules/test-fixtures.mts';

const noGit: GitRun = () => ({ code: 128, stdout: '', stderr: 'not a repo' });

function fixture(): Record<string, string> {
  return {
    ...tree([manifest('planning', { layer: 'workflow' }), manifest('execution', { layer: 'workflow' })]),
    'modules/crossings.json': '{\n  "crossings": []\n}\n',
    'modules/planning/AGENTS.md': `# planning\n\n${BLOCK_START}${BLOCK_END}\n`,
    'modules/execution/AGENTS.md': `# execution\n\n${BLOCK_START}${BLOCK_END}\n`,
    'modules/planning/skills/rfc-breakdown/SKILL.md': '# rfc-breakdown\n',
  };
}

async function cli(files: Record<string, string>, ...runs: string[][]) {
  const t = await tempDir({ files });
  const lines: string[] = [];
  const codes: number[] = [];
  try {
    for (const argv of runs) {
      codes.push(await main(argv, { root: t.dir, env: {}, run: noGit, err: (l) => lines.push(l) }));
    }
    return { codes, lines, dir: t.dir, read: (rel: string) => readFileSync(join(t.dir, rel), 'utf8') };
  } finally {
    await t.cleanup();
  }
}

test('a clean tree exits 0 and prints nothing', async () => {
  const r = await cli(fixture(), ['map'], ['check']);
  assert.deepEqual(r.codes, [0, 0]);
  assert.deepEqual(r.lines, []);
});

test('two findings print two lines', async () => {
  const files = { ...fixture(), 'modules/stray.txt': 'x\n', 'modules/zz/README.md': 'x\n' };
  const r = await cli(files, ['map'], ['check']);
  assert.equal(r.codes[1], 1);
  assert.deepEqual(r.lines, ['files: modules/stray.txt -> modules/stray.txt', 'files: modules/zz -> module.json']);
});

test('map writes then map --check passes', async () => {
  const r = await cli(fixture(), ['map', '--check'], ['map'], ['map', '--check']);
  assert.deepEqual(r.codes, [1, 0, 0]);
  assert.deepEqual(r.lines, [
    'map: docs/modules.md -> missing',
    'map: modules/planning/AGENTS.md -> stale',
    'map: modules/execution/AGENTS.md -> stale',
  ]);
});

test('write-crossings fails on its new empty removedBy', async () => {
  const files = { ...fixture(), 'modules/execution/skills/task-run/SKILL.md': 'Then rfc-breakdown.\n' };
  const t = await tempDir({ files });
  const lines: string[] = [];
  try {
    const deps = { root: t.dir, env: {}, run: noGit, err: (l: string) => lines.push(l) };
    await main(['map'], deps);
    assert.equal(await main(['check', '--write-crossings'], deps), 1);
    assert.deepEqual(lines, [
      'crossings: modules/execution/skills/task-run/SKILL.md -> removedBy: skill-name rfc-breakdown (planning)',
      'map: docs/modules.md -> stale',
    ]);
    const list = JSON.parse(readFileSync(join(t.dir, 'modules/crossings.json'), 'utf8'));
    assert.equal(list.crossings[0].removedBy, '');
  } finally {
    await t.cleanup();
  }
});

test('a missing crossings list fails check', async () => {
  const files = fixture();
  delete files['modules/crossings.json'];
  const r = await cli(files, ['map'], ['check']);
  assert.equal(r.codes[1], 1);
  assert.deepEqual(r.lines, ['crossings: modules/crossings.json -> missing']);
});

test('unknown command exits 2', async () => {
  const r = await cli(fixture(), ['nope']);
  assert.deepEqual(r.codes, [2]);
  assert.match(r.lines[0]!, /usage/i);
});

test('formatFinding appends the module when set', () => {
  assert.equal(formatFinding({ rule: 'import', file: 'a', target: 'b' }), 'import: a -> b');
  assert.equal(formatFinding({ rule: 'import', file: 'a', target: 'b', module: 'm' }), 'import: a -> b (m)');
});
