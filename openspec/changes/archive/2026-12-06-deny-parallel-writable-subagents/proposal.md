## Why

Superpowers' `subagent-driven-development` forbids parallel implementation subagents, but nothing enforces it. In #108 (PR #141) and #134 an implementer started while another task's implementer, fixer or review still ran: commits interleaved in the review ranges, and the verify gate checked a worktree another child was still writing (#149). The agent judged it safe; a hook has to decide instead.

## What Changes

**Writable child start while another child runs**
- From: a session may start any number of implementer, fixer or reviewer children at once; nothing checks.
- To: at `tool.before`, the hooked-rules handler denies the start of a writable child while the same session has a writer or a review open, and the start of a review (a read-only CLI child) while a writer is open. A read-only in-session subagent (a search such as `Explore`) is never denied and never blocks. From the root every open child counts; from a subagent only the children that subagent started, so a writer may start its own helper. It applies with or without a conductor run mark.
- Deny text: names the open child (role, tool, start time, age) and says to wait until it finishes; for a denied writer it adds that a search may still start.
- Reason: `subagent-driven-development` and the review rule assume one writer on the worktree at a time, with no writer while a review reads it.
- Impact: behaviour change by intent for sessions that start implementers in parallel today; they now wait. No config, install or contract migration.

**What starts a child, writable or read-only**
- A child is started by the in-session subagent tool (Claude Code `Agent`/`Task`, OpenCode `subagent`/`task`; these map to the `other` tool kind, and the guard finds them by `tool.name` within it) or by a shell segment whose program is `claude -p` or `opencode run`, found with the handler's command masking at the command positions the shipped gate patterns use (including `$(…)` and a heredoc fed to `bash`/`sh`). A Claude Code `Agent` with `isolation: "worktree"` or `"remote"` works elsewhere and is not a child. A continuation of a child the session recorded (Claude Code `SendMessage`, OpenCode's continue) is a start with that child's role.
- A child is read-only when its start gives it no edit tools: on Claude Code the `Explore`, `Plan`, `claude-code-guide` and `web-fetch` types, an agent file (project, then user) with a `tools` list naming none of `Edit`, `Write`, `MultiEdit`, `NotebookEdit` or a `disallowedTools` list naming all four, or `claude -p --permission-mode plan`; on OpenCode the `explore` agent (trusted, best effort: it is not write-restricted), an agent file or config entry (project, then user) with `permission.edit: "deny"` or `tools` setting `edit`, `write` and `patch` to `false`, or `opencode run` whose agent is given `"edit":"deny"` in the same segment's `OPENCODE_CONFIG_CONTENT`. A missing `tools` list, a fork, a plugin agent, and anything unknown or unreadable are writable.
- Roles: a writable child is a `writer`; a read-only CLI child (the review rule's read-only recipes) is a `review`; a read-only in-session subagent is a `search`, which is not recorded.

**Open children**
- The session file the handler already shares between a session's agent contexts records each allowed child start, keyed by the starting context's `agentId` (`main` for the root). An entry closes at its call's `tool.after` when the child did not go to the background; for a background child a subagent started, at the `turn.end` of the child's own agent context; for a background child the root started, only by the host's own reports (its completion notice, a root `turn.end` that no longer lists it unless the host said it waits on its own background work, or a task-stop result), because a hook may block the child's turn end and the child then continues; for a shell or id-less child a subagent started, at that subagent's own `turn.end`; for a background child, at the host's completion notice that starts the root's next turn; at a fixed maximum age of 3 hours; or, on Claude Code, at a root `session.start` that is not a compaction (`afterCompact` false): a fresh start or a resume runs a new host process, whose earlier children no longer run.
- An entry the gates then deny is removed again; a launch result for a child whose end was already seen closes at once.
- The child check runs without a lock; the session file is locked only for a call that starts a child or a close event when entries are open. The guard fails open, with a notice at the start's `tool.after` (the runtime accepts only a deny at `tool.before`) and silently on close events. The hooked-rules installer requires the hook runtime of this change.

**Hook event fields (additive)**
- From: a normalized `tool.after` carries no tool result, a `turn.end` only the count of running background subagents, and a `prompt` no notice ids.
- To: a `tool.after` of the subagent tool, or of a shell call the host put in the background, carries `launch: { background, id? }` (Claude Code `Agent` result `async_launched`, `Bash` with `run_in_background`; OpenCode `subagent` with the child session id); a root `turn.end` carries `backgroundIds`, the ids of the session's background tasks still running: on Claude Code every `Stop` `background_tasks` entry with status `running`, of any type (shell tasks included, unlike today's subagent-only `background` count); on OpenCode the running child session ids the adapter already tracks for `background` (OpenCode has no background shell, so a shell child there is always foreground); root events carry `finishedIds`, the ids a host background-completion notice names (Claude Code `<task-notification>` prompts; OpenCode the root's `session.inbox.enqueued` subagent item, delivered once the child has settled, on every root event until the next root turn end); a Claude Code root prompt carries `waitingIds` for an interim notice of an agent waiting on its own background work.
- Reason: the guard cannot tell a background launch from a finished child, or link a child to its turn end, without them.
- Impact: additive optional fields of the handler interface; existing handlers ignore them. The telemetry wire contract is not touched.

**Risks**
- Result field names: recorded by the spike (`spike.md`): Claude Code `tool_response.agentId` and `tool_response.backgroundTaskId`, OpenCode `result.metadata.sessionID`. A missing id: an entry the root started closes at the next root turn end that lists no running background task; an entry a subagent started, at that subagent's own turn end; or at the maximum age.
- Background child end: the spike saw Claude Code completion notices reach the prompt hook mid-turn. An interim notice (an agent waiting on its own background work, which later resumes) keeps the entry open through `waitingIds` (owner's decision). On OpenCode a blocked child's resume can come after the root's next turn end; its settling keeps it listed, and a headless run that exits first leaves the entry unused (known limit, owner's decision).
- Parallel starts in one message: the spike saw the session lock order the `PreToolUse` hooks of two `Agent` calls in one message; the entry is written under the lock before the allow is returned, so a later start sees an earlier one.

## Capabilities

### New Capabilities
- `writable-child-guard`: which calls start a child, how a child is judged writable or read-only per host, the session's record of open children and when entries close, and the denial of a writable start while another child is open.

### Modified Capabilities
- `agent-hook-runtime`: the normalized event gains the optional `launch` field on `tool.after`, `backgroundIds` on a root `turn.end` and `finishedIds` on root events, on both hosts, and `waitingIds` on a Claude Code root `prompt`.

`hooked-rules-delivery` is not modified: "State locations" already places the session file, and rule delivery after a tool matches only shell commands and skills, so the new `other` tool kind subscription delivers nothing.

## Impact

- Code: `src/hooked-rules/` (handler and a new `lib/` module with tests); `src/hooked-rules/tool.json` subscribes the `other` tool kind and bumps its version; `src/hook-runtime/lib/claude-adapter.mts`, `opencode-event.mts`, `opencode-dispatch.mts` and `src/shared/lib/handler.types.mts` for the new fields, with `src/hook-runtime/tool.json` bumped; the built assets and this repo's installed copy are regenerated by `pnpm run harness:update`.
- Docs: `skills/agent-harness-hooked-rules/SKILL.md` (and its references) describe the guard and its deny text.
- Cost: subscribing the `other` kind means Claude Code no longer skips loading the handlers for any `other` call (Agent, WebFetch, MCP, task output): each such call now loads the handler runtime, and the guard then returns before reading or locking anything unless the call starts or closes a child. The `agent-hook-runtime` scenario "Plain read with the rules handler installed" still holds, since a `Read` is kind `read`.
- No change to the telemetry wire contract (`contracts/harness-events/`) or `package.json` dependencies.
- Out of scope: T3 `delegate_task` and other MCP delegation; the verify gate's turn-end block for read-only sessions (#149).
