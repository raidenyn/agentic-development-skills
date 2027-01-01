// The Claude Code entry reports `harness.versions` at a session start beside the dispatch (design
// D2): the settings file alone decides whether a request is made, and the hook's text never changes.
// In process only: `CLAUDE_PROJECT_DIR` equals the payload cwd, so no git lookup runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { fakeClock, untilPending } from '../../../../tests/support/clock.mts';
import { fakeRepo, tempDir } from '../../../../tests/support/temp.mts';
import { installTool } from '../../api/lib/install.mts';
import { closeAll, main, onSignal } from './claude.mts';
import { claudeReportsCall } from './lib/claude-adapter.mts';

const FIXTURES = join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'fixtures', 'claude');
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

// A `turn.end` handler that reports one record, with a handler budget long enough that a 20 s send
// window is not capped: written inline so the test owns every byte of the fixture.
const TURN_END_REPORTER = `export default {
  name: 'turn-end-reporter',
  events: ['turn.end'],
  timeouts: { 'turn.end': 60000 },
  handle(event, ctx) {
    ctx.report([{ name: 'harness.test', fields: { trigger: event.type } }]);
    return null;
  },
};
`;

async function installTurnEndReporter(root: string, t: TestContext): Promise<void> {
  const fixture = await tempDir({
    files: {
      'tool.json': JSON.stringify({ name: 'turn-end-reporter', version: '0.1.0', handler: true }),
      'handler.mjs': TURN_END_REPORTER,
    },
  });
  t.after(fixture.cleanup);
  const installed = installTool({ sourceDir: fixture.dir, repoRoot: root });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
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

test('a stop hook passes its env to the runtime test send budget', async (t) => {
  const repo = await fakeRepo();
  t.after(repo.cleanup);
  await installTurnEndReporter(repo.dir, t);
  t.after(() => closeAll());
  const home = await tempDir();
  t.after(home.cleanup);
  const now = Date.now();
  const payload = JSON.parse(readFileSync(join(FIXTURES, 'Stop.json'), 'utf8').replaceAll('/REPO', repo.dir));
  const result = await main({
    stdin: JSON.stringify(payload),
    cwd: repo.dir,
    env: { HOME: home.dir, CLAUDE_PROJECT_DIR: repo.dir, AGENT_HARNESS_SEND_BUDGET_MS: '20000' },
    now: () => now,
  });
  assert.equal(result.reports?.length, 1, 'the handler report was recorded');
  assert.equal(result.reports?.[0]?.deadlineAt, now + 20_000, 'the budget came from main env, not process.env');
});

test('onSignal bounds a release that never settles at 1 second', async () => {
  const clock = fakeClock(Date.now());
  let exitCode: number | undefined;
  let closed = false;
  const pending = onSignal({
    pending: { release: () => new Promise<void>(() => {}) },
    closeAll: async () => {
      closed = true;
    },
    exit: (code) => {
      exitCode = code;
    },
    clock,
  });
  let settled = false;
  pending.finally(() => {
    settled = true;
  });
  await untilPending(clock, 1);
  await clock.advance(999);
  assert.equal(settled, false, 'the release is still running');
  assert.equal(closed, false, 'the runtimes are not closed before the bound');
  await clock.advance(1);
  await pending;
  assert.equal(closed, true, 'the runtimes close after the bound');
  assert.equal(exitCode, 0);
});

test('claudeReportsCall follows the version, the cloud flag and the agent', () => {
  const rows: [string | undefined, string | undefined, string, boolean][] = [
    ['claude-code_2-1-332_harness', undefined, 'main', true],
    ['claude-code_2-1-331_harness', undefined, 'main', false],
    ['claude-code_2-1-353_harness', 'true', 'main', false],
    ['claude-code_2-1-354_harness', 'true', 'main', true],
    ['claude-code_2-2-0_harness', 'true', 'main', true],
    ['claude-code_2-1-358_harness', undefined, 'a1', false],
    [undefined, undefined, 'main', false],
    ['other_2-1-358_x', undefined, 'main', false],
  ];
  for (const [agentVar, remote, agent, expected] of rows) {
    const env = { AI_AGENT: agentVar, CLAUDE_CODE_REMOTE: remote };
    assert.equal(claudeReportsCall({ agent }, env), expected, `${agentVar} ${remote} ${agent}`);
  }
});
