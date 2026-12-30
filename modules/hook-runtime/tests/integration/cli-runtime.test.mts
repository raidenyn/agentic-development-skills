// hook-runtime cli.mjs (design D6 install/update/check, D3 environment requirements report), spawned
// against temp repos, plus the requirement check at session.start with a stubbed adapter declaration.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { appendFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fakeOpencodeCtx } from '../../../../tests/support/opencode.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv, stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the 2 s repo-root lookup.
stretchChildTimeouts();

const lib = (f: any) => import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', f)).href);
const { REQUIREMENTS, missingRequirements, requirementNotice } = await lib('requirements.mjs');
const { ADAPTER: CLAUDE_ADAPTER, CLAUDE_EVENTS } = await lib('claude-adapter.mjs');
const { ADAPTER: OPENCODE_ADAPTER, createOpencodePlugin } = await lib('opencode-adapter.mjs');
const { createRuntime } = await lib('runtime.mjs');

const CLI = join(ASSETS.hookRuntime, 'cli.mjs');
const COMMAND = 'node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"';
const PLUGIN = './.agents/harness/hook-runtime/opencode';

const cleanups: any = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

async function repo(files: any = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const cli = (r: any, ...args: any[]) => runNode(CLI, [...args, '--repo', r.dir], { cwd: r.dir });
const installed = (r: any, ...args: any[]) =>
  runNode(join(r.dir, '.agents', 'harness', 'hook-runtime', 'cli.mjs'), args, { cwd: r.dir });
const json = (r: any, rel: any) => JSON.parse(readFileSync(join(r.dir, rel), 'utf8'));

// Every file outside .git, with its bytes.
function snapshot(dir: any) {
  const out: Record<string, string> = {};
  const walk = (d: any) => {
    for (const name of readdirSync(d)) {
      if (d === dir && name === '.git') continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(dir, p)] = readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

test('install in a temp repo writes the folder, lock, harness section and both host configs', async () => {
  const r = await repo();
  const out = await cli(r, 'install');
  assert.equal(out.code, 0, out.stderr + out.stdout);
  const lock = json(r, '.agents/harness/lock.json');
  assert.ok(lock.tools['hook-runtime'].files['cli.mjs']);
  assert.ok(lock.tools['hook-runtime'].files['opencode/index.mjs']);
  assert.deepEqual(json(r, '.agents/harness.json'), { 'hook-runtime': {} });
  const settings = json(r, '.claude/settings.json');
  assert.deepEqual(Object.keys(settings.hooks).sort(), Object.keys(CLAUDE_EVENTS).sort());
  for (const [event, timeout] of Object.entries(CLAUDE_EVENTS)) {
    assert.deepEqual(settings.hooks[event], [{ hooks: [{ type: 'command', command: COMMAND, timeout }] }]);
  }
  assert.deepEqual(json(r, 'opencode.json'), { plugins: [PLUGIN] });
  const before = snapshot(r.dir);
  const again = await cli(r, 'install');
  assert.equal(again.code, 0, again.stderr);
  assert.deepEqual(snapshot(r.dir), before, 'a second install changes nothing');
  const upd = await cli(r, 'update');
  assert.equal(upd.code, 0, upd.stderr);
  assert.deepEqual(snapshot(r.dir), before, 'update of the same version changes nothing');
});

for (const mode of ['install', 'update']) {
  test(`${mode}: foreign hook entries kept`, async () => {
    const foreign = { matcher: 'Bash', hooks: [{ type: 'command', command: 'other-tool' }] };
    const r = await repo({
      '.claude/settings.json': JSON.stringify({ enabledPlugins: { x: true }, hooks: { PreToolUse: [foreign] } }),
      'opencode.json': JSON.stringify({ $schema: 's', plugins: ['other'] }),
    });
    const out = await cli(r, mode);
    assert.equal(out.code, 0, out.stderr + out.stdout);
    const s = json(r, '.claude/settings.json');
    assert.deepEqual(s.enabledPlugins, { x: true });
    assert.deepEqual(s.hooks.PreToolUse[0], foreign);
    assert.equal(s.hooks.PreToolUse.length, 2);
    assert.equal(s.hooks.PreToolUse[1].hooks[0].command, COMMAND);
    assert.deepEqual(json(r, 'opencode.json'), { $schema: 's', plugins: ['other', PLUGIN] });
  });

  test(`${mode}: an edited copy refused`, async () => {
    const r = await repo();
    assert.equal((await cli(r, 'install')).code, 0);
    appendFileSync(join(r.dir, '.agents/harness/hook-runtime/claude.mjs'), '// edited\n');
    const before = snapshot(r.dir);
    const out = await cli(r, mode);
    assert.notEqual(out.code, 0);
    assert.match(out.stdout + out.stderr, /claude\.mjs/);
    assert.match(out.stdout + out.stderr, /git checkout --/);
    assert.deepEqual(snapshot(r.dir), before);
  });

  test(`${mode}: an unknown own key rejected`, async () => {
    const r = await repo({ '.agents/harness.json': JSON.stringify({ 'hook-runtime': { colour: 1 } }) });
    const before = snapshot(r.dir);
    const out = await cli(r, mode);
    assert.notEqual(out.code, 0);
    assert.match(out.stdout + out.stderr, /colour/);
    assert.deepEqual(snapshot(r.dir), before);
  });

  test(`${mode}: a foreign top-level key ignored`, async () => {
    const r = await repo({
      '.agents/harness.json': JSON.stringify({
        'other-tool': { x: 1 },
        'hook-runtime': { deadlines: { 'tool.after': 9000 } },
      }),
    });
    const out = await cli(r, mode);
    assert.equal(out.code, 0, out.stderr + out.stdout);
    assert.doesNotMatch(out.stdout + out.stderr, /other-tool/);
    assert.deepEqual(json(r, '.agents/harness.json'), {
      'other-tool': { x: 1 },
      'hook-runtime': { deadlines: { 'tool.after': 9000 } },
    });
    const check = await installed(r, 'check');
    assert.equal(check.code, 0, check.stderr + check.stdout);
    assert.doesNotMatch(check.stdout + check.stderr, /other-tool/);
  });

  test(`${mode}: a JSONC settings file is refused and nothing changes`, async () => {
    const r = await repo({ '.claude/settings.json': '{\n  // mine\n  "hooks": {}\n}\n' });
    const before = snapshot(r.dir);
    const out = await cli(r, mode);
    assert.notEqual(out.code, 0);
    assert.match(out.stdout + out.stderr, /claude\.mjs/, 'names the entry to add by hand');
    assert.deepEqual(snapshot(r.dir), before);
  });
}

test('install refuses outside a git work tree', async () => {
  const r = await repo();
  const out = await runNode(CLI, ['install', '--repo', join(r.dir, '.git')], { cwd: r.dir });
  assert.notEqual(out.code, 0);
  assert.match(out.stdout + out.stderr, /git work tree/);
});

test('check passes, then fails after editing claude.mjs', async () => {
  const r = await repo();
  assert.equal((await cli(r, 'install')).code, 0);
  const ok = await installed(r, 'check');
  assert.equal(ok.code, 0, ok.stderr + ok.stdout);
  appendFileSync(join(r.dir, '.agents/harness/hook-runtime/claude.mjs'), '// edited\n');
  const bad = await installed(r, 'check');
  assert.equal(bad.code, 1);
  assert.match(bad.stdout + bad.stderr, /claude\.mjs differs from the lock/);
});

test('check fails on an unknown own key and names it', async () => {
  const r = await repo();
  assert.equal((await cli(r, 'install')).code, 0);
  await r.write('.agents/harness.json', JSON.stringify({ 'hook-runtime': { colour: 1 } }));
  const bad = await installed(r, 'check');
  assert.equal(bad.code, 1);
  assert.match(bad.stdout + bad.stderr, /colour/);
});

test('capabilities prints the requirements and what each adapter meets, without loading handlers', async () => {
  const r = await repo();
  assert.equal((await cli(r, 'install')).code, 0);
  // A handler that would throw on load proves the report starts no handler worker.
  const src = join(r.dir, '.git', 'src-broken');
  await r.write('.git/src-broken/tool.json', JSON.stringify({ name: 'broken', version: '0.1.0', handler: true }));
  await r.write('.git/src-broken/handler.mjs', "throw new Error('loaded');\n");
  const { installTool } = await lib('install.mjs');
  assert.equal(installTool({ sourceDir: src, repoRoot: r.dir }).code, 0);
  const out = await installed(r, 'capabilities');
  assert.equal(out.code, 0, out.stderr);
  assert.doesNotMatch(out.stdout + out.stderr, /loaded|broken/);
  const lines = out.stdout.split('\n');
  const ids = REQUIREMENTS.map((q: any) => q.id);
  assert.equal(lines[0], 'Environment requirements:');
  assert.deepEqual(
    lines.slice(1, 1 + ids.length).map((l) => l.trim().split(/\s+/)[0]),
    ids,
  );
  for (const [host, version] of [
    ['claude-code', '2.1.332'],
    ['opencode', '2.7.0'],
    ['codex', '0.180.0'],
  ]) {
    const at = lines.findIndex((l) => l.startsWith(`${host} adapter`));
    assert.ok(at >= 0, `${host} header`);
    assert.match(lines[at], new RegExp(`verified on ${version.replaceAll('.', '\\.')}`));
    const rows = lines.slice(at + 1, at + 1 + ids.length);
    assert.deepEqual(
      rows.map((l) => l.trim().split(/\s+/)[0]),
      ids,
    );
    for (const row of rows) assert.match(row, / met$/);
  }
  assert.match(out.stdout, /checked against the running adapter at session\.start/);
});

test('the requirements are host-neutral and each adapter declares the ones it meets', () => {
  assert.deepEqual(
    REQUIREMENTS.map((q: any) => q.id),
    [
      'deny-tool-call',
      'identify-tool-calls',
      'context-after-tool',
      'context-on-prompt',
      'block-turn-end',
      'report-compaction',
      'context-at-session-start',
      'redeliver-after-compaction',
      'identify-subagents',
      'track-background-work',
    ],
  );
  for (const q of REQUIREMENTS) {
    assert.match(q.description, /^[A-Z].+\.$/);
    assert.doesNotMatch(q.description, /claude|opencode/i);
  }
  for (const [adapter, host] of [
    [CLAUDE_ADAPTER, 'claude-code'],
    [OPENCODE_ADAPTER, 'opencode'],
  ]) {
    assert.equal(adapter.host, host);
    assert.deepEqual([...adapter.meets].sort(), REQUIREMENTS.map((q: any) => q.id).sort());
    assert.deepEqual(missingRequirements(adapter, [{ name: 'h', events: ['turn.end', 'tool.before'] }]), []);
  }
});

test('missingRequirements names the handler events that need an unmet requirement', () => {
  const adapter = { host: 'nohost', verified: '0', meets: ['deny-tool-call'] };
  assert.deepEqual(missingRequirements(adapter, [{ name: 'b', events: ['tool.before'] }]), [
    'b needs identify-tool-calls for tool.before, which nohost does not meet',
    'b needs identify-subagents for tool.before, which nohost does not meet',
  ]);
  assert.deepEqual(missingRequirements(adapter, [{ name: 'e', events: [] }]), []);
  assert.equal(
    requirementNotice({ ...adapter, meets: REQUIREMENTS.map((q: any) => q.id) }, [{ name: 'x', events: ['compact'] }]),
    null,
  );
});

test('the requirement check at session.start lists a requirement that a handler needs and the adapter does not meet', async () => {
  const without = (adapter: any, id: string) => ({ ...adapter, meets: adapter.meets.filter((m: string) => m !== id) });
  const opencode = without(OPENCODE_ADAPTER, 'block-turn-end');
  const claude = without(CLAUDE_ADAPTER, 'context-after-tool');
  const handler = { name: 'needy', events: ['turn.end', 'tool.after', 'session.start'], handle: () => null };
  const lines = missingRequirements(opencode, [handler]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /needy needs block-turn-end for turn\.end, which opencode does not meet/);

  const r = await repo();
  const f = fakeOpencodeCtx(r.dir, { sessions: { s1: { id: 's1' } } });
  const plugin = createOpencodePlugin({
    runtimeFactory: async ({ repoRoot, host }: any) => createRuntime({ repoRoot, host, handlers: [handler] }),
    adapter: opencode,
  });
  cleanups.push(await plugin.setup(f.ctx));
  const input: any = { sessionID: 's1', system: [], messages: [] };
  await f.hooks['session.context'](input);
  assert.equal(input.system.length, 1);
  assert.match(input.system[0].text, /needy needs block-turn-end for turn\.end, which opencode does not meet/);

  // Claude Code: SessionStart gets the same line, from installed handlers.
  const r2 = await repo();
  const { installTool } = await lib('install.mjs');
  const src = join(r2.dir, '.git', 'src-needy');
  await r2.write('.git/src-needy/tool.json', JSON.stringify({ name: 'needy', version: '0.1.0', handler: true }));
  await r2.write(
    '.git/src-needy/handler.mjs',
    "export default { name: 'needy', events: ['tool.after'], handle: () => null };\n",
  );
  assert.equal(installTool({ sourceDir: src, repoRoot: r2.dir }).code, 0);
  const payload = JSON.parse(
    readFileSync(
      join(
        import.meta.dirname,
        '..',
        '..',
        '..',
        '..',
        'tests',
        'support',
        'fixtures',
        'claude',
        'SessionStart-startup.json',
      ),
      'utf8',
    ).replaceAll('/REPO', r2.dir),
  );
  // main() leaves the handler's worker running, so it runs in a child process that exits itself.
  await r2.write(
    '.git/run-main.mjs',
    [
      `import { main } from ${JSON.stringify(pathToFileURL(join(ASSETS.hookRuntime, 'claude.mjs')).href)};`,
      `const adapter = ${JSON.stringify(claude)};`,
      'const chunks = []; for await (const c of process.stdin) chunks.push(c);',
      `const res = await main({ stdin: Buffer.concat(chunks).toString(), env: { CLAUDE_PROJECT_DIR: ${JSON.stringify(r2.dir)} }, adapter });`,
      'process.stdout.write(res.text, () => process.exit(0));',
    ].join('\n'),
  );
  const res = await runNode(join(r2.dir, '.git', 'run-main.mjs'), [], {
    cwd: r2.dir,
    input: JSON.stringify(payload),
    env: slowClockEnv(),
  });
  assert.equal(res.code, 0, res.stderr);
  assert.match(
    JSON.parse(res.stdout).hookSpecificOutput.additionalContext,
    /needy needs context-after-tool for tool\.after, which claude-code does not meet/,
  );
});
