## Context

`classifyChild` in `src/hooked-rules/lib/children.mts` handles, in order: shell calls, continuations of known
children, then in-session subagent calls (`isChildTool`), whose role comes from `claudeAgentRole` or
`opencodeAgentRole`. Both hosts pass the child's prompt as `tool.input.prompt` (the OpenCode `subagent` fields are recorded in
`openspec/changes/archive/2026-12-06-deny-parallel-writable-subagents/spike.md`). The marker lines are defined in
`references/child-role.md` of the schema in raidenyn/superspec.

## Goals / Non-Goals

**Goals:** a marked in-session subagent call takes the marker's role on both hosts.

**Non-Goals:** new guard roles; markers in shell commands, `SendMessage` or agent files; changes to deny texts,
close rules, the foreground check or config.

## Decisions

- One function, `markedRole(input): ChildRole | null`, with a constant table of the three exact lines. It returns
  null when `input.prompt` is not a string or its first non-whitespace line is not in the table. The line is
  `prompt.trimStart()` up to the first `\n`, with trailing whitespace removed (covers CRLF). The table is a `Map`
  (or own-property lookup), so a line such as `constructor` cannot match.
- `classifyChild` uses `markedRole(input) ?? <host agent role>`, after `isChildTool` and the continuation branch.
  So a known child keeps its recorded role, and an OpenCode `sessionID` call naming an unknown session is
  classified like a new start, marker included.
- The marker strings are copied into the tool: the handler ships to repositories that may hold no schema copy.

## Risks / Trade-offs

- The marker is trusted, so a writable agent marked as a reviewer counts as `review` → the schema tells
  reviewers not to edit; `skills/agent-harness-hooked-rules/references/writable-child-guard.md` names the markers in its Roles table
  and lists this as a known limit. The schema copy under `openspec/schemas/` is not edited.
- Superspec may add a role → an unknown marker falls back to the heuristics, which give `writer` for a generic
  agent, the stricter role.
