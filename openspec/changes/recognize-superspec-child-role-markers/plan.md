# Superspec child-role markers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** The writable-child guard takes an in-session subagent call's role from the Superspec marker line.

**Architecture:** One lookup in `src/hooked-rules/lib/children.mts`, ahead of the host agent rules.

**Tech Stack:** Strict TypeScript (erasable syntax), `node:test`.

**Spec:** `specs/writable-child-guard/spec.md` and `design.md` in this folder.

## Global Constraints

- Markers, exactly: `<!-- superspec:child-role=reviewer-docs -->`, `<!-- superspec:child-role=reviewer-implementation -->` (role `review`), `<!-- superspec:child-role=writer -->` (role `writer`).
- `hooked-rules` version: 0.14.0 to 0.15.0, once.
- Never hand-edit `skills/*/assets/` or `.agents/harness/`; `pnpm run harness:update` writes them.
- No complexity or length limit is raised or suppressed.

## Review Focus

- A marker on a worktree or remote `Agent`: still not a child start (test in Task 1).
- A shell reviewer or fixer whose prompt starts with a marker: role comes from the command (test in Task 1).
- A first line naming an object property such as `constructor`: unmarked (test in Task 1).
- A prompt that is not a string: unmarked, no throw (test in Task 1).
- A `SendMessage` to an unknown target carrying a marker: no child start (test in Task 1).

### Task 1: Marker recognition

**Files:** Modify `src/hooked-rules/lib/children.mts`; test `src/hooked-rules/lib/children.test.mts`.

**Interfaces:** Produces `markedRole(input: Record<string, unknown>): ChildRole | null` (not exported), used in `classifyChild` as `markedRole(input) ?? <host agent role>` after `isChildTool`.

- [ ] **Step 1: Write the tests** (the file's `claudeCall`, `opencodeCall`, `shellCall`, `classify`, `roleOf` helpers)

```ts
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
```

- [ ] **Step 2:** Run `node --test src/hooked-rules/lib/children.test.mts` (or `pnpm run test:unit`). Expected: the first test and the last assertion of the third fail.
- [ ] **Step 3:** Add `const MARKER_ROLES = new Map<string, ChildRole>([...])` and `markedRole`: null unless `input.prompt` is a string; look up `prompt.trimStart().split('\n', 1)[0]!.trimEnd()`. Use it in `classifyChild`. Add one comment line naming `openspec/schemas/superspec/references/child-role.md` as the markers' source.
- [ ] **Step 4:** Rerun; expected: all pass.
- [ ] **Step 5:** Commit `feat(hooked-rules): read the Superspec child-role marker` with the two files.

### Task 2: Release and docs

**Files:** Modify `src/hooked-rules/tool.json`, `skills/agent-harness-hooked-rules/references/writable-child-guard.md`; generated `skills/agent-harness-hooked-rules/assets/hooked-rules/`, `.agents/harness/`.

- [ ] **Step 1:** Set `"version": "0.15.0"`; run `pnpm run harness:update`.
- [ ] **Step 2:** In the doc's Roles table add the two reviewer markers to the `review` row and the `writer` marker to the `writer` row; below the table state that a marker is the first non-whitespace line of an in-session call's `prompt`, exact, and wins over the in-session agent rules of the `search` and `writer` rows, never over a shell call's role. Add under Known limits: the marker is trusted, so a writable agent started with a reviewer marker counts as `review`.
- [ ] **Step 3:** Run `pnpm run check`, `pnpm run test:integration`, `claude plugin validate .`; expected: all exit 0. The PR body says the issue's release hold is met, since this branch ships the bridge with the b75471c schema.
- [ ] **Step 4:** Commit `feat(hooked-rules): release the child-role marker reading as 0.15.0`.

After Task 2: whole-branch review, `apply.md` receipt, verify, then finalize (sync and archive in the same PR), per the schema's `apply:` block.
