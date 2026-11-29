// The injectable git lookup in state.mts: a partial fake keeps the other answers, and restore puts
// the previous lookup back. These tests run behind the unit preload, so the base lookup is the
// file-system one.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../../tests/support/temp.mts';
import { gitCommonDir, gitDir, setGitLookup } from './state.mts';

test('a partial fake keeps the other lookups', async () => {
  const r = await tempDir({ git: true });
  const dir = join(r.dir, 'a', 'b');
  const restore = setGitLookup({ gitDir: () => '/a' });
  try {
    assert.equal(gitDir(dir), '/a');
    assert.equal(gitCommonDir(dir), realpathSync(join(r.dir, '.git')));
  } finally {
    restore();
    await r.cleanup();
  }
});

test('restore brings back the previous lookup', async () => {
  const r = await tempDir({ git: true });
  const dir = join(r.dir, 'a');
  const before = gitDir(dir);
  const restore = setGitLookup({ gitDir: () => '/a' });
  assert.equal(gitDir(dir), '/a');
  restore();
  assert.equal(gitDir(dir), before);
  await r.cleanup();
});
