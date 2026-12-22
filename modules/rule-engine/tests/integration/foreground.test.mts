// A background Agent in a linked worktree's conductor run is denied by the installed Claude Code entry
// (spec "Foreground subagents in a conductor run"; design D2, D3, D6): the main checkout's installed
// runtime follows the payload's `cwd` into the worktree, whose own copy reads the worktree's run mark;
// the deny comes back as `permissionDecision: deny`, and the `run_in_background: false` retry passes
// and records its child entry, so the hook ran and did not fail open.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { installTool } from '../../../hook-runtime/api/lib/install.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { claudePayload } from '../../../../tests/support/claude-payloads.mts';
import { runNode, guardDeadlines } from '../../../../tests/support/process.mts';
import { linkedWorktree, tempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const CONDUCTOR = 'conductor-phase-open';
const LAUNCH = 'o/r#38 attempt 1';
const DENY =
  'rule-engine: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.';

test("a background Agent in a linked worktree's conductor run is denied by the installed Claude Code entry", async () => {
  const r = await tempRepo();
  let wt: Awaited<ReturnType<typeof linkedWorktree>> | undefined;
  try {
    for (const sourceDir of [ASSETS.hookRuntime, ASSETS.ruleEngine, ASSETS.conductorGuards, ASSETS.superspecGuards]) {
      const res = installTool({ sourceDir, repoRoot: r.dir, mode: 'install' });
      assert.equal(res.code, 0, res.messages.join('\n'));
    }
    await r.write('.agents/harness.json', JSON.stringify({ 'rule-engine': { stops: [CONDUCTOR] } }));
    guardDeadlines(r.dir);
    r.git('add', '-A');
    r.git('commit', '-q', '-m', 'install the harness');
    wt = await linkedWorktree(r);
    const mark = join(wt.git('rev-parse', '--absolute-git-dir').trim(), 'agent-harness', 'conductor-run.json');
    mkdirSync(dirname(mark), { recursive: true });
    writeFileSync(mark, JSON.stringify({ launchKey: LAUNCH, phase: 'implement', handoff: null }));

    const cli = join(r.dir, '.agents', 'harness', 'hook-runtime', 'claude.mjs');
    const payload = claudePayload('PreToolUse-Agent', wt.dir);
    delete payload.tool_input.run_in_background;
    const background = await runNode(cli, [], {
      cwd: r.dir,
      input: JSON.stringify(payload),
      env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() },
    });
    assert.equal(background.code, 0, background.stderr);
    assert.equal(background.stderr, '', 'a normal deny writes nothing to stderr');
    const out = JSON.parse(background.stdout);
    assert.equal(out.hookSpecificOutput.permissionDecision, 'deny', background.stdout);
    assert.ok(
      out.hookSpecificOutput.permissionDecisionReason.includes(DENY),
      out.hookSpecificOutput.permissionDecisionReason,
    );

    payload.tool_input.run_in_background = false;
    payload.tool_use_id = 'toolu_foreground_retry_1';
    const foreground = await runNode(cli, [], {
      cwd: r.dir,
      input: JSON.stringify(payload),
      env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() },
    });
    assert.equal(foreground.code, 0, foreground.stderr);
    assert.equal(foreground.stdout, '', 'the foreground retry passes with no output');
    const session = join(
      r.dir,
      '.git',
      'agent-harness',
      'rule-engine',
      'sessions',
      `claude-code-${payload.session_id}`,
      'session.json',
    );
    const children = JSON.parse(readFileSync(session, 'utf8')).plugins['superspec-guards']?.children ?? [];
    assert.deepEqual(
      children.map((entry: any) => entry.callId),
      [payload.tool_use_id],
      'the foreground retry is recorded',
    );
  } finally {
    await wt?.cleanup();
    await r.cleanup();
  }
});
