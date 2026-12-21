// Unit tests for the built-tool guard: a folder the build has not written names the command that writes it.
// No test here reads dist/: the folders are temporary.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';

import { requireBuilt } from './assets.mts';
import { tempDir } from './temp.mts';

test('requireBuilt returns a folder that exists', async () => {
  const t = await tempDir();
  try {
    assert.equal(requireBuilt(t.dir), t.dir);
  } finally {
    await t.cleanup();
  }
});

test('requireBuilt names pnpm run build for a missing folder', async () => {
  const t = await tempDir();
  try {
    const missing = join(t.dir, 'dist', 'skills', 'x', 'assets', 'x');
    assert.throws(() => requireBuilt(missing), { message: `${missing} is missing: run pnpm run build` });
  } finally {
    await t.cleanup();
  }
});
