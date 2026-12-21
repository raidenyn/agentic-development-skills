// The supervisor starts its worker entry from source as well as from the built tool, and a handler
// worker keeps the unit preload's file-system git lookup.
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../../../../tests/support/temp.mts';
import { createRuntime } from './runtime.mts';
import { startWorker } from './supervisor.mts';

test('a handler worker sees the fs git lookup', async () => {
  const repo = await tempDir({ git: true });
  const fixture = join(import.meta.dirname, '..', '..', '..', 'tests', 'support', 'fixtures', 'git-handler');
  const handler = await startWorker(fixture, { tool: 'git-fixture' });
  try {
    const runtime = createRuntime({ repoRoot: repo.dir, host: 'claude-code', handlers: [handler] });
    const result = await runtime.dispatch({ type: 'prompt', host: 'claude-code', prompt: 'hello' });
    assert.equal(result.context, realpathSync(join(repo.dir, '.git')));
  } finally {
    await handler.close();
    await repo.cleanup();
  }
});
