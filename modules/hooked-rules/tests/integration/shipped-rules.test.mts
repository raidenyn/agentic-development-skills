// Shipped rules in the installed tool (spec "Shipped rules"; design D4): a rule under the tool's own
// `rules/` folder is read only when `.agents/harness.json` enables it by name, the installed copy's
// lock covers it, and an unknown name is an error for `check` and the session-start report. Most tests
// copy the built tool, add their own rules to the copy and install from there, so the lock is taken
// over a tool that holds the rule; one case installs the real shipped set.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { installTool } from '../../../hook-runtime/api/lib/install.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { claudePayload } from '../../../../tests/support/claude-payloads.mts';
import { guardDeadlines, runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import type { TempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const SHIPPED_BODY = 'Shipped rule x: HARNESS_DENY needs a reason.';
const SHIPPED = `---\npointer: "Read x"\ngates: ["HARNESS_DENY"]\n---\n${SHIPPED_BODY}\n`;
const LOCAL_BODY = 'Local rule: echo hi is delivered once.';
const LOCAL = `---\npointer: "Read local"\ncommands: ["^echo hi"]\n---\n${LOCAL_BODY}\n`;
const REPO_BODY = 'Repository rule x: this repository words HARNESS_DENY its own way.';
const REPO_X = `---\npointer: "Read my x"\ngates: ["HARNESS_DENY"]\n---\n${REPO_BODY}\n`;
// A shipped rule whose stop predicate the settings must switch on.
const RUN = '---\npointer: "Read run"\nstops: ["conductor-phase-open"]\n---\nHand off the phase.\n';
const INSTALLED_RULE = '.agents/harness/hooked-rules/rules/x.md';

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

// The built tool with the shipped rules `x` and `run` added to its `rules/` folder.
function toolWithRule(): string {
  const parent = mkdtempSync(join(tmpdir(), 'agent-harness-shipped-'));
  cleanups.push(() => rmSync(parent, { recursive: true, force: true }));
  const source = join(parent, 'hooked-rules');
  cpSync(ASSETS.hookedRules, source, { recursive: true });
  mkdirSync(join(source, 'rules'), { recursive: true });
  writeFileSync(join(source, 'rules', 'x.md'), SHIPPED);
  writeFileSync(join(source, 'rules', 'run.md'), RUN);
  return source;
}

// A repository with the runtime and the copied hooked-rules tool installed and the given settings.
async function installed(section: Record<string, unknown>, files: Record<string, string> = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  const source = toolWithRule();
  for (const sourceDir of [ASSETS.hookRuntime, source]) {
    const res = installTool({ sourceDir, repoRoot: r.dir, mode: 'install' });
    assert.equal(res.code, 0, res.messages.join('\n'));
  }
  await settings(r, section);
  guardDeadlines(r.dir);
  return Object.assign(r, { source });
}

const settings = (r: TempRepo, section: Record<string, unknown>) =>
  r.write('.agents/harness.json', JSON.stringify({ 'hooked-rules': section }));

// One Claude Code hook event through the installed runtime entry.
async function hook(r: TempRepo, name: string, command?: string, filePath?: string) {
  const payload = claudePayload(name, r.dir);
  if (command !== undefined) payload.tool_input.command = command;
  if (filePath !== undefined) payload.tool_input.file_path = filePath;
  const out = await runNode(join(r.dir, '.agents', 'harness', 'hook-runtime', 'claude.mjs'), [], {
    cwd: r.dir,
    input: JSON.stringify(payload),
    env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() },
  });
  assert.equal(out.code, 0, out.stderr);
  return out.stdout;
}

const check = (r: TempRepo) =>
  runNode(join(r.dir, '.agents', 'harness', 'hooked-rules', 'cli.mjs'), ['check', '--repo', r.dir], { cwd: r.dir });

test('an enabled shipped rule denies its gated command with its body', async () => {
  const r = await installed({ rules: ['x'] });
  const out = JSON.parse(await hook(r, 'PreToolUse-Bash'));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(out.hookSpecificOutput.permissionDecisionReason.includes(SHIPPED_BODY), JSON.stringify(out));
});

test('a shipped rule that is not enabled denies nothing', async () => {
  const r = await installed({});
  assert.equal(await hook(r, 'PreToolUse-Bash'), '');
});

test('check fails naming an enabled rule the tool does not ship', async () => {
  const r = await installed({ rules: ['no-such-rule'] });
  const out = await check(r);
  assert.equal(out.code, 1, out.stdout);
  assert.ok(out.stderr.includes('no-such-rule'), out.stderr);
});

test('check fails naming a shipped rule file edited in the installed copy', async () => {
  const r = await installed({ rules: ['x'] });
  const clean = await check(r);
  assert.equal(clean.code, 0, clean.stderr);
  await r.write(INSTALLED_RULE, SHIPPED.replace(SHIPPED_BODY, 'Tampered.'));
  const out = await check(r);
  assert.equal(out.code, 1, out.stdout);
  assert.ok(out.stderr.includes('rules/x.md'), out.stderr);
});

test('a session start reports an unknown enabled rule as a .agents/harness.json error', async () => {
  const r = await installed({ rules: ['no-such-rule'] });
  const out = await hook(r, 'SessionStart-startup');
  assert.ok(out.includes('.agents/harness.json'), out);
  assert.ok(out.includes('no-such-rule'), out);
});

test('a repository rule delivered before the settings enabled shipped rules is not delivered again', async () => {
  const r = await installed({}, { '.agents/hooked-rules/local.md': LOCAL });
  assert.ok((await hook(r, 'PostToolUse-Bash')).includes(LOCAL_BODY), 'the first delivery');
  await settings(r, { rules: ['x'] });
  assert.equal(await hook(r, 'PostToolUse-Bash'), '', 'the ledger entry still matches');
});

test('a repository file named like an enabled shipped rule is delivered instead of it, once', async () => {
  const r = await installed({ rules: ['x'] }, { '.agents/hooked-rules/x.md': REPO_X });
  const out = JSON.parse(await hook(r, 'PreToolUse-Bash'));
  const reason: string = out.hookSpecificOutput.permissionDecisionReason;
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(reason.includes(REPO_BODY), reason);
  assert.ok(!reason.includes(SHIPPED_BODY), reason);
  assert.equal(await hook(r, 'PreToolUse-Bash'), '', 'the gate denies once per context');
});

test('install and update fail on an enabled shipped rule whose stop predicate is off, naming its installed path', async () => {
  const r = await installed({ rules: ['run'] });
  for (const mode of ['install', 'update']) {
    const out = await runNode(join(r.source, 'cli.mjs'), [mode, '--repo', r.dir], { cwd: r.dir });
    assert.equal(out.code, 1, `${mode}: ${out.stdout}`);
    assert.ok(out.stderr.includes('.agents/harness/hooked-rules/rules/run.md'), `${mode}: ${out.stderr}`);
    assert.ok(out.stderr.includes('"hooked-rules": {"stops": ["conductor-phase-open"]}'), `${mode}: ${out.stderr}`);
  }
});

test('install still passes with an invalid repository rule file', async () => {
  const r = await installed({ rules: ['x'] }, { '.agents/hooked-rules/broken.md': 'not a rule\n' });
  const out = await runNode(join(r.source, 'cli.mjs'), ['update', '--repo', r.dir], { cwd: r.dir });
  assert.equal(out.code, 0, out.stderr);
});

test('the real shipped set: the stop-gated rule passes check with its switch and is refused without it', async () => {
  const r = await installed({ stops: ['conductor-phase-open'], rules: ['push-verified', 'conductor-run'] });
  const on = await check(r);
  assert.equal(on.code, 0, on.stderr);
  const out = JSON.parse(await hook(r, 'PreToolUse-Bash', 'git push origin main'));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(
    out.hookSpecificOutput.permissionDecisionReason.includes('Push only what verify passed'),
    JSON.stringify(out),
  );
  await settings(r, { rules: ['conductor-run'] });
  const off = await check(r);
  assert.equal(off.code, 1, off.stdout);
  assert.ok(off.stderr.includes('.agents/harness/hooked-rules/rules/conductor-run.md'), off.stderr);
});

test('an edit of a protected path is denied through the installed entry, every time', async () => {
  const rule = '---\npointer: "Read keep"\nprotects: ["kept/"]\n---\nKeep this folder as it is.\n';
  const r = await installed({}, { '.agents/hooked-rules/keep.md': rule });
  const editOf = (path: string) => hook(r, 'PreToolUse-Edit', undefined, path);
  for (const path of [`${r.dir}/kept/a.md`, `${r.dir}/kept/a.md`, `${r.dir}/src/../kept/a.md`]) {
    const out = JSON.parse(await editOf(path));
    assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
    assert.ok(out.hookSpecificOutput.permissionDecisionReason.includes('kept/a.md'), path);
  }
  assert.equal(await editOf(`${r.dir}/src/a.md`), '');
});

test('the real harness-read-only denies an edit and lets update run', async () => {
  const r = await tempRepo();
  cleanups.push(r.cleanup);
  for (const sourceDir of [ASSETS.hookRuntime, ASSETS.hookedRules]) {
    const res = installTool({ sourceDir, repoRoot: r.dir, mode: 'install' });
    assert.equal(res.code, 0, res.messages.join('\n'));
  }
  await settings(r, { rules: ['harness-read-only'] });
  guardDeadlines(r.dir);
  const out = JSON.parse(await hook(r, 'PreToolUse-Edit', undefined, `${r.dir}/.agents/harness/lock.json`));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  const command = 'node .agents/harness/hooked-rules/cli.mjs update --repo .';
  assert.equal(await hook(r, 'PreToolUse-Bash', command), '');
  const update = await runNode(join(ASSETS.hookedRules, 'cli.mjs'), ['update', '--repo', r.dir], { cwd: r.dir });
  assert.equal(update.code, 0, update.stderr);
});
