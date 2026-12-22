// Installing the plug-in tools beside the engine (specs `rule-plugin-contract` "Install, update and
// check of plug-ins", `generic-rule-set` "Refusal while the old settings stand", `commit-validation`
// "Commit rule for agents"). Every refusal leaves the repository's files as they were.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';
import { ASSETS } from '../../support/assets.mts';
import { claudePayload } from '../../support/claude-payloads.mts';
import { guardDeadlines, runNode } from '../../support/process.mts';
import { tempRepo } from '../../support/temp.mts';
import type { TempRepo } from '../../support/temp.mts';
import { slowClockEnv } from '../../support/test-clock.mts';

const PLUGINS = [
  ['hooked-rules', 'hookedRules'],
  ['superspec-guards', 'superspecGuards'],
  ['conductor-guards', 'conductorGuards'],
] as const;

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

async function repo() {
  const r = await tempRepo();
  cleanups.push(r.cleanup);
  return r;
}

const cli = (r: TempRepo, dir: string, ...args: string[]) =>
  runNode(join(dir, 'cli.mjs'), [...args, '--repo', r.dir], { cwd: r.dir });
async function ok(r: TempRepo, dir: string, ...args: string[]) {
  const out = await cli(r, dir, ...args);
  assert.equal(out.code, 0, out.stderr);
  return out;
}
const withEngine = async () => {
  const r = await repo();
  await ok(r, ASSETS.hookRuntime, 'install');
  await ok(r, ASSETS.ruleEngine, 'install');
  return r;
};

// Every file of the repository outside `.git`, with its text.
function snapshot(dir: string, root = dir): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.name === '.git') continue;
    if (entry.isDirectory()) Object.assign(files, snapshot(path, root));
    else files[relative(root, path)] = readFileSync(path, 'utf8');
  }
  return files;
}

async function refused(r: TempRepo, dir: string, command: string, ...named: RegExp[]) {
  const before = snapshot(r.dir);
  const out = await cli(r, dir, command);
  assert.equal(out.code, 1, out.stdout);
  for (const pattern of named) assert.match(out.stderr, pattern);
  assert.deepEqual(snapshot(r.dir), before, `${command} changed a file`);
}

for (const [tool, asset] of PLUGINS) {
  test(`${tool}: install and update refuse without the engine`, async () => {
    const r = await repo();
    await ok(r, ASSETS.hookRuntime, 'install');
    for (const command of ['install', 'update']) {
      await refused(r, ASSETS[asset], command, /rule-engine 0\.1\.0/, /harness-setup/);
    }
  });

  test(`${tool}: install adds only its folder and lock entry, and check names a removed engine`, async () => {
    const r = await withEngine();
    const config = readFileSync(join(r.dir, '.agents', 'harness.json'), 'utf8');
    await ok(r, ASSETS[asset], 'install');
    assert.equal(readFileSync(join(r.dir, '.agents', 'harness.json'), 'utf8'), config);
    const installedDir = join(r.dir, '.agents', 'harness', tool);
    await ok(r, installedDir, 'check');

    const lockFile = join(r.dir, '.agents', 'harness', 'lock.json');
    const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
    delete lock.tools['rule-engine'];
    writeFileSync(lockFile, JSON.stringify(lock));
    await refused(r, installedDir, 'check', /rule-engine/);
  });
}

test('an engine older than the plug-in needs is refused', async () => {
  const r = await withEngine();
  const lockFile = join(r.dir, '.agents', 'harness', 'lock.json');
  const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
  lock.tools['rule-engine'].version = '0.0.9';
  writeFileSync(lockFile, JSON.stringify(lock));
  await refused(r, ASSETS.superspecGuards, 'install', /rule-engine 0\.0\.9/);
});

test('hooked-rules refuses while its old section names rules, and passes once they are moved', async () => {
  const r = await withEngine();
  await ok(r, ASSETS.hookedRules, 'install');
  const config = (value: unknown) => r.write('.agents/harness.json', JSON.stringify(value));
  await config({ 'rule-engine': {}, 'hooked-rules': { rules: ['push-verified'] } });
  const installedDir = join(r.dir, '.agents', 'harness', 'hooked-rules');
  for (const [dir, command] of [
    [ASSETS.hookedRules, 'update'],
    [ASSETS.hookedRules, 'install'],
    [installedDir, 'check'],
  ] as const) {
    await refused(r, dir, command, /move them to "rule-engine"/);
  }
  await config({ 'rule-engine': { rules: ['push-verified'] }, 'hooked-rules': {} });
  await ok(r, ASSETS.hookedRules, 'update');
  await ok(r, installedDir, 'check');
});

test('commits installs without the runtime or the engine and names no other tool', async () => {
  const r = await repo();
  const out = await ok(r, ASSETS.commits, 'install');
  const checked = await ok(r, join(r.dir, '.agents', 'harness', 'commits'), 'check');
  assert.doesNotMatch(`${out.stdout}${checked.stdout}`, /rule-engine|hook-runtime/);
});

test('with the engine, commit-types denies the first git commit', async () => {
  const r = await withEngine();
  await ok(r, ASSETS.commits, 'install');
  await r.write('.agents/harness.json', JSON.stringify({ 'rule-engine': { rules: ['commit-types'] }, commits: {} }));
  guardDeadlines(r.dir);
  const payload = claudePayload('PreToolUse-Bash', r.dir);
  payload.tool_input.command = 'git commit -m "x"';
  const out = await runNode(join(r.dir, '.agents', 'harness', 'hook-runtime', 'claude.mjs'), [], {
    cwd: r.dir,
    input: JSON.stringify(payload),
    env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() },
  });
  assert.equal(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.stdout, /Conventional Commits/);
});
