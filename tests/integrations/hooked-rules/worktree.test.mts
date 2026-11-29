// The hooked-rules session follows the repository across worktrees: an apply in a linked worktree
// arms the main checkout's turn end. Integration only (real worktrees and git).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRuntime } from '../../../src/hook-runtime/lib/runtime.mts';
import h from '../../../src/hooked-rules/handler.mts';
import { linkedWorktree, tempRepo } from '../../support/temp.mts';

const STOPPED = 'superspec-finalize-pending';
const CONFIG = { stops: [STOPPED] };
const STOP_TEXT = 'Finalize before you stop.';
const SESSION_FILE = 'session.json';
const RULE = (frontmatter: string, body = 'Rule body.\n') =>
  `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const STOP_RULE = RULE(
  ['stops: ["superspec-finalize-pending"]', 'skills: ["openspec-verify-change"]'].join('\n'),
  `${STOP_TEXT}\n`,
);
const APPLY = '# Apply\n\n**Iteration**: 1\n';
const changePath = (...parts: string[]): string => join('openspec', 'changes', ...parts);
const stopLine = (name: string): string =>
  `Change \`${name}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule requires you to ask the user, or the user told you to stop, say which and end your turn; the next stop is not blocked.`;
const turnEnd = (background = 0): any => ({ type: 'turn.end', host: 'claude-code', background });
const skill = (name: string): any => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Skill', kind: 'skill', input: {} },
  skill: name,
  skillVia: 'call',
  ok: true,
});
const shellAfter = (command: string): any => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command } },
  command,
  ok: true,
});

test("an apply in a linked worktree arms the main checkout's turn end", async () => {
  const main = await tempRepo({
    files: {
      '.agents/harness.json': JSON.stringify({ 'hooked-rules': CONFIG }),
      '.agents/hooked-rules/z-stop.md': STOP_RULE,
      [changePath('add-x', 'apply.md')]: APPLY,
    },
  });
  const wt = await linkedWorktree(main);
  try {
    const at = (root: string) => createRuntime({ repoRoot: root, host: 'claude-code', handlers: [h] });

    const child = at(wt.dir);
    await child.dispatch(structuredClone(skill('openspec-apply-change')), { sessionId: 's1', agentId: 'sub' });
    await child.dispatch(structuredClone(shellAfter('openspec status --change add-x')), {
      sessionId: 's1',
      agentId: 'sub',
    });

    // The session is the repository's, not the worktree checkout's.
    const sessions = join('agent-harness', 'hooked-rules', 'sessions', 'claude-code-s1');
    assert.ok(
      existsSync(join(main.dir, '.git', sessions, SESSION_FILE)),
      'the session sits in the common Git directory',
    );
    assert.equal(
      existsSync(join(wt.git('rev-parse', '--absolute-git-dir').trim(), sessions, SESSION_FILE)),
      false,
      'the linked checkout keeps no session of its own',
    );

    const out = await at(main.dir).dispatch(turnEnd(), { sessionId: 's1', agentId: 'main' });
    assert.ok(typeof out.block === 'string', 'the main checkout blocks on the armed session');
    assert.ok(out.block.startsWith(stopLine('add-x')), out.block);
    assert.ok(out.block.includes(STOP_TEXT));
  } finally {
    await wt.cleanup();
    await main.cleanup();
  }
});
