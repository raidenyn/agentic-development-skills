// The file-system git lookup used by unit tests: it walks up from a folder to the nearest `.git`
// directory and never runs git.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fsGitLookup } from './git.mts';
import { tempDir } from './temp.mts';

test('the fs lookup finds .git', async () => {
  const r = await tempDir({ git: true });
  const lookup = fsGitLookup();
  const nested = join(r.dir, 'a', 'b');
  try {
    assert.equal(lookup.gitDir(nested), realpathSync(join(r.dir, '.git')));
    assert.equal(lookup.gitCommonDir(nested), realpathSync(join(r.dir, '.git')));
    assert.equal(lookup.showToplevel(nested), realpathSync(r.dir));
    assert.equal(lookup.isWorkTree(nested), true);
  } finally {
    await r.cleanup();
  }
});

test('outside any .git the lookup finds nothing', async () => {
  const r = await tempDir();
  try {
    assert.equal(fsGitLookup().showToplevel(join(r.dir, 'a')), null);
    assert.equal(fsGitLookup().isWorkTree(join(r.dir, 'a')), false);
  } finally {
    await r.cleanup();
  }
});
