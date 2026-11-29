// install/check/update against a fixture tool folder, plus the host-config merge and the Node
// minimum. The tests that run the copied CLI live in tests/integrations/hook-runtime/install-cli.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo } from '../../../tests/support/temp.mts';
import {
  checkTool,
  installHookRuntime,
  installTool,
  mergeClaudeSettings,
  mergeOpencodeConfig,
  readLock,
  requireNode24,
} from './install.mts';

const COMMAND = 'node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"';
const PLUGIN = './.agents/harness/hook-runtime/opencode';
const EVENTS = { PreToolUse: 30, Stop: 1800 };

test('requireNode24 accepts the 24.0.0 floor', () => {
  assert.equal(requireNode24('24.0.0'), null);
});

test('requireNode24 rejects Node 22 with the install message', () => {
  assert.equal(requireNode24('22.0.0'), 'Node 24 or newer is required (found 22.0.0)');
});

test('mergeClaudeSettings keeps foreign entries and is idempotent', async () => {
  const foreign = { matcher: 'Bash', hooks: [{ type: 'command', command: 'other' }] };
  const r = await fakeRepo({
    files: {
      '.claude/settings.json': JSON.stringify({ enabledPlugins: { x: true }, hooks: { PreToolUse: [foreign] } }),
    },
  });
  assert.equal(mergeClaudeSettings(r.dir, COMMAND, EVENTS).code, 0);
  const file = join(r.dir, '.claude/settings.json');
  const s = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(s.hooks.PreToolUse[0], foreign);
  assert.deepEqual(s.enabledPlugins, { x: true });
  assert.equal(s.hooks.PreToolUse.length, 2);
  assert.equal(s.hooks.PreToolUse[1].hooks[0].command, COMMAND);
  assert.equal(s.hooks.PreToolUse[1].hooks[0].timeout, 30);
  assert.equal(s.hooks.Stop[0].hooks[0].timeout, 1800);
  const bytes = readFileSync(file);
  assert.equal(mergeClaudeSettings(r.dir, COMMAND, EVENTS).code, 0);
  assert.deepEqual(readFileSync(file), bytes);
  await r.cleanup();
});

test('fresh install writes 30 for PreToolUse', async () => {
  const mapped = { PreToolUse: 30, UserPromptSubmit: 10, PreCompact: 10, SessionStart: 10 };
  const r = await fakeRepo();
  assert.equal(mergeClaudeSettings(r.dir, COMMAND, mapped).code, 0);
  const s = JSON.parse(readFileSync(join(r.dir, '.claude/settings.json'), 'utf8'));
  for (const [event, timeout] of Object.entries(mapped)) {
    assert.equal(s.hooks[event].length, 1, `${event}: one entry`);
    assert.equal(s.hooks[event][0].matcher, undefined, `${event}: no matcher`);
    assert.equal(s.hooks[event][0].hooks[0].command, COMMAND, `${event}: the runtime command`);
    assert.equal(s.hooks[event][0].hooks[0].timeout, timeout, `${event}: the mapped timeout`);
  }
  await r.cleanup();
});

test('mergeClaudeSettings refuses JSONC and names the entry to add', async () => {
  const text = '{\n  // comment\n  "hooks": {}\n}\n';
  const r = await fakeRepo({ files: { '.claude/settings.json': text } });
  const res = mergeClaudeSettings(r.dir, COMMAND, EVENTS);
  assert.equal(res.code, 1);
  assert.ok(res.messages.join('\n').includes('claude.mjs'));
  assert.equal(readFileSync(join(r.dir, '.claude/settings.json'), 'utf8'), text);
  await r.cleanup();
});

test('mergeOpencodeConfig creates the file and adds the plugin once', async () => {
  const r = await fakeRepo();
  assert.equal(mergeOpencodeConfig(r.dir, PLUGIN).code, 0);
  const file = join(r.dir, 'opencode.json');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { plugins: [PLUGIN] });
  const bytes = readFileSync(file);
  mergeOpencodeConfig(r.dir, PLUGIN);
  assert.deepEqual(readFileSync(file), bytes);
  await r.cleanup();
});

test('mergeOpencodeConfig preserves $schema and other plugins in order', async () => {
  const r = await fakeRepo({ files: { 'opencode.json': JSON.stringify({ $schema: 's', plugins: ['one', 'two'] }) } });
  mergeOpencodeConfig(r.dir, PLUGIN);
  const c = JSON.parse(readFileSync(join(r.dir, 'opencode.json'), 'utf8'));
  assert.equal(c.$schema, 's');
  assert.deepEqual(c.plugins, ['one', 'two', PLUGIN]);
  assert.deepEqual(Object.keys(c), ['$schema', 'plugins']);
  await r.cleanup();
});

test('mergeOpencodeConfig refuses JSONC', async () => {
  const r = await fakeRepo({ files: { 'opencode.json': '// c\n{}' } });
  assert.equal(mergeOpencodeConfig(r.dir, PLUGIN).code, 1);
  await r.cleanup();
});

function fakeTool(root: any, version: any, files: any) {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'tool.json'), JSON.stringify({ name: 'fake', version }));
  for (const [rel, text] of Object.entries(files as Record<string, string>)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}
const v1 = { 'a.mjs': 'a\n', 'lib/b.mjs': 'b\n' };

async function setup() {
  const r = await fakeRepo();
  const src = (name: string, version: string, files: Record<string, string> = v1) =>
    fakeTool(join(r.dir, '..', `src-${name}-${Date.now()}-${Math.random()}`), version, files);
  return { r, src };
}

function snapshot(dir: any) {
  const out: Record<string, string> = {};
  const walk = (d: any) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else
        out[p.slice(dir.length)] = createHash('sha256')
          .update(readFileSync(p) as Buffer)
          .digest('hex');
    }
  };
  walk(dir);
  return out;
}

test('fresh install copies files and writes the lock', async () => {
  const { r, src } = await setup();
  const s = src('a', '0.1.0');
  const res = installTool({ sourceDir: s, repoRoot: r.dir, mode: 'install' });
  assert.equal(res.code, 0);
  for (const f of ['tool.json', 'a.mjs', 'lib/b.mjs']) {
    assert.deepEqual(readFileSync(join(r.dir, '.agents/harness/fake', f)), readFileSync(join(s, f)));
  }
  const lock = readLock(r.dir);
  assert.equal(lock.tools.fake.version, '0.1.0');
  assert.match(lock.tools.fake.files['a.mjs'], /^[0-9a-f]{64}$/);
  assert.ok(readFileSync(join(r.dir, '.agents/harness/lock.json'), 'utf8').endsWith('\n'));
  await r.cleanup();
});

test('repeated install changes nothing', async () => {
  const { r, src } = await setup();
  const s = src('a', '0.1.0');
  installTool({ sourceDir: s, repoRoot: r.dir, mode: 'install' });
  const before = [snapshot(r.dir)];
  const res = installTool({ sourceDir: s, repoRoot: r.dir, mode: 'install' });
  assert.equal(res.code, 0);
  assert.equal(res.changed, false);
  assert.deepEqual([snapshot(r.dir)], before);
  await r.cleanup();
});

test('install refuses another installed version', async () => {
  const { r, src } = await setup();
  installTool({ sourceDir: src('a', '0.0.9'), repoRoot: r.dir, mode: 'install' });
  const res = installTool({ sourceDir: src('b', '0.1.0'), repoRoot: r.dir, mode: 'install' });
  assert.equal(res.code, 1);
  assert.match(res.messages.join('\n'), /update/);
  await r.cleanup();
});

test('update replaces an older version', async () => {
  const { r, src } = await setup();
  installTool({ sourceDir: src('a', '0.1.0', { 'old.mjs': 'o\n' }), repoRoot: r.dir });
  const res = installTool({ sourceDir: src('b', '0.2.0', { 'new.mjs': 'n\n' }), repoRoot: r.dir, mode: 'update' });
  assert.equal(res.code, 0);
  assert.equal(existsSync(join(r.dir, '.agents/harness/fake/old.mjs')), false);
  assert.equal(existsSync(join(r.dir, '.agents/harness/fake/new.mjs')), true);
  assert.equal(readLock(r.dir).tools.fake.version, '0.2.0');
  await r.cleanup();
});

test('update refuses an edited copy and says how to restore it', async () => {
  const { r, src } = await setup();
  installTool({ sourceDir: src('a', '0.1.0'), repoRoot: r.dir });
  writeFileSync(join(r.dir, '.agents/harness/fake/lib/b.mjs'), 'edited\n');
  const before = snapshot(r.dir);
  const res = installTool({ sourceDir: src('b', '0.2.0', { 'x.mjs': 'x\n' }), repoRoot: r.dir, mode: 'update' });
  assert.equal(res.code, 1);
  const msg = res.messages.join('\n');
  assert.match(msg, /lib\/b\.mjs/);
  assert.match(msg, /git checkout --/);
  assert.match(msg, /lock entry/);
  assert.doesNotMatch(msg, /--force/);
  assert.deepEqual(snapshot(r.dir), before);
  await r.cleanup();
});

test('check reports a differing byte, a missing file and an extra file', async () => {
  const { r, src } = await setup();
  installTool({ sourceDir: src('a', '0.1.0'), repoRoot: r.dir });
  const dir = join(r.dir, '.agents/harness/fake');
  assert.deepEqual(checkTool({ toolDir: dir, repoRoot: r.dir }), []);
  writeFileSync(join(dir, 'a.mjs'), 'A\n');
  await import('node:fs').then((fs) => fs.rmSync(join(dir, 'lib/b.mjs')));
  writeFileSync(join(dir, 'extra.mjs'), 'e\n');
  const problems = checkTool({ toolDir: dir, repoRoot: r.dir }).join('\n');
  assert.match(problems, /a\.mjs/);
  assert.match(problems, /lib\/b\.mjs/);
  assert.match(problems, /extra\.mjs/);
  await r.cleanup();
});

test('check reports a missing lock entry', async () => {
  const { r, src } = await setup();
  const s = src('a', '0.1.0');
  assert.match(checkTool({ toolDir: s, repoRoot: r.dir }).join('\n'), /lock entry/);
  await r.cleanup();
});

test('a host-config refusal leaves everything unchanged', async () => {
  const { r, src } = await setup();
  await r.write('.claude/settings.json', '{\n  // comment\n}\n');
  const before = [snapshot(r.dir)];
  const res = installHookRuntime({
    sourceDir: src('a', '0.1.0'),
    repoRoot: r.dir,
    events: { PreToolUse: 10, Stop: 1800 },
  });
  assert.equal(res.code, 1);
  assert.deepEqual([snapshot(r.dir)], before);
  assert.equal(existsSync(join(r.dir, 'opencode.json')), false);
  assert.equal(existsSync(join(r.dir, '.agents')), false);
  await r.cleanup();
});

test('a broken harness.json refuses the whole install', async () => {
  const { r, src } = await setup();
  await r.write('.agents/harness.json', '{nope');
  const res = installHookRuntime({ sourceDir: src('a', '0.1.0'), repoRoot: r.dir, events: { Stop: 1800 } });
  assert.equal(res.code, 1);
  assert.equal(existsSync(join(r.dir, '.agents/harness/lock.json')), false);
  assert.equal(existsSync(join(r.dir, '.claude')), false);
  await r.cleanup();
});

test('installHookRuntime installs, merges both host configs, and is idempotent', async () => {
  const { r, src } = await setup();
  const s = src('a', '0.1.0');
  const args = { sourceDir: s, repoRoot: r.dir, events: { PreToolUse: 10, Stop: 1800 } };
  const res = installHookRuntime(args);
  assert.equal(res.code, 0);
  assert.equal(readLock(r.dir).tools.fake.version, '0.1.0');
  assert.ok(existsSync(join(r.dir, '.claude/settings.json')));
  assert.ok(existsSync(join(r.dir, 'opencode.json')));
  const before = snapshot(r.dir);
  const again = installHookRuntime(args);
  assert.equal(again.code, 0);
  assert.equal(again.changed, false);
  assert.deepEqual(snapshot(r.dir), before);
  await r.cleanup();
});
