// The record of started calls on the built Claude Code and Codex entries (design D1 to D3): what a
// call leaves behind, when it goes, and what a resumed session is told. It runs the built tool.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { claudePayload } from '../../../../tests/support/claude-payloads.mts';
import { codexPayload } from '../../../../tests/support/codex-payloads.mts';
import { guardDeadlines, runNode, until } from '../../../../tests/support/process.mts';
import { linkedWorktree, tempDir, tempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv, stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

stretchChildTimeouts();

const { installTool } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'install.mjs')).href);
const CLAUDE_MJS = join(ASSETS.hookRuntime, 'claude.mjs');
const CODEX_MJS = join(ASSETS.hookRuntime, 'codex.mjs');

const cleanups: (() => Promise<void> | void)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

function addHandler(root: string, events: string[], body: string): void {
  const src = join(root, '.agents', 'src-test-handler');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name: 'test-handler', version: '0.1.0', handler: true }));
  writeFileSync(
    join(src, 'handler.mjs'),
    `export default { name: 'test-handler', events: ${JSON.stringify(events)},\n${body} };\n`,
  );
  assert.equal(installTool({ sourceDir: src, repoRoot: root }).code, 0);
  guardDeadlines(root);
}

async function repo(events: string[] = [], body = '') {
  const r = await tempRepo();
  cleanups.push(r.cleanup);
  if (events.length) addHandler(r.dir, events, body);
  return r;
}

type Hosts = 'claude' | 'codex';
const HOSTS: Record<Hosts, { entry: string; folder: string; payload: typeof claudePayload }> = {
  claude: { entry: CLAUDE_MJS, folder: 'claude-code', payload: claudePayload },
  codex: { entry: CODEX_MJS, folder: 'codex', payload: codexPayload },
};

// The entry is started in `at`, as the host starts it in the session's folder; Claude Code also says
// which checkout the session belongs to.
async function run(host: Hosts, at: string, payload: unknown, env: Record<string, string> = {}) {
  const claude = host === 'claude' ? { CLAUDE_PROJECT_DIR: at } : {};
  const out = await runNode(HOSTS[host].entry, [], {
    cwd: at,
    input: JSON.stringify(payload),
    // The suite may itself run under Claude Code, so the version and cloud flags are set here.
    env: { ...claude, ...slowClockEnv(), AI_AGENT: '', CLAUDE_CODE_REMOTE: '', ...env },
  });
  assert.equal(out.code, 0, out.stderr);
  return out;
}

const payload = (host: Hosts, name: string, root: string, extra: Record<string, unknown> = {}) => ({
  ...HOSTS[host].payload(name, root),
  ...extra,
});

const folderOf = (root: string, host: Hosts, session: unknown) =>
  join(root, '.git', 'agent-harness', 'calls', `${HOSTS[host].folder}-${session}`);

function calls(root: string, host: Hosts, session: unknown): any[] {
  const folder = folderOf(root, host, session);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')));
}

const callsAfter = (root: string, host: Hosts, pre: Record<string, any>) => calls(root, host, pre.session_id);

for (const host of ['claude', 'codex'] as const) {
  test(`an allowed call is recorded without a handler (${host})`, async () => {
    const r = await repo();
    const pre = payload(host, 'PreToolUse-Bash', r.dir);
    const out = await run(host, r.dir, pre);
    assert.equal(out.stdout, '');
    const [call, ...rest] = callsAfter(r.dir, host, pre);
    assert.equal(rest.length, 0);
    assert.deepEqual(
      [call.id, call.tool, call.agent, call.input],
      [pre.tool_use_id, 'Bash', 'main', pre.tool_input.command],
    );
  });
}

test('an allowed call is recorded with a handler that lets it pass', async () => {
  const r = await repo(['tool.before'], `handle: () => null`);
  const pre = payload('claude', 'PreToolUse-Bash', r.dir);
  await run('claude', r.dir, pre);
  assert.equal(callsAfter(r.dir, 'claude', pre).length, 1);
});

const NOT_RECORDED: [string, string, string][] = [
  ['a denied call', 'PreToolUse-Bash', `handle: () => ({ deny: 'no' })`],
  ['an armed failure', 'PreToolUse-Bash', `handle: (e, c) => { c.failClosed('x'); throw new Error('boom'); }`],
  ['a read call', 'PreToolUse-Read', `handle: () => null`],
];
for (const [what, name, body] of NOT_RECORDED) {
  test(`no record for ${what}`, async () => {
    const r = await repo(['tool.before'], body);
    const pre = payload('claude', name, r.dir);
    await run('claude', r.dir, pre);
    assert.equal(callsAfter(r.dir, 'claude', pre).length, 0);
  });
}

test('a handler that only throws fails open and leaves a record', async () => {
  const r = await repo(['tool.before'], `handle: () => { throw new Error('boom'); }`);
  const pre = payload('claude', 'PreToolUse-Bash', r.dir);
  await run('claude', r.dir, pre);
  assert.equal(callsAfter(r.dir, 'claude', pre).length, 1);
});

const COUNT = `handle: async (e, c) => {
  const { existsSync, readdirSync } = await import('node:fs');
  const dir = c.repoRoot + '/.git/agent-harness/calls';
  const n = existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json')).length : 0;
  return { context: String(n) };
}`;

for (const event of ['PostToolUse', 'PostToolUseFailure']) {
  test(`${event} removes the record before handlers run`, async () => {
    const r = await repo(['tool.after'], COUNT);
    const pre = payload('claude', 'PreToolUse-Bash', r.dir);
    await run('claude', r.dir, pre);
    const done = payload('claude', 'PostToolUse-Bash', r.dir, {
      hook_event_name: event,
      tool_use_id: pre.tool_use_id,
    });
    const out = await run('claude', r.dir, done);
    assert.equal(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, '0');
  });
}

test("a turn end closes the agent's calls", async () => {
  const r = await repo();
  const main = payload('claude', 'PreToolUse-Bash', r.dir);
  const child = payload('claude', 'PreToolUse-Bash-agent', r.dir);
  await run('claude', r.dir, main);
  await run('claude', r.dir, child);
  await run('claude', r.dir, payload('claude', 'Stop', r.dir));
  assert.deepEqual(
    callsAfter(r.dir, 'claude', main).map((call) => call.agent),
    [child.agent_id],
  );
  await run('claude', r.dir, payload('claude', 'SubagentStop-agent', r.dir));
  assert.equal(callsAfter(r.dir, 'claude', main).length, 0);
});

async function elsewhere() {
  const r = await repo();
  const other = await repo();
  const outside = await tempDir();
  const wt = await linkedWorktree(r);
  cleanups.push(outside.cleanup, wt.cleanup);
  return { r, cwds: [other.dir, outside.dir, wt.dir] };
}

for (const end of ['PostToolUse-Bash', 'Stop']) {
  test(`a command that leaves the repository is still closed by ${end}`, async () => {
    const { r, cwds } = await elsewhere();
    for (const host of ['claude', 'codex'] as const) {
      for (const cwd of cwds) {
        const pre = payload(host, 'PreToolUse-Bash', r.dir);
        await run(host, r.dir, pre);
        const done = payload(host, end, r.dir, { cwd, tool_use_id: pre.tool_use_id });
        const out = await run(host, r.dir, done);
        assert.equal(out.stdout, '', `${host} ${cwd}`);
        assert.equal(callsAfter(r.dir, host, pre).length, 0, `${host} ${cwd}`);
      }
    }
  });
}

test('a call made outside the repository is recorded in the session checkout', async () => {
  const { r, cwds } = await elsewhere();
  for (const host of ['claude', 'codex'] as const) {
    for (const [index, cwd] of cwds.entries()) {
      const pre = payload(host, 'PreToolUse-Bash', r.dir, { cwd, tool_use_id: `away-${index}` });
      const out = await run(host, r.dir, pre);
      assert.equal(out.stdout, '', `${host} ${cwd}`);
      assert.ok(
        callsAfter(r.dir, host, pre).some((call) => call.id === pre.tool_use_id),
        `${host} ${cwd}`,
      );
    }
  }
});

test('a linked worktree shares the folder', async () => {
  const r = await repo();
  const wt = await linkedWorktree(r);
  cleanups.push(wt.cleanup);
  cpSync(ASSETS.hookRuntime, join(wt.dir, '.agents', 'harness', 'hook-runtime'), { recursive: true });
  const pre = payload('claude', 'PreToolUse-Bash', r.dir, { cwd: wt.dir });
  await run('claude', r.dir, pre);
  assert.equal(callsAfter(r.dir, 'claude', pre).length, 1);
});

test('a folder that cannot be written changes nothing', async () => {
  const r = await repo();
  mkdirSync(join(r.dir, '.git', 'agent-harness'), { recursive: true });
  writeFileSync(join(r.dir, '.git', 'agent-harness', 'calls'), '');
  const out = await run('claude', r.dir, payload('claude', 'PreToolUse-Bash', r.dir));
  assert.equal(out.stdout, '');
});

const RESUME = { source: 'resume' };
const CURRENT = { AI_AGENT: 'claude-code_2-1-358_harness' };
const NOTICE = /^hook-runtime: 1 tool call /;

const startOf = (host: Hosts, root: string, source = RESUME) =>
  host === 'claude'
    ? payload('claude', `SessionStart-${source.source}`, root)
    : payload('codex', 'SessionStart-startup', root, source);

// A start of the session whose call `pre` recorded.
const resume = (host: Hosts, at: string, pre: Record<string, any>, env: Record<string, string> = {}, source = RESUME) =>
  run(host, at, { ...startOf(host, at, source), session_id: pre.session_id }, env);

const contextOf = (out: { stdout: string }): string =>
  out.stdout ? JSON.parse(out.stdout).hookSpecificOutput.additionalContext : '';

async function recorded(host: Hosts, root: string, name = 'PreToolUse-Bash') {
  const pre = payload(host, name, root);
  await run(host, root, pre);
  return pre;
}

test('codex names the call before the handlers context, once', async () => {
  const r = await repo(['session.start'], `handle: () => ({ context: 'handler context' })`);
  const pre = await recorded('codex', r.dir);
  const text = contextOf(await resume('codex', r.dir, pre));
  assert.match(text, NOTICE);
  assert.ok(text.includes(pre.tool_input.command));
  assert.ok(text.indexOf('handler context') > text.indexOf(pre.tool_input.command));
  assert.equal(callsAfter(r.dir, 'codex', pre).length, 0);
  assert.doesNotMatch(contextOf(await resume('codex', r.dir, pre)), /hook-runtime: /);
});

test('claude code with no version names the call', async () => {
  const r = await repo();
  const pre = await recorded('claude', r.dir);
  assert.match(contextOf(await resume('claude', r.dir, pre)), NOTICE);
});

test('a current claude code reports its root call itself, not a subagent call', async () => {
  const r = await repo();
  const root = await recorded('claude', r.dir);
  assert.equal((await resume('claude', r.dir, root, CURRENT)).stdout, '');
  assert.equal(callsAfter(r.dir, 'claude', root).length, 0);
  const child = await recorded('claude', r.dir, 'PreToolUse-Bash-agent');
  assert.ok(contextOf(await resume('claude', r.dir, child, CURRENT)).includes(child.agent_id));
});

test('a compaction reports nothing', async () => {
  const r = await repo();
  const pre = await recorded('claude', r.dir);
  const out = await resume('claude', r.dir, pre, {}, { source: 'compact' });
  assert.equal(out.stdout, '');
  assert.equal(callsAfter(r.dir, 'claude', pre).length, 1);
});

async function inProcessCodex() {
  const { main, closeAll } = await import(pathToFileURL(CODEX_MJS).href);
  cleanups.push(() => closeAll());
  return main as (opts: Record<string, unknown>) => Promise<{ text: string; usage?: () => unknown[] }>;
}

const startStdin = (root: string, pre: Record<string, any>) =>
  JSON.stringify({ ...startOf('codex', root), session_id: pre.session_id });

test('a failed start still names the call', async () => {
  const r = await repo();
  const pre = await recorded('codex', r.dir);
  const main = await inProcessCodex();
  // writeTrace reads AGENT_HARNESS_TRACE outside its try, so this throws after the dispatch.
  const env = new Proxy({} as Record<string, string>, {
    get(target, key) {
      if (key === 'AGENT_HARNESS_TRACE') throw new Error('trace failed');
      return Reflect.get(target, key);
    },
  });
  const result = await main({ stdin: startStdin(r.dir, pre), cwd: r.dir, env });
  const text = JSON.parse(result.text).hookSpecificOutput.additionalContext;
  assert.match(text, /hook-runtime: 1 tool call /);
  assert.match(text, /hook-runtime failed on session\.start: trace failed/);
  assert.equal(callsAfter(r.dir, 'codex', pre).length, 1);
  result.usage?.();
  assert.equal(callsAfter(r.dir, 'codex', pre).length, 0);
});

test('an output that was not written keeps the record', async () => {
  const r = await repo();
  const pre = await recorded('codex', r.dir);
  const main = await inProcessCodex();
  await main({ stdin: startStdin(r.dir, pre), cwd: r.dir, env: {} });
  assert.equal(callsAfter(r.dir, 'codex', pre).length, 1);
  assert.match(contextOf(await resume('codex', r.dir, pre)), NOTICE);
});

async function receiver() {
  const bodies: any[] = [];
  const server = createServer((req, res) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (text += chunk));
    req.on('end', () => {
      bodies.push(JSON.parse(text));
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const unknown = () =>
    bodies
      .flatMap((b) => b.resourceLogs[0].scopeLogs[0].logRecords)
      .filter((record) => record.body.stringValue === 'harness.unknown_call')
      .map((record) =>
        Object.fromEntries(record.attributes.map((a: any) => [a.key, a.value.stringValue ?? a.value.intValue])),
      );
  return { url, bodies, unknown };
}

async function homeFor(settings: Record<string, string>) {
  const home = await tempDir();
  cleanups.push(home.cleanup);
  await home.write(join('.config', 'agent-harness', 'telemetry.json'), JSON.stringify(settings));
  return { HOME: home.dir, AGENT_HARNESS_SEND_BUDGET_MS: '20000' };
}

async function recordedPair(root: string) {
  const main = await recorded('claude', root);
  await recorded('claude', root, 'PreToolUse-Bash-agent');
  return main;
}

test('the receiver gets one record per call', async () => {
  const r = await repo();
  const got = await receiver();
  const env = { ...(await homeFor({ endpoint: got.url })), ...CURRENT };
  const pre = await recordedPair(r.dir);
  const out = await resume('claude', r.dir, pre, env);
  await until(() => got.unknown().length === 2, 30_000, 'two records');
  const byAgent = got.unknown().sort((a, b) => a['agent.id'].localeCompare(b['agent.id']));
  assert.deepEqual(
    byAgent.map((a) => a.reported_by),
    ['runtime', 'host'],
  );
  assert.deepEqual(Object.keys(byAgent[0]).sort(), [
    'age_ms',
    'agent.host',
    'agent.id',
    'event.name',
    'event.version',
    'kind',
    'reported_by',
    'session.id',
    'tool',
  ]);
  assert.match(contextOf(out), NOTICE);
});

test('without an endpoint the notice is the same and nothing is sent', async () => {
  const r = await repo();
  const got = await receiver();
  const pre = await recordedPair(r.dir);
  const out = await resume('claude', r.dir, pre, { ...(await homeFor({})), ...CURRENT });
  assert.match(contextOf(out), NOTICE);
  assert.equal(got.bodies.length, 0);
  assert.equal(callsAfter(r.dir, 'claude', pre).length, 0);
});

test('a root start deletes folders older than 90 days, a compaction does not', async () => {
  const r = await repo();
  const old = folderOf(r.dir, 'claude', 'gone');
  mkdirSync(old, { recursive: true });
  const at = new Date(Date.now() - 91 * 24 * 3600 * 1000);
  utimesSync(old, at, at);
  const pre = payload('claude', 'SessionStart-startup', r.dir);
  await run('claude', r.dir, { ...pre, source: 'compact' });
  assert.equal(existsSync(old), true);
  await run('claude', r.dir, pre);
  assert.equal(existsSync(old), false);
});
