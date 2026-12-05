## Why

The verify gate blocks every failing turn end, including that of an agent that changed nothing. In
#108's run, a read-only re-reviewer subagent was blocked four times on lint errors in files another
task was still writing, and a root session that only reviews (a `claude -p` reviewer) is blocked the
same way. Such an agent cannot fix what it did not break: the block wastes its turns and pushes it to
edit files outside its role. Issue #149.

## What Changes

**Turn-end block**
- From: every failing turn end is blocked, the root agent's and each subagent's (except the root while
  its subagents run).
- To: a failing turn end is blocked only for an agent that edited files in this worktree; for the root,
  when the root or any of its subagents edited. An agent with no edits still runs the check, and a
  failure becomes a notice that charges no block, delivered like today's background notice.
- Reason: the agent that changed the tree answers for it; a read-only agent does not.
- Impact: non-breaking. Agents that edit keep today's blocks. A read-only agent is no longer blocked by failures it did not cause, as long as no other agent writes during one of its shell calls. A write that lands inside such a call marks the read-only agent too, so it fails toward a block. Parallel writers are kept out by #148.

**Edit tracking**
- The gate records, per agent, whether it edited. An edit is an edit-kind tool call that reports a
  repo file, or a shell call during which the worktree changed. The worktree change is measured by a
  HEAD, `git status` and `lstat` fingerprint taken before and after the call, only until the agent's first
  edit. A fingerprint error counts as an edit. A shell call that never reaches `tool.after` (interrupted, or denied by a hook) is settled at the agent's turn end: it counts only if the worktree changed.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `verify-gate-triggers`: "Every turn end runs the gate" blocks only an agent that edited, and gives
  the others a notice. Four new requirements: "Edits of an agent", "Shell call fingerprint",
  "Turn-end block only for an editing agent" and "Interrupted shell call". Modified "Stale text of a
  failing turn end" (the new notice has no `stale`) and "Block ledger shared across worktrees" (markers
  stay per checkout). Adds the scenario "Read-only session is not blocked".
- `verify-run-events`: the read-only notice is listed among the turn ends whose record carries no
  `block_n` or `block_limit`.

## Impact

- Code: `src/verify-gate/handler.mts`, with edit tracking in a new module under `src/verify-gate/lib/`
  and its unit tests. `src/verify-gate/tool.json` gets a version bump, and the installed copy
  (`skills/agent-harness-verify-gate/assets/`, `.agents/harness/`) is rebuilt by
  `pnpm run harness:update`.
- Docs: the Turn end section of `skills/agent-harness-verify-gate/SKILL.md`.
- Cost: up to two `git status` calls per shell call, until the agent's first edit.
- No new dependency, config key or migration. The harness event contract is unchanged.
