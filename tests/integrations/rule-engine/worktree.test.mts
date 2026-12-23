// The rule-engine session follows the repository across worktrees: an apply in a linked worktree
// arms the main checkout's turn end. The conductor run mark belongs to one checkout, so a linked
// worktree's open phase holds that worktree only. Integration only (real worktrees and git).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { createRuntime } from '../../../modules/hook-runtime/src/hook-runtime/lib/runtime.mts';
import { createRuleEngineHandler } from '../../../modules/rule-engine/src/rule-engine/handler.mts';
import { PLUGINS } from '../../unit/rule-engine/plugin-set.mts';
import { linkedWorktree, tempRepo } from '../../support/temp.mts';

const h = createRuleEngineHandler({ plugins: PLUGINS });

const STOPPED = 'superspec-finalize-pending';
const CONFIG = { stops: [STOPPED] };
const CONDUCTOR = 'conductor-phase-open';
const CONDUCTOR_CONFIG = { stops: [CONDUCTOR] };
const STOP_TEXT = 'Finalize before you stop.';
const CONDUCTOR_TEXT = 'Hand off before you stop.';
const SESSION_FILE = 'session.json';
const LAUNCH = 'o/r#38 attempt 1';
const RULE = (frontmatter: string, body = 'Rule body.\n') =>
  `---\npointer: "see AGENTS.md"\n${frontmatter}\n---\n${body}`;
const STOP_RULE = RULE(
  ['stops: ["superspec-finalize-pending"]', 'skills: ["openspec-verify-change"]'].join('\n'),
  `${STOP_TEXT}\n`,
);
const CONDUCTOR_RULE = RULE('stops: ["conductor-phase-open"]', `${CONDUCTOR_TEXT}\n`);
const APPLY = '# Apply\n\n**Iteration**: 1\n';
const changePath = (...parts: string[]): string => join('openspec', 'changes', ...parts);
const conductorLine = (launchKey: string, phase: string): string =>
  `Conductor run \`${launchKey}\` is in phase \`${phase}\` and has not handed it off. Go on by the schema's steps (\`openspec instructions <step> --change <name>\`) and \`openspec/decision-policy.md\`. If the phase is done, record the hand-off in the run mark as \`task-run\` says; if you are waiting for the owner, say so, record \`waiting\` there and end the turn. The next stop in this phase is not blocked.`;
const openMark = (phase: string): any => ({ launchKey: LAUNCH, phase, handoff: null });
const gitDirOf = (root: string, git: (...args: string[]) => string): string =>
  resolve(root, git('rev-parse', '--git-dir').trim());
// The mark a conductor-started task thread writes in its checkout's own git directory.
function writeMark(gitDir: string, mark: any): string {
  const path = join(gitDir, 'agent-harness', 'conductor-run.json');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(mark));
  return path;
}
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
      '.agents/harness.json': JSON.stringify({ 'rule-engine': CONFIG }),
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
    const sessions = join('agent-harness', 'rule-engine', 'sessions', 'claude-code-s1');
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

test('a conductor run mark in a linked worktree blocks once', async () => {
  const main = await tempRepo({
    files: {
      '.agents/harness.json': JSON.stringify({ 'rule-engine': CONDUCTOR_CONFIG }),
      '.agents/hooked-rules/repo-conductor-run.md': CONDUCTOR_RULE,
    },
  });
  const wt = await linkedWorktree(main);
  try {
    const markDir = gitDirOf(wt.dir, wt.git);
    writeMark(markDir, openMark('plan'));
    const at = createRuntime({ repoRoot: wt.dir, host: 'claude-code', handlers: [h] });
    const first = await at.dispatch(turnEnd(), { sessionId: 's1', agentId: 'main' });
    assert.ok(typeof first.block === 'string', 'the first turn end is held');
    assert.ok(first.block.startsWith(conductorLine(LAUNCH, 'plan')), first.block);
    assert.ok(first.block.includes(CONDUCTOR_TEXT));
    const second = await at.dispatch(turnEnd(), { sessionId: 's1', agentId: 'main' });
    assert.equal(second.block, undefined, 'the same phase does not block again');
    writeMark(markDir, { ...openMark('implement'), handoff: 'plan-reported' });
    const third = await at.dispatch(turnEnd(), { sessionId: 's1', agentId: 'main' });
    assert.equal(third.block, undefined, 'a handed-off phase passes');
  } finally {
    await wt.cleanup();
    await main.cleanup();
  }
});

test("a sibling worktree's open mark does not hold the main checkout", async () => {
  const main = await tempRepo({
    files: {
      '.agents/harness.json': JSON.stringify({ 'rule-engine': CONDUCTOR_CONFIG }),
      '.agents/hooked-rules/repo-conductor-run.md': CONDUCTOR_RULE,
    },
  });
  const wt = await linkedWorktree(main);
  try {
    writeMark(gitDirOf(wt.dir, wt.git), openMark('plan'));
    const at = createRuntime({ repoRoot: main.dir, host: 'claude-code', handlers: [h] });
    const out = await at.dispatch(turnEnd(), { sessionId: 's1', agentId: 'main' });
    assert.equal(out.block, undefined, "the worktree's mark does not hold the main checkout");
  } finally {
    await wt.cleanup();
    await main.cleanup();
  }
});

test('a FIFO at the mark path fails open', async (t) => {
  const main = await tempRepo({
    files: {
      '.agents/harness.json': JSON.stringify({ 'rule-engine': CONDUCTOR_CONFIG }),
      '.agents/hooked-rules/repo-conductor-run.md': CONDUCTOR_RULE,
    },
  });
  try {
    const path = join(gitDirOf(main.dir, main.git), 'agent-harness', 'conductor-run.json');
    mkdirSync(dirname(path), { recursive: true });
    try {
      execFileSync('mkfifo', [path], { stdio: 'ignore' });
    } catch {
      t.skip('mkfifo is not available');
      return;
    }
    const at = createRuntime({ repoRoot: main.dir, host: 'claude-code', handlers: [h] });
    const out = await at.dispatch(turnEnd(), { sessionId: 's1', agentId: 'main' });
    assert.equal(out.block, undefined, 'a damaged mark fails the turn end open');
    assert.ok(
      out.notices.some((notice) => notice.includes('rule-engine failed on turn.end')),
      out.notices.join('\n'),
    );
  } finally {
    await main.cleanup();
  }
});
