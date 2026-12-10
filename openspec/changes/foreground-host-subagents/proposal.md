## Why

In a conductor run the task thread starts its implementer, reviewer and fixer subagents in the background, so T3 shows nothing of their work until each one ends. Hand-started sessions run them in the foreground and the owner can follow them. Since #154 the Waiting rule tells a task thread to end its turn while a subagent runs, which only a background subagent allows, and Claude Code's `Agent` tool runs in the background unless told otherwise. A foreground subagent also stops the polling #154 fixed, because the turn waits on the call.

## What Changes

**Waiting rule in `task-run` and the conductor rule text**
- From: end the turn to wait for a subagent, a background command on Claude Code, or a pull request T3 watches; the stop hook does not hold a turn while host subagents run.
- To: on Claude Code, start host subagents in the foreground (`Agent` with `run_in_background: false`), so the turn waits on the call and T3 shows the work; end the turn to wait for a subagent still running after its call (OpenCode, a Claude Code `SendMessage` continuation, or one started in the background before the update), a background command on Claude Code or a pull request T3 watches; the stop-hook sentence stays; never poll.
- Reason: the owner must see subagent work in conductor task threads.
- Impact: non-breaking for the conductor; task threads change how they start subagents.

**Background subagent denied in a conductor run** (new)
- The hooked-rules handler denies, at `tool.before`, a Claude Code in-session subagent call (`Agent` or `Task`, not isolated in a worktree or remotely, search agents included) of the main agent that does not pass `run_in_background: false`, while the checkout has a conductor run mark not owned by another session and the config's `stops` lists `conductor-phase-open`. A missing or stale owner record is no owner, so any main agent in the checkout is then denied; the foreground retry gets no deny from this check (the writable-child guard still decides it). The owner claim is best effort: a session claiming the run first, or a thread resumed under a new session id, escapes the deny until no foreign owner record matches the mark; accepted. The deny text says to retry the same call with `run_in_background: false`. Before a deny is returned, the guard's existing best-effort completion update runs for the call's ids; any failure reading the mark means the foreground check returns no deny.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `task-run-thread`: the Waiting requirement says to start host subagents on Claude Code in the foreground; the waits that end the turn are a subagent still running after its call, a background command on Claude Code and a watched pull request.
- `hooked-rules-delivery`: the conductor rule text says the same; new requirements deny a background Claude Code subagent call in a conductor run.
- `writable-child-guard`: "Denial of a second child" and its recording requirement, and "Closing open children: host reports", are scoped to calls that pass the foreground check, and say where completion ids are applied on a foreground deny.

## Impact

- `skills/task-run/SKILL.md` (Waiting), `.agents/hooked-rules/repo-conductor-run.md`, its example copy in `skills/agent-harness-hooked-rules/SKILL.md`, which also documents the new deny and qualifies its search sentence; `skills/agent-harness-hook-runtime/SKILL.md` (its background-subagent note).
- `src/hooked-rules/` (handler `tool.before`, a new small module and its tests); `tests/integrations/hooked-rules/foreground.test.mts` (the deny through the installed Claude Code entry in a linked worktree); `skills/agent-harness-hooked-rules/references/writable-child-guard.md`; `src/hooked-rules/tool.json` version bump; rebuilt `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/` through `pnpm run harness:update`.
- `tests/integrations/hooked-rules/delivery.test.mts`, which pins the rule text and the Waiting rule's key phrases.
- No harness event contract change: the deny uses the existing `tool.before` result and the `tool.input` the host already sends.
