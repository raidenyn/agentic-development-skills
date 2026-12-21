import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

import { missingRefs } from './check-refs.mts';

const market = (...refs: string[]) => ({
  plugins: refs.map((ref, i) => ({ name: `p${i}`, source: { source: 'git-subdir', ref } })),
});

test('missingRefs returns [] when every plugin ref is a remote tag', () => {
  assert.deepEqual(missingRefs(market('dist-v0.2.0', 'dist-v0.2.0'), ['v0.2.0', 'dist-v0.2.0']), []);
});

test('missingRefs names a ref the remote lacks, once', () => {
  assert.deepEqual(missingRefs(market('dist-v0.3.0', 'dist-v0.3.0'), ['v0.3.0']), ['dist-v0.3.0']);
});

test('missingRefs accepts a marketplace whose refs are v1.5.0', () => {
  assert.deepEqual(missingRefs(market('v1.5.0'), ['v1.5.0']), []);
});

test('missingRefs ignores sources without a ref and malformed input', () => {
  assert.deepEqual(missingRefs({ plugins: [{ name: 'a', source: './x' }, { name: 'b' }] }, []), []);
  assert.deepEqual(missingRefs(null, []), []);
});

test('check-refs.mts has no relative import, so it runs from any folder', async () => {
  const text = await readFile(new URL('./check-refs.mts', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /from\s+['"]\.{1,2}\//);
  assert.doesNotMatch(text, /import\(\s*['"]\.{1,2}\//);
});
