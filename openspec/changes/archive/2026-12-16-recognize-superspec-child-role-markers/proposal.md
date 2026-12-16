## Why

Superspec now starts its reviewers with the session host's in-session subagent tool and marks the role on the
first line of the prompt. The writable-child guard ignores that line and classifies these reviewers as
`writer`, so a second reviewer is denied while one runs, and a reviewer is recorded as a writer. Reading the
marker restores the `review` role without depending on host CLI syntax (GitHub issue #194).

## What Changes

- The guard reads the Superspec child-role marker from the first non-whitespace line of an in-session subagent
  call's `prompt`, on Claude Code and OpenCode, before its agent heuristics.
  - `reviewer-docs` and `reviewer-implementation` give `review`; `writer` gives `writer`.
  - A marker wins over a `search` agent type or a definition that denies edits. An unknown role, text after the
    marker on its line, or a missing or non-string `prompt` counts as unmarked.
- Unmarked calls, shell child calls, continuations and worktree or remote Claude Code agents are unchanged.
- The `hooked-rules` tool version goes to 0.15.0, its built asset and this repo's installed copy are refreshed,
  and its reference doc describes the marker and lists, as a known limit, that the marker is trusted: any
  caller that writes a `reviewer-*` marker on a writable agent gets `review`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `writable-child-guard`: an in-session subagent start takes its role from the Superspec marker when its prompt
  carries one.

## Impact

`src/hooked-rules/lib/children.mts` and its tests, `src/hooked-rules/tool.json`, the built asset under
`skills/agent-harness-hooked-rules/assets/`, `.agents/harness/`,
`skills/agent-harness-hooked-rules/references/writable-child-guard.md` and `openspec/specs/writable-child-guard/`.
No new dependency and no config change. Consumers get it by updating `hooked-rules`.
