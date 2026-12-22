// Child classification (spec "Calls that start a child", "Child roles", "Continuing a child"; design
// D2, D6c): which tool call starts a child, and whether it is a search, a review or a writer.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import { classifyChild, shellChildRole, splitSegments } from './children.mts';
import { isChildTool } from '../../../api/lib/child-tool.mts';
import { maskCommand } from '../../../../rule-engine/api/lib/mask.mts';
import type { KnownChild } from './session.types.mts';

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'children-test-'));
  roots.push(dir);
  return dir;
}

function writeFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function claudeCall(input: Record<string, unknown>, name = 'Agent'): EventPayload {
  return { type: 'tool.before', host: 'claude-code', tool: { name, kind: 'other', input, callId: 'c' } };
}

function opencodeCall(input: Record<string, unknown>, name = 'subagent'): EventPayload {
  return { type: 'tool.before', host: 'opencode', tool: { name, kind: 'other', input, callId: 'c' } };
}

function shellCall(command: string): EventPayload {
  return {
    type: 'tool.before',
    host: 'claude-code',
    tool: { name: 'Bash', kind: 'shell', input: { command }, callId: 'c' },
    command,
  };
}

// Classify in a fresh repo and home, so no agent file on this machine leaks in.
function classify(event: EventPayload, known: KnownChild[] = [], repo = tempDir(), home = tempDir()) {
  return classifyChild(event, repo, known, home);
}

function roleOf(event: EventPayload, repo?: string, home?: string): string | null {
  return classify(event, [], repo, home)?.role ?? null;
}

const REVIEW = { role: 'review', ampersand: false };
const WRITER = { role: 'writer', ampersand: false };

const PROBE_REVIEWER =
  'OPENCODE_CONFIG_CONTENT=\'{"agent":{"probe-reviewer":{"mode":"primary","permission":{"edit":"deny","bash":"deny"}}}}\' ' +
  'opencode run --standalone --agent probe-reviewer -m p/m "review"';

const CAPTURE = [
  'd=$(mktemp -d)',
  ': >"$d/all"',
  'claude -p "review" --model claude-opus-5-5 --effort high --permission-mode plan </dev/null 2>>"$d/all" | tee "$d/out" >>"$d/all"',
  'code=$' + '{PIPESTATUS[0]}',
  'printf \'dir=%s code=%s\\n\' "$d" "$code"',
  'exit "$code"',
].join('\n');

// --- Calls that start a child ---

test('a worktree-isolated or remote agent is not a child start', () => {
  assert.equal(classify(claudeCall({ subagent_type: 'general-purpose', isolation: 'worktree' })), null);
  assert.equal(classify(claudeCall({ subagent_type: 'general-purpose', isolation: 'remote' })), null);
  assert.equal(isChildTool(claudeCall({ isolation: 'worktree' })), false);
  assert.equal(isChildTool(claudeCall({}, 'Task')), true);
  assert.equal(isChildTool(opencodeCall({ agent: 'general' }, 'task')), true);
});

test('an ordinary MCP call is not a child start', () => {
  assert.equal(classify(claudeCall({ a: 1 }, 'mcp__x__y')), null);
  assert.equal(isChildTool(claudeCall({}, 'mcp__x__y')), false);
  assert.equal(isChildTool(opencodeCall({}, 'Agent')), false);
});

test('a reviewer after a separator in a subshell is found', () => {
  assert.deepEqual(shellChildRole('(cd sub; claude -p r --permission-mode acceptEdits)'), WRITER);
  assert.deepEqual(shellChildRole('x=$(true; claude -p r --permission-mode plan)'), REVIEW);
});

test('a nested separator inside an argument does not cut the flags', () => {
  assert.deepEqual(shellChildRole('claude -p "$(cat a; cat b)" --permission-mode plan'), REVIEW);
  assert.deepEqual(shellChildRole('claude -p $(cat a; cat b) --permission-mode plan'), REVIEW);
});

test('a redirection is not backgrounding', () => {
  assert.deepEqual(shellChildRole('claude -p r --permission-mode plan 2>&1 | tee out'), REVIEW);
  assert.deepEqual(shellChildRole('claude -p r --permission-mode plan &> out'), REVIEW);
  assert.deepEqual(shellChildRole('claude -p r --permission-mode plan &>> out'), REVIEW);
  assert.deepEqual(shellChildRole('claude -p r --permission-mode plan |& tee out'), REVIEW);
});

test('a trailing ampersand or a backgrounded group backgrounds the child', () => {
  assert.deepEqual(shellChildRole('claude -p a --permission-mode plan &'), { role: 'review', ampersand: true });
  assert.deepEqual(shellChildRole('(claude -p r --permission-mode plan) &'), { role: 'review', ampersand: true });
  assert.deepEqual(shellChildRole('{ claude -p r; } &'), { role: 'writer', ampersand: true });
  assert.deepEqual(shellChildRole('claude -p a & echo done'), { role: 'writer', ampersand: true });
});

test('a program inside an argument is not a child start', () => {
  assert.equal(shellChildRole('grep -r "claude -p" docs'), null);
  assert.equal(shellChildRole('echo claude -p'), null);
  assert.equal(shellChildRole("bash -c 'claude -p r'"), null);
  assert.equal(shellChildRole('claude --version'), null);
  assert.equal(shellChildRole('opencode models'), null);
});

test('command positions follow the shipped gate patterns', () => {
  assert.deepEqual(shellChildRole('FOO=1 timeout 600 claude -p x --permission-mode plan'), REVIEW);
  assert.deepEqual(shellChildRole('if true; then /usr/local/bin/claude -p x; fi'), WRITER);
  assert.deepEqual(shellChildRole('sudo claude -p x --permission-mode plan'), REVIEW);
  assert.deepEqual(shellChildRole('nice -n 5 env A="a b" claude --print x'), WRITER);
  assert.deepEqual(shellChildRole('! nohup claude -p x'), WRITER);
  assert.deepEqual(shellChildRole('echo `claude -p x --permission-mode plan`'), REVIEW);
});

test('a reviewer inside a command substitution is found', () => {
  assert.deepEqual(shellChildRole('out=$(claude -p r --permission-mode plan)'), REVIEW);
});

test('a reviewer fed to bash through a heredoc is classified', () => {
  const command = "bash <<'EOF'\nclaude -p r --permission-mode acceptEdits > /tmp/o\nEOF";
  assert.deepEqual(shellChildRole(command), WRITER);
  assert.deepEqual(shellChildRole("cat <<'EOF'\nclaude -p r\nEOF"), null);
});

test('the INTEGRATION.md capture snippet is a review run directly and through a heredoc', () => {
  assert.deepEqual(shellChildRole(CAPTURE), REVIEW);
  assert.deepEqual(shellChildRole(`bash <<'EOF'\n${CAPTURE}\nEOF`), REVIEW);
});

test('splitSegments keeps offsets that index the unmasked command', () => {
  const command = 'a "x; y" && (b; c) &';
  const segments = splitSegments(maskCommand(command));
  const texts = segments.map((s) => command.slice(s.start, s.end).trim());
  assert.deepEqual(texts, ['a "x; y"', 'b', 'c', '(b; c)']);
  assert.deepEqual(
    segments.map((s) => s.backgrounded),
    [false, true, true, true],
  );
});

// --- Child roles ---

test('chained reviews are one review', () => {
  const command = 'claude -p a --permission-mode plan && claude -p b --permission-mode plan';
  assert.deepEqual(shellChildRole(command), REVIEW);
  assert.deepEqual(shellChildRole('claude -p a --permission-mode plan; claude -p b'), WRITER);
});

test('Explore and the other built-in search types are searches', () => {
  for (const type of ['Explore', 'Plan', 'claude-code-guide', 'web-fetch']) {
    assert.equal(roleOf(claudeCall({ subagent_type: type })), 'search', type);
  }
});

test('a general-purpose agent, a missing type and a plugin type are writers', () => {
  assert.equal(roleOf(claudeCall({ subagent_type: 'general-purpose' })), 'writer');
  assert.equal(roleOf(claudeCall({})), 'writer');
  assert.equal(roleOf(claudeCall({ subagent_type: 'plug:reader' })), 'writer');
  assert.deepEqual(classify(claudeCall({ subagent_type: 'Explore' })), {
    role: 'search',
    tool: 'Agent',
    ampersand: false,
  });
});

test('an agent file without edit tools is a search', () => {
  const repo = tempDir();
  writeFile(join(repo, '.claude/agents/reader.md'), '---\nname: reader\ntools: Read, Grep, Glob, Bash\n---\nbody\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'reader' }), repo), 'search');
  writeFile(join(repo, '.claude/agents/editor.md'), '---\nname: editor\ntools: Read, Edit\n---\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'editor' }), repo), 'writer');
  writeFile(join(repo, '.claude/agents/listed.md'), '---\ntools:\n  - Read\n  - Grep\n---\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'listed' }), repo), 'search');
  writeFile(join(repo, '.claude/agents/open.md'), '---\nname: open\n---\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'open' }), repo), 'writer');
});

test('an agent file that disallows all four edit tools is a search', () => {
  const repo = tempDir();
  writeFile(
    join(repo, '.claude/agents/locked.md'),
    '---\ndisallowedTools: Edit, Write, MultiEdit, NotebookEdit\n---\n',
  );
  assert.equal(roleOf(claudeCall({ subagent_type: 'locked' }), repo), 'search');
  writeFile(join(repo, '.claude/agents/half.md'), '---\ndisallowedTools: Edit, Write\n---\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'half' }), repo), 'writer');
});

test('an unreadable agent file is a writer', () => {
  const repo = tempDir();
  const home = tempDir();
  mkdirSync(join(repo, '.claude/agents/reader.md'), { recursive: true });
  writeFile(join(home, '.claude/agents/reader.md'), '---\ntools: Read\n---\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'reader' }), repo, home), 'writer');
});

test('the user agent file is used only when the project file is absent', () => {
  const repo = tempDir();
  const home = tempDir();
  writeFile(join(home, '.claude/agents/reader.md'), '---\ntools: Read\n---\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'reader' }), repo, home), 'search');
  writeFile(join(repo, '.claude/agents/reader.md'), '---\ntools: Read, Write\n---\n');
  assert.equal(roleOf(claudeCall({ subagent_type: 'reader' }), repo, home), 'writer');
});

test('OpenCode explore is a search and general is a writer', () => {
  assert.equal(roleOf(opencodeCall({ agent: 'explore' })), 'search');
  assert.equal(roleOf(opencodeCall({ agent: 'general' })), 'writer');
  assert.equal(roleOf(opencodeCall({})), 'writer');
});

test('an OpenCode agent defined without edits is a search', () => {
  const repo = tempDir();
  writeFile(
    join(repo, 'opencode.json'),
    JSON.stringify({ agent: { checker: { permission: { edit: 'deny' } }, fixer: { permission: { edit: 'allow' } } } }),
  );
  assert.equal(roleOf(opencodeCall({ agent: 'checker' }), repo), 'search');
  assert.equal(roleOf(opencodeCall({ agent: 'fixer' }), repo), 'writer');
  writeFile(join(repo, '.opencode/agents/md-reader.md'), '---\npermission:\n  edit: deny\n---\nbody\n');
  assert.equal(roleOf(opencodeCall({ agent: 'md-reader' }), repo), 'search');
  writeFile(join(repo, '.opencode/agent/tooled.md'), '---\ntools: { edit: false, write: false, patch: false }\n---\n');
  assert.equal(roleOf(opencodeCall({ agent: 'tooled' }), repo), 'search');
  writeFile(join(repo, '.opencode/agent/partial.md'), '---\ntools:\n  edit: false\n  write: false\n---\n');
  assert.equal(roleOf(opencodeCall({ agent: 'partial' }), repo), 'writer');
});

test('OpenCode jsonc comments are stripped and the user config is a fallback', () => {
  const repo = tempDir();
  const home = tempDir();
  writeFile(
    join(home, '.config/opencode/opencode.jsonc'),
    '// user\n{ "agent": { /* r */ "rev": { "permission": { "edit": "deny" } } } }',
  );
  assert.equal(roleOf(opencodeCall({ agent: 'rev' }), repo, home), 'search');
  writeFile(join(repo, '.opencode/agents/rev.md'), '---\ndescription: x\n---\n');
  assert.equal(roleOf(opencodeCall({ agent: 'rev' }), repo, home), 'writer');
  writeFile(join(repo, 'opencode.json'), '{ broken');
  assert.equal(roleOf(opencodeCall({ agent: 'explore' }), repo, home), 'search');
  assert.equal(roleOf(opencodeCall({ agent: 'other' }), repo, home), 'writer');
});

test('a plan-mode claude -p is a review in both flag forms', () => {
  assert.deepEqual(shellChildRole('claude -p "review" --model claude-opus-5-5 --permission-mode plan'), REVIEW);
  assert.deepEqual(shellChildRole('claude -p "review" --model claude-opus-5-5 --permission-mode=plan'), REVIEW);
  assert.deepEqual(classify(shellCall('claude -p r --permission-mode plan')), {
    role: 'review',
    tool: 'Bash',
    ampersand: false,
  });
});

test('an OpenCode read-only reviewer is a review', () => {
  assert.deepEqual(shellChildRole(PROBE_REVIEWER), REVIEW);
  assert.deepEqual(shellChildRole(PROBE_REVIEWER.replace('--agent probe-reviewer', '--agent=probe-reviewer')), REVIEW);
  assert.deepEqual(shellChildRole('opencode run --agent probe-reviewer "review"'), WRITER);
  assert.deepEqual(shellChildRole(PROBE_REVIEWER.replace('{"agent"', '{broken"agent"')), WRITER);
});

test('a writable fixer is a writer', () => {
  assert.deepEqual(shellChildRole('claude -p "fix" --permission-mode acceptEdits'), WRITER);
  const fixer =
    'OPENCODE_CONFIG_CONTENT=\'{"agent":{"probe-fixer":{"permission":{"edit":"allow"}}}}\' ' +
    'opencode run --agent probe-fixer "fix"';
  assert.deepEqual(shellChildRole(fixer), WRITER);
});

// --- Continuing a child ---

test('a SendMessage to a known child is a start with its recorded role', () => {
  const known: KnownChild[] = [{ id: 'a1', role: 'writer' }];
  assert.deepEqual(classify(claudeCall({ to: 'a1', message: 'fix' }, 'SendMessage'), known), {
    role: 'writer',
    tool: 'SendMessage',
    ampersand: false,
    target: 'a1',
  });
  assert.equal(classify(claudeCall({ to: 'x', message: 'hi' }, 'SendMessage'), known), null);
});

test('an OpenCode continuation of a known child wins over its agent', () => {
  const known: KnownChild[] = [{ id: 'c1', role: 'review' }];
  assert.deepEqual(classify(opencodeCall({ sessionID: 'c1', agent: 'general' }), known), {
    role: 'review',
    tool: 'subagent',
    ampersand: false,
    target: 'c1',
  });
  assert.deepEqual(classify(opencodeCall({ sessionID: 'c2', agent: 'general' }), known), {
    role: 'writer',
    tool: 'subagent',
    ampersand: false,
  });
});

// --- Superspec role markers ---

const DOCS = '<!-- superspec:child-role=reviewer-docs -->';
const IMPL = '<!-- superspec:child-role=reviewer-implementation -->';
const FIXER = '<!-- superspec:child-role=writer -->';
const claude = (prompt: unknown, type = 'general-purpose') => claudeCall({ subagent_type: type, prompt });
const opencode = (prompt: unknown, agent = 'general') => opencodeCall({ agent, prompt });

test('a marked subagent call takes the marker role on both hosts', () => {
  for (const marker of [DOCS, IMPL]) {
    assert.equal(roleOf(claude(`${marker}\nreview`)), 'review');
    assert.equal(roleOf(opencode(`${marker}\nreview`)), 'review');
  }
  assert.equal(roleOf(claude(`${DOCS}\nreview`, 'Explore')), 'review');
  assert.equal(roleOf(claude(`${FIXER}\nfix`, 'Explore')), 'writer');
  assert.equal(roleOf(opencode(`${FIXER}\nfix`, 'explore')), 'writer');
  assert.equal(roleOf(claude(`\n  \r\n${IMPL}  \r\nreview`)), 'review');
  const repo = tempDir();
  writeFile(join(repo, '.claude', 'agents', 'reader.md'), '---\ntools: Read, Grep\n---\n');
  assert.equal(roleOf(claude(`${DOCS}\nreview`, 'reader'), repo), 'review');
});

test('anything but the exact first line leaves the host rules', () => {
  const other = [
    `review this\n${DOCS}`,
    `x ${DOCS}`,
    `${DOCS} x`,
    '<!-- superspec:child-role=reviewer -->',
    'constructor',
    undefined,
    7,
  ];
  for (const prompt of other) {
    assert.equal(roleOf(claude(prompt)), 'writer');
    assert.equal(roleOf(claude(prompt, 'Explore')), 'search');
    assert.equal(roleOf(opencode(prompt)), 'writer');
  }
});

test('a marker starts no child and changes no shell or continued role', () => {
  for (const isolation of ['worktree', 'remote']) {
    assert.equal(classify(claudeCall({ isolation, prompt: DOCS })), null);
  }
  assert.equal(classify(claudeCall({ to: 'x', message: DOCS, prompt: DOCS }, 'SendMessage')), null);
  assert.equal(roleOf(shellCall(`claude -p "${DOCS}" --permission-mode acceptEdits`)), 'writer');
  const known: KnownChild[] = [{ id: 'c1', role: 'writer' }];
  assert.equal(classify(opencodeCall({ sessionID: 'c1', prompt: DOCS }), known)?.role, 'writer');
  assert.equal(classify(opencodeCall({ sessionID: 'c2', prompt: DOCS }), known)?.role, 'review');
});
