// The pre-PR rule that the verify gate setup reference prints, installed as it stands beside a
// two-level gate: a spawned Claude hook denies `gh pr create` until a clean task-end pass.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ASSETS } from '../support/assets.mts';
import { runNode } from '../support/process.mts';
import { slowClockEnv } from '../support/test-clock.mts';
import { tieredRepo } from '../support/tiered.mts';
import { installBoth } from '../support/verify.mts';

const ROOT = join(import.meta.dirname, '..', '..');
const SETUP = join(ROOT, 'modules/onboarding/skills/harness-setup/references/verify-gate.md');
const PAYLOAD = JSON.parse(readFileSync(join(ROOT, 'tests/support/fixtures/claude/PreToolUse-Bash.json'), 'utf8'));
const RULE = '.agents/hooked-rules/repo-pr-verified.md';

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

const ruleExample = (): string => {
  const blocks = [...readFileSync(SETUP, 'utf8').matchAll(/^```markdown\n([\s\S]*?)^```$/gm)].map((m) => m[1]!);
  const found = blocks.filter((b) => b.includes('requires: ["verify-task-end-pass"]'));
  assert.equal(found.length, 1, 'the setup reference has the rule once');
  return found[0]!;
};

test('the documented rule gates PR creation on a clean task-end pass', async () => {
  const r = await tieredRepo();
  cleanups.push(r.cleanup);
  await installBoth(r);
  await r.setSection(r.section);
  const rules = join(ASSETS.hookedRules, 'cli.mjs');
  const installed = await runNode(rules, ['install', '--repo', r.dir], { cwd: r.dir });
  assert.equal(installed.code, 0, installed.stderr);
  await r.write(RULE, ruleExample());
  await r.write('AGENTS.md', '# Agents\n');
  const cli = (tool: string, ...args: string[]) =>
    runNode(join(r.dir, '.agents/harness', tool, 'cli.mjs'), args, { cwd: r.dir });
  assert.equal((await cli('hooked-rules', 'pointers')).code, 0);
  const check = await cli('hooked-rules', 'check');
  assert.equal(check.code, 0, check.stderr + check.stdout);
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'harness');

  let calls = 0;
  const reason = async (command: string): Promise<string | undefined> => {
    calls += 1;
    const input = { ...PAYLOAD, cwd: r.dir, tool_use_id: `toolu_${calls}`, tool_input: { command } };
    const res = await runNode(join(r.dir, '.agents/harness/hook-runtime/claude.mjs'), [], {
      cwd: r.dir,
      input: JSON.stringify(input),
      env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() },
    });
    assert.equal(res.code, 0, res.stderr);
    const hook = res.stdout ? JSON.parse(res.stdout).hookSpecificOutput : undefined;
    return hook?.permissionDecision === 'deny' ? hook.permissionDecisionReason : undefined;
  };
  const verify = async (level: string) => {
    const res = await cli('verify-gate', 'run', level);
    assert.equal(res.code, 0, res.stderr + res.stdout);
  };

  await verify('turn-end');
  for (const command of ['gh pr create', 'gh pr create --draft']) {
    assert.match((await reason(command)) ?? '', /verify-task-end-pass: no task-end pass/, command);
  }
  assert.equal(await reason('gh pr view 1'), undefined);
  assert.equal(await reason('echo gh pr create'), undefined);

  await verify('task-end');
  assert.equal(await reason('gh pr create --draft --title x'), undefined);

  await r.write('src/a.js', 'edited\n');
  assert.match((await reason('gh pr create')) ?? '', /verify-task-end-pass: dirty checkout/);
});
