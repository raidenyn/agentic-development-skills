import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codexPayload } from '../../../../../tests/support/codex-payloads.mts';
import { fakeRepo } from '../../../../../tests/support/temp.mts';
import { ADAPTER, callOutcome, CODEX_EVENTS, toEvent } from './codex-adapter.mts';
import { REQUIREMENTS } from './requirements.mts';

const REPO = '/tmp/agent-harness-fixture-repo';

test('each mapped event has its type', () => {
  const types = {
    'SessionStart-startup': 'session.start',
    UserPromptSubmit: 'prompt',
    'PreToolUse-Bash': 'tool.before',
    'PostToolUse-Bash': 'tool.after',
    PreCompact: 'compact',
    Stop: 'turn.end',
    SubagentStop: 'turn.end',
  };
  for (const [name, type] of Object.entries(types)) {
    const mapped = toEvent(codexPayload(name), REPO);
    assert.equal(mapped?.event.type, type, name);
    assert.equal(mapped?.event.host, 'codex', name);
  }
});

test('the mapped events and their timeouts', () => {
  assert.deepEqual(CODEX_EVENTS, {
    PreToolUse: 30,
    PostToolUse: 1800,
    UserPromptSubmit: 10,
    Stop: 1800,
    SubagentStop: 1800,
    PreCompact: 10,
    SessionStart: 10,
  });
});

test('unmapped or broken payloads give null', () => {
  const broken = [
    null,
    'x',
    {},
    { hook_event_name: 'PermissionRequest', session_id: 's' },
    { hook_event_name: 'toString', session_id: 's' },
    { hook_event_name: 'Stop' },
  ];
  for (const payload of broken) assert.equal(toEvent(payload, '/r'), null);
});

test('a shell call carries its command', () => {
  const event = toEvent(codexPayload('PreToolUse-Bash'), REPO)?.event;
  assert.equal(event?.tool?.kind, 'shell');
  assert.equal(event?.command, 'echo hi');
});

test('patch paths are relative to the payload cwd and stay inside the repo', () => {
  const command =
    '*** Begin Patch\n*** Add File: a.txt\n+x\n*** Update File: b.txt\n*** Move to: c.txt\n*** Delete File: ../../outside.txt\n*** End Patch';
  for (const hook_event_name of ['PreToolUse', 'PostToolUse']) {
    const mapped = toEvent(
      {
        hook_event_name,
        session_id: 's',
        cwd: '/r/pkg',
        tool_name: 'apply_patch',
        tool_input: { command },
        tool_use_id: 'c',
      },
      '/r',
    );
    assert.equal(mapped?.event.tool?.kind, 'edit');
    assert.deepEqual(mapped?.event.files, ['pkg/a.txt', 'pkg/b.txt', 'pkg/c.txt']);
    assert.equal(mapped?.event.command, undefined);
  }
});

test('other tools have kind other', () => {
  assert.equal(toEvent(codexPayload('PostToolUse-spawn_agent'), REPO)?.event.tool?.kind, 'other');
});

test('a subagent has its own agent id and the root session', () => {
  const payload = codexPayload('PreToolUse-Bash-agent');
  const mapped = toEvent(payload, REPO);
  assert.equal(mapped?.agentId, payload.agent_id);
  assert.equal(mapped?.sessionId, payload.session_id);
  assert.equal(toEvent(codexPayload('Stop'), REPO)?.agentId, 'main');
});

test('a turn end counts no background work and names no list', () => {
  const event = toEvent(codexPayload('Stop'), REPO)?.event;
  assert.equal(event?.background, 0);
  assert.equal(event?.backgroundIds, undefined);
});

test('a session start says whether it follows a compaction', () => {
  assert.equal(toEvent(codexPayload('SessionStart-compact'), REPO)?.event.afterCompact, true);
  assert.equal(toEvent(codexPayload('SessionStart-startup'), REPO)?.event.afterCompact, false);
});

test('a prompt is passed on', () => {
  assert.equal(typeof toEvent(codexPayload('UserPromptSubmit'), REPO)?.event.prompt, 'string');
});

test('a skill file read through the shell names the skill', async () => {
  const repo = await fakeRepo({ files: { '.agents/skills/demo/SKILL.md': '# demo\n' } });
  const commands = ['cat .agents/skills/demo/SKILL.md', `sed -n '1,9p' "${repo.dir}/.agents/skills/demo/SKILL.md"`];
  for (const command of commands) {
    const event = toEvent({ ...codexPayload('PreToolUse-Bash', repo.dir), tool_input: { command } }, repo.dir)?.event;
    assert.deepEqual([event?.tool?.kind, event?.skill, event?.skillVia], ['shell', 'demo', 'read'], command);
  }
  const missing = { ...codexPayload('PreToolUse-Bash', repo.dir), tool_input: { command: 'cat skills/none/SKILL.md' } };
  assert.equal(toEvent(missing, repo.dir)?.event.skill, undefined);
  await repo.cleanup();
});

test('the outcome of a call', () => {
  const mcp = { tool_name: 'mcp__x__y', tool_response: { isError: true } };
  assert.equal(callOutcome(mcp), false);
  assert.equal(callOutcome({ tool_name: 'mcp__x__y', tool_response: {} }), true);
  assert.equal(callOutcome({ tool_name: 'apply_patch' }), true);
  assert.equal(callOutcome({ tool_name: 'Bash', tool_use_id: 'c' }), undefined);
});

test('everything but background work is met', () => {
  assert.equal(ADAPTER.verified, '0.180.0');
  assert.deepEqual(
    REQUIREMENTS.map((r) => r.id).filter((id) => !ADAPTER.meets.includes(id)),
    ['track-background-work'],
  );
});
