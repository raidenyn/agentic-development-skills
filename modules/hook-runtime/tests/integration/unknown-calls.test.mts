// The record of started calls on the built Claude Code and Codex entries (design D1 to D3): what a
// call leaves behind, when it goes, and what a resumed session is told. It runs the built tool.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { claudePayload } from '../../../../tests/support/claude-payloads.mts';
import { codexPayload } from '../../../../tests/support/codex-payloads.mts';
import { guardDeadlines, runNode } from '../../../../tests/support/process.mts';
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
    env: { ...claude, ...slowClockEnv(), ...env },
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
