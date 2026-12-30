import assert from 'node:assert/strict';
import { test } from 'node:test';
import { patchPaths } from './patch-paths.mts';

test('every header is listed in patch order', () => {
  const text =
    '*** Begin Patch\n*** Add File: a.txt\n+x\n*** Update File: b.txt\n*** Move to: c.txt\n@@\n-1\n+2\n*** Delete File: d.txt\n*** End Patch';
  assert.deepEqual(patchPaths(text), ['a.txt', 'b.txt', 'c.txt', 'd.txt']);
});

test('an indented header inside an update is file content', () => {
  assert.deepEqual(patchPaths('*** Update File: a.txt\n@@\n *** Add File: no.txt\n'), ['a.txt']);
});

test('a value that is not text has no paths', () => assert.deepEqual(patchPaths(undefined), []));
