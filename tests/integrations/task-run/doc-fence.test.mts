// The helper that runs a skill page's documented fences.
import assert from 'node:assert/strict';
import { rm, stat } from 'node:fs/promises';
import test from 'node:test';
import { runFence } from '../../support/doc-fence.mts';

test('runFence inserts a fill value literally', async () => {
  const run = await runFence("printf %s '<value>'", { '<value>': '$&' }, {});
  try {
    assert.equal(run.out, '$&');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('runFence keeps the dir when a placeholder is unfilled', async () => {
  let dir: string | undefined;
  await assert.rejects(runFence("printf %s '<missing>'", {}, {}), (error: Error) => {
    dir = /in (\S+)$/.exec(error.message)?.[1];
    return dir !== undefined;
  });
  try {
    assert.ok(dir, 'the error names the dir');
    await stat(dir);
  } finally {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  }
});
