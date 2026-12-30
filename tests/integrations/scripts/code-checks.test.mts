// Feeds the lint and the type check known-bad input: each run uses this repository's biome.json or
// tsconfig.json over a file built here, so no committed file has to break either check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { runNode } from '../../support/process.mts';
import type { RunResult } from '../../support/process.mts';
import { tempDir } from '../../support/temp.mts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const BIOME_BIN = join(ROOT, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
const TSC_BIN = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

const LEVELS = 7;
// Each nested `if` adds its depth to the complexity, so seven of them give 28.
const COMPLEX = `export function deep(n: number): number {
${Array.from({ length: LEVELS }, (_, i) => `if (n > ${i}) {`).join('\n')}
return n;
${'}\n'.repeat(LEVELS)}return 0;
}
`;
const LONG = `export function long(): number {
  let total = 0;
${'  total += 1;\n'.repeat(85)}  return total;
}
`;
const SMALL = 'export const double = (n: number): number => n * 2;\n';
const WRONG = 'export const n: number = "x";\n';

// biome.json without its `vcs` block, which needs a git repository.
function configWithoutVcs(): string {
  const { vcs: _vcs, ...config } = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'));
  return JSON.stringify(config);
}

async function lint(text: string): Promise<RunResult> {
  const t = await tempDir({ files: { 'biome.json': configWithoutVcs(), 'x.mts': text } });
  try {
    // The formatter is left out: a layout finding would hide whether the rule went red.
    return await runNode(BIOME_BIN, ['lint', '--error-on-warnings', 'x.mts'], { cwd: t.dir });
  } finally {
    await t.cleanup();
  }
}

async function typeCheck(text: string): Promise<RunResult> {
  const config = JSON.stringify({
    extends: join(ROOT, 'tsconfig.json'),
    compilerOptions: { types: [] },
    include: ['x.mts'],
  });
  const t = await tempDir({ files: { 'tsconfig.json': config, 'x.mts': text } });
  try {
    return await runNode(TSC_BIN, ['-p', 'tsconfig.json'], { cwd: t.dir });
  } finally {
    await t.cleanup();
  }
}

test('the lint fails a function over the complexity limit', async () => {
  const result = await lint(COMPLEX);
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, /noExcessiveCognitiveComplexity/);
});

test('the lint fails a function over the length limit', async () => {
  const result = await lint(LONG);
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, /noExcessiveLinesPerFunction/);
});

test('the lint passes a small function', async () => {
  const result = await lint(SMALL);
  assert.equal(result.code, 0, result.stdout + result.stderr);
});

test('the type check fails a wrong type', async () => {
  const result = await typeCheck(WRONG);
  assert.notEqual(result.code, 0);
  assert.match(result.stdout, /TS2322/);
});

test('the type check passes a correct file', async () => {
  const result = await typeCheck(SMALL);
  assert.equal(result.code, 0, result.stdout + result.stderr);
});
