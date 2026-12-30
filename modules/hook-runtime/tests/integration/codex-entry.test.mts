// The spawned codex.mjs entry (design D1, D2, D4) against inline test handlers: what Codex is
// answered, which checkout handles an event and what a signal leaves behind. It runs the built tool.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { codexPayload } from '../../../../tests/support/codex-payloads.mts';
import { guardDeadlines, runNode, until } from '../../../../tests/support/process.mts';
import { linkedWorktree, tempDir, tempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv, stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the 2 s git lookups.
stretchChildTimeouts();

const { installTool } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'install.mjs')).href);
const CODEX_MJS = join(ASSETS.hookRuntime, 'codex.mjs');

const cleanups: (() => Promise<void> | void)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

function addHandler(root: string, events: string[], body: string, name = 'test-handler'): void {
  const src = join(root, '.agents', `src-${name}`);
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name, version: '0.1.0', handler: true }));
  writeFileSync(
    join(src, 'handler.mjs'),
    `export default { name: '${name}', events: ${JSON.stringify(events)},\n${body} };\n`,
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

const run = (cwd: string, payload: unknown, env: Record<string, string> = {}) =>
  runNode(CODEX_MJS, [], {
    cwd,
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    env: { ...slowClockEnv(), ...env },
  });

const contextOf = (out: { stdout: string }): string => JSON.parse(out.stdout).hookSpecificOutput.additionalContext;

const DENY_ROOT = `handle: (e, c) => ({ deny: c.repoRoot })`;

test('a denied call answers with the deny JSON', async () => {
  const r = await repo(['tool.before'], `handle: (e) => ({ deny: 'no ' + e.tool.kind })`);
  const out = await run(r.dir, codexPayload('PreToolUse-Bash', r.dir));
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout), {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: 'no shell',
    },
  });
});

test('ok of a shell call comes from the transcript, and is left out when it is unknown', async () => {
  const r = await repo(['tool.after'], `handle: (e) => ({ context: e.ok + ' ' + e.command })`);
  const transcript = join(r.dir, 't.jsonl');
  writeFileSync(
    transcript,
    `${JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution', id: 'c1', exit_code: 3 } } })}\n`,
  );
  const fifo = join(r.dir, 'fifo');
  execFileSync('mkfifo', [fifo]);
  const payload = {
    ...codexPayload('PostToolUse-Bash', r.dir),
    tool_use_id: 'c1',
    tool_input: { command: 'echo hi; exit 3' },
  };
  const cases = [
    [transcript, 'false echo hi; exit 3'],
    [join(r.dir, 'none'), 'undefined echo hi; exit 3'],
    [fifo, 'undefined echo hi; exit 3'],
  ];
  for (const [path, want] of cases) {
    assert.equal(contextOf(await run(r.dir, { ...payload, transcript_path: path })), want, path);
  }
});

test('a block answers a turn end, and its ack runs', async () => {
  const r = await repo(
    ['turn.end'],
    `handle: (e, c) => ({ block: 'fix it', ack: async () => (await import('node:fs')).writeFileSync(c.repoRoot + '/ack-' + c.agentId, '1') })`,
  );
  for (const [name, agent] of [
    ['Stop', 'main'],
    ['SubagentStop', codexPayload('SubagentStop').agent_id],
  ]) {
    const out = await run(r.dir, codexPayload(name as string, r.dir));
    assert.equal(out.stdout, '{"decision":"block","reason":"fix it"}', name);
    assert.ok(existsSync(join(r.dir, `ack-${agent}`)), name);
  }
});

test('an unmapped event and unreadable input give no output', async () => {
  const r = await repo(['tool.before', 'turn.end'], `handle: () => ({ deny: 'x', block: 'x' })`);
  for (const input of [{ ...codexPayload('Stop', r.dir), hook_event_name: 'PermissionRequest' }, 'not json', '']) {
    const out = await run(r.dir, input);
    assert.deepEqual([out.code, out.stdout], [0, ''], JSON.stringify(input));
  }
});

test('a session start names the requirement Codex does not meet', async () => {
  const r = await repo(['turn.end'], `handle: () => null`);
  const out = await run(r.dir, codexPayload('SessionStart-startup', r.dir));
  assert.match(contextOf(out), /needs track-background-work for turn\.end, which codex does not meet/);
});

test('a signal after arming prints the deny', async () => {
  const r = await repo(
    ['tool.before'],
    `handle: async (e, c) => { c.failClosed('R'); (await import('node:fs')).writeFileSync(c.repoRoot + '/armed', '1'); await new Promise(() => {}); }`,
  );
  const child = spawn(process.execPath, [CODEX_MJS], {
    cwd: r.dir,
    env: { ...process.env, ...slowClockEnv() },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  child.stdout.on('data', (d) => (stdout += d));
  child.stdin.end(JSON.stringify(codexPayload('PreToolUse-Bash', r.dir)));
  const exited = new Promise<number | null>((resolve) => child.on('close', resolve));
  await until(() => existsSync(join(r.dir, 'armed')), 30_000, 'the handler to arm');
  child.kill('SIGTERM');
  assert.equal(await exited, 0);
  assert.equal(JSON.parse(stdout).hookSpecificOutput.permissionDecisionReason.split('\n')[0], 'R');
});

// A main checkout with a handler that denies, and a linked worktree whose handler denies with its own
// root. The runtime copy in the worktree is what a delegation imports.
async function twoCheckouts({ runtime = true } = {}) {
  const main = await repo(['tool.before'], `handle: () => ({ deny: 'main' })`);
  const wt = await linkedWorktree(main);
  cleanups.push(wt.cleanup);
  addHandler(wt.dir, ['tool.before'], DENY_ROOT);
  if (runtime) cpSync(ASSETS.hookRuntime, join(wt.dir, '.agents', 'harness', 'hook-runtime'), { recursive: true });
  const sub = join(wt.dir, 'sub');
  mkdirSync(sub);
  return { main, wt, sub };
}

const reasonOf = (out: { stdout: string }): string =>
  JSON.parse(out.stdout).hookSpecificOutput.permissionDecisionReason;

test('a session in a subfolder of a linked worktree is handled with the worktree root', async () => {
  const { wt, sub } = await twoCheckouts();
  const out = await run(sub, codexPayload('PreToolUse-Bash', sub));
  assert.equal(reasonOf(out), realpathSync(wt.dir));
});

test('a call aimed at another worktree is handled by that worktree', async () => {
  const { main, wt, sub } = await twoCheckouts();
  const out = await run(main.dir, codexPayload('PreToolUse-Bash', sub));
  assert.equal(reasonOf(out), wt.dir);
});

test('a call aimed at a worktree without the runtime, another repository or no checkout is skipped', async () => {
  const { main, sub } = await twoCheckouts({ runtime: false });
  const other = await repo();
  const outside = await tempDir();
  cleanups.push(outside.cleanup);
  for (const cwd of [sub, other.dir, outside.dir]) {
    const out = await run(main.dir, codexPayload('PreToolUse-Bash', cwd));
    assert.deepEqual([out.code, out.stdout], [0, ''], cwd);
  }
});

test('without a git answer the nearest folder that holds the runtime is the checkout', async () => {
  const r = await repo(['tool.before'], DENY_ROOT);
  cpSync(ASSETS.hookRuntime, join(r.dir, '.agents', 'harness', 'hook-runtime'), { recursive: true });
  const sub = join(r.dir, 'a', 'b');
  mkdirSync(sub, { recursive: true });
  const { main, closeAll } = await import(pathToFileURL(CODEX_MJS).href);
  cleanups.push(() => closeAll());
  const result = await main({
    stdin: JSON.stringify(codexPayload('PreToolUse-Bash', sub)),
    cwd: sub,
    env: {},
    spawn: () => Promise.reject(new Error('no git')),
  });
  assert.equal(JSON.parse(result.text).hookSpecificOutput.permissionDecisionReason, r.dir);
});

test('a patch from a cwd reached through a symlink has repo-relative files', async () => {
  const r = await repo(['tool.after'], `handle: (e) => ({ context: JSON.stringify(e.files) })`);
  const links = await tempDir();
  cleanups.push(links.cleanup);
  const link = join(links.dir, 'link');
  symlinkSync(r.dir, link);
  const out = await run(r.dir, codexPayload('PostToolUse-apply_patch', link));
  assert.equal(contextOf(out), JSON.stringify(['a.txt', 'd/b.txt']));
});

// A local receiver and a settings file in a home of its own, as telemetry.test.mts has them.
async function telemetry() {
  const posted: Record<string, string | number>[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      for (const record of JSON.parse(body).resourceLogs[0].scopeLogs[0].logRecords)
        posted.push(
          Object.fromEntries(
            record.attributes.map((a: any) => [a.key, a.value.stringValue ?? Number(a.value.intValue)]),
          ),
        );
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => void server.close());
  const home = await tempDir();
  cleanups.push(home.cleanup);
  const { port } = server.address() as { port: number };
  await home.write('.config/agent-harness/telemetry.json', JSON.stringify({ endpoint: `http://127.0.0.1:${port}` }));
  return { posted, env: { HOME: home.dir, USERPROFILE: home.dir } };
}

test('a root session start posts harness.versions with the host codex, and nothing posts usage', async () => {
  const r = await repo(['turn.end'], `handle: () => null`);
  const { posted, env } = await telemetry();
  await run(r.dir, codexPayload('SessionStart-compact', r.dir), env);
  await run(r.dir, codexPayload('Stop', r.dir), env);
  await run(r.dir, codexPayload('SessionStart-startup', r.dir), env);
  await until(() => posted.length > 0, 30_000, 'the record');
  assert.equal(posted.length, 1);
  const [record] = posted;
  assert.equal(record?.['event.name'], 'harness.versions');
  assert.equal(record?.['event.version'], 1);
  assert.equal(record?.['agent.host'], 'codex');
  const contract = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../../../contracts/harness-events/contract.json'), 'utf8'),
  );
  const event = contract.events['harness.versions'];
  assert.ok(event.attributes['agent.host'].values.includes(record?.['agent.host']), 'the contract allows the host');
});
