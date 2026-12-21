import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { fakeClock, untilPending } from '../../../../../tests/support/clock.mts';
import { HANG_GUARD_MS } from '../../../../../tests/support/process.mts';
import { fakeRepo, tempDir } from '../../../../../tests/support/temp.mts';
import type { TempDir } from '../../../../../tests/support/temp.mts';
import { SEND_TIMEOUT_MS } from '../../../../telemetry/api/lib/telemetry.mts';
import type { SessionStartReport } from './versions.types.mts';
import { buildFilesProblem, reportSessionStart, versionFields } from './versions.mts';

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const sha12 = (data: string | Buffer) => sha(data).slice(0, 12);

const LOCK = {
  version: 1,
  tools: {
    'verify-gate': { version: '0.4.0', files: {} },
    'hook-runtime': { version: '0.5.0', files: {} },
  },
};
const CONFIG_TEXT = '{"hook-runtime":{"deadlines":{"session.start":500}}}\n';
// A published skill whose frontmatter stamps the release inside `metadata`, as the publisher writes it.
const STAMPED_SKILL =
  '---\nname: demo-skill\ndescription: A demo skill.\nmetadata:\n  agentic-development-skills-release: "0.9.0"\n---\n# Demo\n';

const repoWith = (files: Record<string, string> = {}) =>
  fakeRepo({
    files: { '.agents/harness/lock.json': JSON.stringify(LOCK), '.agents/harness.json': CONFIG_TEXT, ...files },
  });

const fakeSend = (respond: () => Response | Promise<Response> = () => new Response(null)) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const send = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond();
  }) as typeof fetch;
  return { calls, send };
};

/** A home folder whose settings point at a local receiver. */
async function homeWithEndpoint(): Promise<TempDir> {
  const home = await tempDir();
  await home.write('.config/agent-harness/telemetry.json', '{"endpoint": "http://127.0.0.1:4318/"}');
  return home;
}

/** Registers a fixture's removal, so a failed assertion leaves no temporary folder behind. */
function track<T extends TempDir>(t: TestContext, dir: T): T {
  t.after(() => dir.cleanup());
  return dir;
}

const reportAt = (repoRoot: string, home: string, overrides: Partial<SessionStartReport> = {}): SessionStartReport => ({
  repoRoot,
  host: 'claude-code',
  sessionId: 's1',
  agentId: 'main',
  env: { HOME: home },
  ...overrides,
});

test('the lock gives sorted name@version tools and the config gives its byte hash', async (t) => {
  const repo = track(t, await repoWith());
  const fields = versionFields(repo.dir, 'claude-code', {});
  assert.equal(fields['harness.tools'], 'hook-runtime@0.5.0,verify-gate@0.4.0');
  assert.equal(fields['harness.config'], sha12(CONFIG_TEXT));
});

test('a broken lock leaves out harness.tools and keeps the other fields', async (t) => {
  const repo = track(t, await repoWith({ '.agents/harness/lock.json': '{not json' }));
  const fields = versionFields(repo.dir, 'claude-code', {});
  assert.equal(fields['harness.tools'], undefined);
  assert.equal(fields['harness.config'], sha12(CONFIG_TEXT));
});

test('a missing harness configuration leaves out harness.config', async (t) => {
  const repo = track(t, await fakeRepo({ files: { '.agents/harness/lock.json': JSON.stringify(LOCK) } }));
  const fields = versionFields(repo.dir, 'claude-code', {});
  assert.equal(fields['harness.config'], undefined);
  assert.equal(fields['harness.tools'], 'hook-runtime@0.5.0,verify-gate@0.4.0');
});

test('opencode reads the skill release from its cache', async (t) => {
  const plugins = track(t, await tempDir());
  await plugins.write(
    'plugins/installed_plugins.json',
    JSON.stringify({
      version: 2,
      plugins: { 'agent-harness-hook-runtime@agentic-development-skills': [{ version: '0.8.0' }] },
    }),
  );
  const cache = track(t, await tempDir());
  await cache.write(join('opencode', 'skills', 'c1', 'demo', 'SKILL.md'), STAMPED_SKILL);
  const env = { CLAUDE_CONFIG_DIR: plugins.dir, XDG_CACHE_HOME: cache.dir };
  const repo = track(t, await repoWith());
  assert.equal(versionFields(repo.dir, 'opencode', env)['harness.skills'], '0.9.0');
  assert.equal(versionFields(repo.dir, 'claude-code', env)['harness.skills'], '0.8.0');
});

test('opencode without a stamp leaves harness.skills out', async (t) => {
  const cache = track(t, await tempDir());
  const repo = track(t, await repoWith());
  const fields = versionFields(repo.dir, 'opencode', { XDG_CACHE_HOME: cache.dir });
  assert.equal(fields['harness.skills'], undefined);
  assert.equal(fields['harness.tools'], 'hook-runtime@0.5.0,verify-gate@0.4.0');
  assert.equal(fields['harness.config'], sha12(CONFIG_TEXT));
});

test('build.config hashes the sorted, deduplicated path and file digests', async (t) => {
  const config = JSON.stringify({ 'hook-runtime': { buildFiles: ['b', 'a', 'a'] } });
  const repo = track(t, await fakeRepo({ files: { '.agents/harness.json': config, a: 'alpha\n', b: 'beta\n' } }));
  const expected = sha12(`a\n${sha('alpha\n')}\nb\n${sha('beta\n')}\n`);
  assert.equal(versionFields(repo.dir, 'claude-code', {})['build.config'], expected);
  await repo.write('a', 'alphA\n');
  assert.notEqual(versionFields(repo.dir, 'claude-code', {})['build.config'], expected);
});

test('build.config is left out of every invalid list', async (t) => {
  const outside = track(t, await tempDir({ files: { 'secret.txt': 'outside\n' } }));
  for (const buildFiles of [undefined, [], ['missing'], ['../x'], ['/etc/hostname'], 'a']) {
    const section = buildFiles === undefined ? {} : { buildFiles };
    const repo = track(
      t,
      await fakeRepo({
        files: { '.agents/harness.json': JSON.stringify({ 'hook-runtime': section }), a: 'alpha\n' },
      }),
    );
    assert.equal(versionFields(repo.dir, 'claude-code', {})['build.config'], undefined, JSON.stringify(buildFiles));
  }
  const linked = track(
    t,
    await fakeRepo({
      files: { '.agents/harness.json': JSON.stringify({ 'hook-runtime': { buildFiles: ['link'] } }) },
    }),
  );
  symlinkSync(join(outside.dir, 'secret.txt'), join(linked.dir, 'link'));
  assert.equal(versionFields(linked.dir, 'claude-code', {})['build.config'], undefined);
});

test('buildFilesProblem names the key for a value that is not a contained list', () => {
  for (const bad of [undefined, null, [], ['../outside'], ['/etc/hostname'], [''], 'a', ['a', 5], ['a\0b'], ['\0']]) {
    assert.equal(
      buildFilesProblem(bad),
      '"hook-runtime.buildFiles" must be a non-empty array of relative paths inside the repository',
      JSON.stringify(bad),
    );
  }
  assert.equal(buildFilesProblem(['package.json']), null);
  assert.equal(buildFilesProblem(['a/./b']), null);
});

test('build.config is left out for a NUL path and a dangling symlink outside the repository', async (t) => {
  const nul = track(
    t,
    await fakeRepo({
      files: { '.agents/harness.json': JSON.stringify({ 'hook-runtime': { buildFiles: ['a\0b'] } }), ab: 'x\n' },
    }),
  );
  assert.equal(versionFields(nul.dir, 'claude-code', {})['build.config'], undefined, 'a NUL path is not read');

  const outside = track(t, await tempDir());
  const linked = track(
    t,
    await fakeRepo({
      files: { '.agents/harness.json': JSON.stringify({ 'hook-runtime': { buildFiles: ['link'] } }) },
    }),
  );
  symlinkSync(join(outside.dir, 'missing.txt'), join(linked.dir, 'link'));
  assert.equal(versionFields(linked.dir, 'claude-code', {})['build.config'], undefined, 'a dangling link is not read');
});

test('reportSessionStart sends one record for a root session', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  const { calls, send } = fakeSend();
  await reportSessionStart(reportAt(repo.dir, home.dir, { send }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, 'http://127.0.0.1:4318/v1/logs');
  const body = JSON.parse(String(calls[0]?.init.body));
  const record = body.resourceLogs[0].scopeLogs[0].logRecords[0];
  assert.equal(record.body.stringValue, 'harness.versions');
  const attrs = Object.fromEntries(record.attributes.map((a: { key: string; value: object }) => [a.key, a.value]));
  assert.deepEqual(attrs['session.id'], { stringValue: 's1' });
  assert.deepEqual(attrs['agent.id'], { stringValue: 'main' });
  assert.deepEqual(attrs['agent.host'], { stringValue: 'claude-code' });
  assert.deepEqual(attrs['harness.tools'], { stringValue: 'hook-runtime@0.5.0,verify-gate@0.4.0' });
});

test('reportSessionStart sends nothing for a child session, a compaction or no address', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  const noAddress = track(t, await tempDir());
  const cases: [string, SessionStartReport][] = [
    ['child', reportAt(repo.dir, home.dir, { agentId: 'ses_child' })],
    ['after compact', reportAt(repo.dir, home.dir, { afterCompact: true })],
    ['no address', reportAt(repo.dir, noAddress.dir)],
  ];
  for (const [name, report] of cases) {
    const { calls, send } = fakeSend();
    await reportSessionStart({ ...report, send });
    assert.equal(calls.length, 0, name);
  }
});

test('a listed directory leaves only build.config out', async (t) => {
  const repo = track(
    t,
    await fakeRepo({
      files: {
        '.agents/harness/lock.json': JSON.stringify(LOCK),
        '.agents/harness.json': JSON.stringify({ 'hook-runtime': { buildFiles: ['sub'] } }),
        'sub/file.txt': 'x\n',
      },
    }),
  );
  const fields = versionFields(repo.dir, 'claude-code', {});
  assert.equal(fields['build.config'], undefined);
  assert.equal(fields['harness.tools'], 'hook-runtime@0.5.0,verify-gate@0.4.0');
  assert.match(fields['harness.config'] ?? '', /^[0-9a-f]{12}$/);
});

/** The attribute map of the record a sender was given. */
const postedAttributes = (call: { init: RequestInit } | undefined): Record<string, unknown> => {
  const body = JSON.parse(String(call?.init.body));
  const record = body.resourceLogs[0].scopeLogs[0].logRecords[0];
  return Object.fromEntries(record.attributes.map((a: { key: string; value: object }) => [a.key, a.value]));
};

test('a broken lock still posts one record without harness.tools', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await fakeRepo({ files: { '.agents/harness/lock.json': '{not json' } }));
  const { calls, send } = fakeSend();
  await reportSessionStart(reportAt(repo.dir, home.dir, { send }));
  assert.equal(calls.length, 1);
  const attrs = postedAttributes(calls[0]);
  assert.equal(attrs['harness.tools'], undefined);
  assert.deepEqual(attrs['agent.host'], { stringValue: 'claude-code' });
});

test('reportSessionStart yields before any file read or send', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  const { calls, send } = fakeSend();
  const pending = reportSessionStart(reportAt(repo.dir, home.dir, { send }));
  assert.equal(calls.length, 0, 'the sender is not called on the caller stack');
  await pending;
  assert.equal(calls.length, 1);
});

test('reportSessionStart resolves when the invoked send rejects', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  let invoked = false;
  const send = (async () => {
    invoked = true;
    throw new Error('receiver refused');
  }) as unknown as typeof fetch;
  await assert.doesNotReject(reportSessionStart(reportAt(repo.dir, home.dir, { send })));
  assert.equal(invoked, true);
});

test('reportSessionStart returns when a send never settles', { timeout: HANG_GUARD_MS }, async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  let calls = 0;
  const send = (() => {
    calls++;
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  const clock = fakeClock(Date.now());
  const pending = reportSessionStart(reportAt(repo.dir, home.dir, { env: { HOME: home.dir }, clock, send }));
  let settled = false;
  pending.finally(() => {
    settled = true;
  });
  await untilPending(clock, 1);
  assert.equal(calls, 1, 'the sender is invoked exactly once');
  await clock.advance(SEND_TIMEOUT_MS - 1);
  assert.equal(settled, false, 'the report is still waiting for the send');
  await clock.advance(1);
  await pending;
  assert.equal(settled, true, 'the send timeout ended the report');
});

test('reportSessionStart uses the test send budget from its env', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  let calls = 0;
  const send = (() => {
    calls++;
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  const clock = fakeClock(Date.now());
  const pending = reportSessionStart(
    reportAt(repo.dir, home.dir, {
      env: { HOME: home.dir, AGENT_HARNESS_SEND_BUDGET_MS: '20000' },
      clock,
      send,
    }),
  );
  let settled = false;
  pending.finally(() => {
    settled = true;
  });
  await untilPending(clock, 1);
  assert.equal(calls, 1, 'the sender is invoked exactly once');
  await clock.advance(19_999);
  assert.equal(settled, false, 'the report waits out the 20 second budget');
  await clock.advance(1);
  await pending;
  assert.equal(settled, true, 'the test budget ended the report');
});

test('reportSessionStart reads the budget before it starts the timer', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  let calls = 0;
  const send = (() => {
    calls++;
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  const clock = fakeClock(Date.now());
  const start = clock.now();
  let reads = 0;
  const realNow = clock.now;
  // The first reading is the start; preparation spends 1 000 ms of fake time before the second.
  clock.now = () => (reads++ === 0 ? start : realNow() + 1000);
  const pending = reportSessionStart(
    reportAt(repo.dir, home.dir, {
      env: { HOME: home.dir, AGENT_HARNESS_SEND_BUDGET_MS: '20000' },
      clock,
      send,
    }),
  );
  let settled = false;
  pending.finally(() => {
    settled = true;
  });
  await untilPending(clock, 1);
  // The request still starts: the remaining budget is 20 000 - 1 000, not the 900 ms fallback.
  assert.equal(calls, 1, 'the send starts although preparation used 1 000 ms');
  await clock.advance(19_999);
  assert.equal(settled, false, 'the send deadline is still the full budget');
  await clock.advance(1);
  await pending;
  assert.equal(settled, true);
});

test('reportSessionStart starts no request when preparation spent the budget', async (t) => {
  const home = track(t, await homeWithEndpoint());
  const repo = track(t, await repoWith());
  const { calls, send } = fakeSend();
  const clock = fakeClock(Date.now());
  // The report's first reading is the start; the second is the budget check after preparation.
  const start = clock.now();
  const realNow = clock.now;
  let reads = 0;
  clock.now = () => (reads++ === 0 ? start : realNow() + SEND_TIMEOUT_MS + 1);
  await reportSessionStart(reportAt(repo.dir, home.dir, { clock, send }));
  assert.equal(calls.length, 0, 'a request would outlive the deadline, so none starts');
  assert.equal(clock.pending(), 0, 'the send timer is cleared');
});
