// The installed engine with plug-ins a test writes and locks (spec `rule-plugin-contract`): it delivers
// without any, leaves a damaged one out and says so, and fails closed on a proof nobody offers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { installTool } from '../../../hook-runtime/api/lib/install.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { claudePayload } from '../../../../tests/support/claude-payloads.mts';
import { guardDeadlines, runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import type { TempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const rule = (frontmatter: string, body: string) => `---\npointer: "p"\n${frontmatter}\n---\n${body}\n`;

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

async function installed(section: Record<string, unknown>, files: Record<string, string> = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  for (const sourceDir of [ASSETS.hookRuntime, ASSETS.ruleEngine]) {
    const res = installTool({ sourceDir, repoRoot: r.dir, mode: 'install' });
    assert.equal(res.code, 0, res.messages.join('\n'));
  }
  await r.write('.agents/harness.json', JSON.stringify({ 'rule-engine': section }));
  guardDeadlines(r.dir);
  return r;
}

// A plug-in written straight into the harness folder, with the lock entry that matches its files.
async function plugin(r: TempRepo, name: string, files: Record<string, string>) {
  const all = { 'tool.json': JSON.stringify({ name, version: '1.0.0', plugin: 1 }), ...files };
  const lockFile = join(r.dir, '.agents', 'harness', 'lock.json');
  const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
  const hashes: Record<string, string> = {};
  for (const [rel, text] of Object.entries(all)) {
    await r.write(`.agents/harness/${name}/${rel}`, text);
    hashes[rel] = createHash('sha256').update(text).digest('hex');
  }
  lock.tools[name] = { version: '1.0.0', files: hashes };
  writeFileSync(lockFile, JSON.stringify(lock));
}

async function hook(r: TempRepo, name: string, command?: string) {
  const payload = claudePayload(name, r.dir);
  if (command !== undefined) payload.tool_input.command = command;
  const out = await runNode(join(r.dir, '.agents', 'harness', 'hook-runtime', 'claude.mjs'), [], {
    cwd: r.dir,
    input: JSON.stringify(payload),
    env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() },
  });
  assert.equal(out.code, 0, out.stderr);
  return out.stdout;
}

const check = (r: TempRepo) =>
  runNode(join(r.dir, '.agents', 'harness', 'rule-engine', 'cli.mjs'), ['check'], { cwd: r.dir });
const denial = (stdout: string): string => JSON.parse(stdout).hookSpecificOutput.permissionDecisionReason;

const PUSH = { '.agents/hooked-rules/push.md': rule('gates: ["git push"]\nrequires: ["sample-proof"]', 'No push.') };
const PROOF = "export default { proofs: { 'sample-proof': { check: async () => 'sample says no' } } };\n";

test('the engine alone delivers repository rules and passes check', async () => {
  const r = await installed({}, { '.agents/hooked-rules/echo.md': rule('commands: ["^echo hi"]', 'Echo rule.') });
  const out = await check(r);
  assert.equal(out.code, 0, out.stderr);
  assert.ok((await hook(r, 'PostToolUse-Bash')).includes('Echo rule.'));
});

test('a proof nobody offers denies its command', async () => {
  const r = await installed({}, PUSH);
  assert.match(denial(await hook(r, 'PreToolUse-Bash', 'git push')), /proof sample-proof is not registered/);
});

test('a proof of an installed plug-in decides the command', async () => {
  const r = await installed({}, PUSH);
  await plugin(r, 'sample', { 'plugin.mjs': PROOF });
  assert.match(denial(await hook(r, 'PreToolUse-Bash', 'git push')), /sample says no/);
});

test('two owners of one proof: neither is called, check names both and the rule denies', async () => {
  const r = await installed({}, PUSH);
  await plugin(r, 'first', { 'plugin.mjs': PROOF });
  await plugin(r, 'second', { 'plugin.mjs': PROOF });
  assert.match(denial(await hook(r, 'PreToolUse-Bash', 'git push')), /proof sample-proof is not registered/);
  const out = await check(r);
  assert.equal(out.code, 1, out.stdout);
  assert.match(out.stderr, /first and second/);
});

test('a damaged plug-in is left out, named by check and at session start, and the other works', async () => {
  const r = await installed({}, PUSH);
  await plugin(r, 'good', { 'plugin.mjs': PROOF });
  await plugin(r, 'bad', { 'plugin.mjs': 'export default {};\n' });
  await r.write('.agents/harness/bad/plugin.mjs', 'export default 1;\n');
  const out = await check(r);
  assert.equal(out.code, 1, out.stdout);
  assert.match(out.stderr, /bad: .*differs from the lock/);
  assert.ok((await hook(r, 'SessionStart-startup')).includes('bad: '));
  assert.match(denial(await hook(r, 'PreToolUse-Bash', 'git push')), /sample says no/);
});

test('a switched-on stop nobody offers costs only the stop', async () => {
  const r = await installed(
    { stops: ['gone-stop'] },
    { '.agents/hooked-rules/pr.md': rule('gates: ["gh pr create"]\nstops: ["gone-stop"]', 'Read first.') },
  );
  assert.match(denial(await hook(r, 'PreToolUse-Bash', 'gh pr create')), /Read first\./);
  const out = await check(r);
  assert.equal(out.code, 1, out.stdout);
  assert.match(out.stderr, /gone-stop/);
});
