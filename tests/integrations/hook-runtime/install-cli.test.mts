// The copied hook-runtime CLI's update and check against installed copies. Integration only: it
// spawns the built cli.mjs in a temp repo.
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CLAUDE_COMMAND, installHookRuntime } from '../../../modules/hook-runtime/api/lib/install.mts';
import { CLAUDE_EVENTS } from '../../../modules/hook-runtime/src/hook-runtime/lib/claude-adapter.mts';
import { ASSETS } from '../../support/assets.mts';
import { runNode } from '../../support/process.mts';
import { tempRepo } from '../../support/temp.mts';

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
