// A real handler loaded from source: the supervisor's worker file re-exports modules/<tool>/src/<tool>/handler.mts,
// and the hooked-rules handler reports one invalid rule file from the session-start path.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRuntime } from '../../modules/hook-runtime/src/hook-runtime/lib/runtime.mts';
import { startWorker } from '../../modules/hook-runtime/src/hook-runtime/lib/supervisor.mts';
import { sourceTool } from './source-tool.mts';
import { tempDir } from './temp.mts';

test('a real handler runs from source', async () => {
  const tool = await sourceTool('hooked-rules');
  const repo = await tempDir({ git: true });
  mkdirSync(join(repo.dir, '.agents', 'hooked-rules', 'bad.md'), { recursive: true });
  const handler = await startWorker(tool.dir, { tool: 'hooked-rules' });
  try {
    const runtime = createRuntime({ repoRoot: repo.dir, host: 'claude-code', handlers: [handler] });
    const result = await runtime.dispatch(
      { type: 'session.start', host: 'claude-code', afterCompact: false },
      { sessionId: 's1' },
    );
    assert.match(result.context ?? '', /hooked-rules: 1 issue found/);
    assert.ok((result.context ?? '').includes('.agents/hooked-rules/bad.md'), String(result.context));
  } finally {
    await handler.close();
    await tool.cleanup();
    await repo.cleanup();
  }
});
