// The Claude Code entry reports `harness.versions` at a session start beside the dispatch (design
// D2): the settings file alone decides whether a request is made, and the hook's text never changes.
// In process only: `CLAUDE_PROJECT_DIR` equals the payload cwd, so no git lookup runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo, tempDir } from '../../tests/support/temp.mts';
import { main } from './claude.mts';

const FIXTURES = join(import.meta.dirname, '..', '..', 'tests', 'support', 'fixtures', 'claude');
const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];

function sessionStart(root: string, source = 'startup') {
  return JSON.parse(readFileSync(join(FIXTURES, `SessionStart-${source}.json`), 'utf8').replaceAll('/REPO', root));
}

// `postEvent` resolves `globalThis.fetch` per call, so replacing it here reaches the send.
function recordingFetch() {
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: unknown) => {
    calls.push(String(url));
    return new Response('', { status: 200 });
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = real;
    },
  };
}

function run(repo: string, home: string, payload: unknown) {
  return main({ stdin: JSON.stringify(payload), cwd: repo, env: { HOME: home, CLAUDE_PROJECT_DIR: repo } });
}

test('a session start without an address makes no request and keeps the text', async (t) => {
  const repo = await fakeRepo();
  t.after(repo.cleanup);
  const home = await tempDir();
  t.after(home.cleanup);
  const fetch = recordingFetch();
  t.after(fetch.restore);

  const payload = sessionStart(repo.dir);
  const baseline = await run(repo.dir, home.dir, payload);
  // A file that is absent, that holds `{}`, and one that holds text rather than JSON all mean no address.
  for (const settings of [null, '{}', 'nonsense']) {
    if (settings !== null) await home.write(join(...SETTINGS), settings);
    const result = await run(repo.dir, home.dir, payload);
    assert.equal(result.text, baseline.text, `settings ${settings ?? 'absent'}`);
  }
  assert.deepEqual(fetch.calls, []);
});

test('a session start with an address posts once and keeps the text', async (t) => {
  const repo = await fakeRepo();
  t.after(repo.cleanup);
  const bare = await tempDir();
  t.after(bare.cleanup);
  const home = await tempDir();
  t.after(home.cleanup);
  const fetch = recordingFetch();
  t.after(fetch.restore);

  const payload = sessionStart(repo.dir);
  const baseline = await run(repo.dir, bare.dir, payload);
  await home.write(join(...SETTINGS), JSON.stringify({ endpoint: 'http://127.0.0.1:4318/' }));
  const result = await run(repo.dir, home.dir, payload);
  assert.equal(result.text, baseline.text);
  assert.deepEqual(fetch.calls, ['http://127.0.0.1:4318/v1/logs']);
});

test('a session start after a compaction posts nothing', async (t) => {
  const repo = await fakeRepo();
  t.after(repo.cleanup);
  const bare = await tempDir();
  t.after(bare.cleanup);
  const home = await tempDir();
  t.after(home.cleanup);
  const fetch = recordingFetch();
  t.after(fetch.restore);

  const payload = sessionStart(repo.dir, 'compact');
  const baseline = await run(repo.dir, bare.dir, payload);
  await home.write(join(...SETTINGS), JSON.stringify({ endpoint: 'http://127.0.0.1:4318' }));
  const result = await run(repo.dir, home.dir, payload);
  assert.equal(result.text, baseline.text);
  assert.deepEqual(fetch.calls, []);
});
