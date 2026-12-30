// The copied hook-runtime CLI's update and check against installed copies. Integration only: it
// spawns the built cli.mjs in a temp repo.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  installHookRuntime,
  installTool,
} from '../../api/lib/install.mts';
import { CLAUDE_EVENTS } from '../../src/hook-runtime/lib/claude-adapter.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { codexPayload } from '../../../../tests/support/codex-payloads.mts';
import { directSpawn, guardDeadlines, runNode } from '../../../../tests/support/process.mts';
import { linkedWorktree, tempDir, tempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

// The real runtime installed in a temp repo, so the copied cli.mjs runs update and check there.
async function runtimeRepo() {
  const r = await tempRepo();
  const res = installHookRuntime({ sourceDir: ASSETS.hookRuntime, repoRoot: r.dir, events: CLAUDE_EVENTS });
  assert.equal(res.code, 0, res.messages.join('\n'));
  return r;
}

const runtimeCli = (r: any, ...args: any[]) =>
  runNode(join(r.dir, '.agents', 'harness', 'hook-runtime', 'cli.mjs'), args, { cwd: r.dir });

/** @param {Awaited<ReturnType<typeof runtimeRepo>>} r @param {(hooks: Record<string, any>) => void} edit */
async function editHooks(r: any, edit: any) {
  const file = join(r.dir, '.claude/settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  edit(settings.hooks);
  await r.write('.claude/settings.json', JSON.stringify(settings));
}

test('update corrects only the runtime timeout', async () => {
  const r = await runtimeRepo();
  const foreign = { matcher: 'Bash', hooks: [{ type: 'command', command: 'other', timeout: 5 }] };
  const own = { hooks: [{ type: 'command', command: DEFAULT_CLAUDE_COMMAND, timeout: 10 }] };
  await r.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [foreign, own] } }));
  const out = await runtimeCli(r, 'update');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.match(out.stdout + out.stderr, /updated 1 hook timeouts in .*settings\.json/);
  const hooks = JSON.parse(readFileSync(join(r.dir, '.claude/settings.json'), 'utf8')).hooks;
  assert.deepEqual(hooks.PreToolUse[0], foreign, 'the foreign entry is unchanged');
  assert.equal(hooks.PreToolUse.length, 2, 'no duplicate entry');
  assert.deepEqual(hooks.PreToolUse[1], {
    hooks: [{ type: 'command', command: DEFAULT_CLAUDE_COMMAND, timeout: 30 }],
  });
  await r.cleanup();
});

test('check fails on an old PreToolUse timeout', async () => {
  const r = await runtimeRepo();
  await editHooks(r, (hooks: any) => {
    hooks.PreToolUse[0].hooks[0].timeout = 10;
  });
  const out = await runtimeCli(r, 'check');
  assert.equal(out.code, 1);
  const text = out.stdout + out.stderr;
  for (const part of ['PreToolUse', 'timeout is 10, expected 30', 'node .agents/harness/hook-runtime/cli.mjs update'])
    assert.ok(text.includes(part), `${part} in:\n${text}`);
  await r.cleanup();
});

test('check fails on a missing entry', async () => {
  const r = await runtimeRepo();
  await editHooks(r, (hooks: any) => {
    hooks.PreToolUse.length = 0;
  });
  const out = await runtimeCli(r, 'check');
  assert.equal(out.code, 1);
  assert.match(out.stdout + out.stderr, /hooks\.PreToolUse timeout is missing, expected 30/);
  await r.cleanup();
});

test('check passes after update', async () => {
  const r = await runtimeRepo();
  await editHooks(r, (hooks: any) => {
    hooks.PreToolUse[0].hooks[0].timeout = 10;
  });
  assert.equal((await runtimeCli(r, 'update')).code, 0);
  const out = await runtimeCli(r, 'check');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  await r.cleanup();
});

test('check passes without Claude Code settings', async () => {
  const r = await runtimeRepo();
  rmSync(join(r.dir, '.claude', 'settings.json'));
  const out = await runtimeCli(r, 'check');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  await r.cleanup();
});

test('check fails on unparsable settings', async () => {
  const r = await runtimeRepo();
  await r.write('.claude/settings.json', '{');
  const out = await runtimeCli(r, 'check');
  assert.equal(out.code, 1);
  assert.match(out.stdout + out.stderr, /cannot parse/);
  await r.cleanup();
});

test('update asks for a session restart', async () => {
  const r = await runtimeRepo();
  await editHooks(r, (hooks: any) => {
    hooks.PreToolUse[0].hooks[0].timeout = 10;
  });
  const out = await runtimeCli(r, 'update');
  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.ok(
    (out.stdout + out.stderr).includes(
      'restart Claude Code sessions, or review the hooks in /hooks, so the new timeouts apply',
    ),
    out.stdout + out.stderr,
  );
  await r.cleanup();
});

const TRUST_LINE = /Codex skips new and changed hooks until you trust them.*\.codex\/hooks\.json in \/hooks/;
const hookFile = (r: any) => join(r.dir, '.codex', 'hooks.json');

async function editCodexHooks(r: any, edit: (hooks: any) => void) {
  const config = JSON.parse(readFileSync(hookFile(r), 'utf8'));
  edit(config.hooks);
  await r.write('.codex/hooks.json', JSON.stringify(config));
}

test('install writes the Codex hook file and says to trust it, once', async () => {
  const r = await runtimeRepo();
  const first = await runtimeCli(r, 'install');
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /\.codex\/hooks\.json/);
  assert.match(first.stdout, TRUST_LINE);
  const bytes = readFileSync(hookFile(r));
  for (const command of ['install', 'update']) {
    const out = await runtimeCli(r, command);
    assert.doesNotMatch(out.stdout, TRUST_LINE, command);
    assert.deepEqual(readFileSync(hookFile(r)), bytes, command);
  }
  await r.cleanup();
});

test('check fails on a wrong Codex timeout, and update says to trust the hook again', async () => {
  const r = await runtimeRepo();
  assert.equal((await runtimeCli(r, 'update')).code, 0);
  await editCodexHooks(r, (hooks) => {
    hooks.Stop[0].hooks[0].timeout = 60;
  });
  const out = await runtimeCli(r, 'check');
  assert.equal(out.code, 1);
  for (const part of ['.codex/hooks.json', 'Stop', '60', '1800', 'node .agents/harness/hook-runtime/cli.mjs update'])
    assert.ok(out.stderr.includes(part), `${part} in:\n${out.stderr}`);
  const update = await runtimeCli(r, 'update');
  assert.match(update.stdout, TRUST_LINE);
  assert.doesNotMatch(update.stdout, /restart Claude Code/);
  assert.equal((await runtimeCli(r, 'check')).code, 0);
  await r.cleanup();
});

test('check passes without the Codex hook file and fails on one that is not JSON', async () => {
  const r = await runtimeRepo();
  assert.equal((await runtimeCli(r, 'check')).code, 0);
  await r.write('.codex/hooks.json', '{nope');
  const out = await runtimeCli(r, 'check');
  assert.equal(out.code, 1);
  assert.match(out.stderr, /\.codex\/hooks\.json: cannot parse/);
  await r.cleanup();
});

// The installed command as Codex runs it: through a shell, from the session's folder.
const shell = (cwd: string, root: string) =>
  directSpawn(['/bin/sh', '-c', `printf '%s' "$PAYLOAD" | (${DEFAULT_CODEX_COMMAND})`], {
    cwd,
    env: { ...slowClockEnv(), PAYLOAD: JSON.stringify(codexPayload('Stop', root)) },
  });

async function installRoot(dir: string) {
  assert.equal(installHookRuntime({ sourceDir: ASSETS.hookRuntime, repoRoot: dir, events: CLAUDE_EVENTS }).code, 0);
  const src = join(dir, '.agents', 'src-block');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name: 'block', version: '0.1.0', handler: true }));
  writeFileSync(
    join(src, 'handler.mjs'),
    "export default { name: 'block', events: ['turn.end'], handle: (e, c) => ({ block: c.repoRoot }) };\n",
  );
  assert.equal(installTool({ sourceDir: src, repoRoot: dir }).code, 0);
  guardDeadlines(dir);
}

test('the installed command runs the checkout it is started in', async () => {
  const r = await tempRepo();
  const wt = await linkedWorktree(r);
  const bare = await linkedWorktree(r, { branch: 'bare' });
  const outside = await tempDir();
  await installRoot(r.dir);
  await installRoot(wt.dir);
  mkdirSync(join(r.dir, 'sub'));
  const block = (out: { stdout: string }) => JSON.parse(out.stdout).reason;
  assert.equal(block(await shell(join(r.dir, 'sub'), r.dir)), r.dir);
  assert.equal(block(await shell(wt.dir, wt.dir)), wt.dir);
  for (const [cwd, root] of [
    [bare.dir, bare.dir],
    [outside.dir, outside.dir],
  ]) {
    const out = await shell(cwd as string, root as string);
    assert.deepEqual([out.code, out.stdout], [0, ''], cwd);
  }
  for (const done of [wt, bare, outside, r]) await done.cleanup();
});
