# Apply Receipt

**Change**: `report-unknown-tool-calls`
**Iteration**: `1`
**Executor**: `executing-plans`

---

## Workspace

- **Worktree**: `/home/dev/.t3/worktrees/agentic-development-skills/feat-262-hook-runtime-k-77950ca46318a5b5`
- **Branch**: `feat/262-hook-runtime-keep-a-started-tool-call-ac`
- **Session checkout**: `/home/dev/.t3/worktrees/agentic-development-skills/feat-262-hook-runtime-k-77950ca46318a5b5`
- **Session branch**: `feat/262-hook-runtime-keep-a-started-tool-call-ac`

---

## Commits

- **Range**: `6b8596f1..6f3212f6`
- **Count**: `21`

---

## Tasks

- **Completed**: `10 of 10` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Review

Whole-branch review: 2 rounds with claudeAgent/claude-opus-5-6#medium; round 2 at 6f3212f6 has 0 critical, 0 high, 0 low.
Round 1 found 1 high (calls made from outside the session's repository were not recorded), fixed in 6f3212f6.

Minors left open:

- Session ids that clean to the same name share a call folder (`session-folder.mts`).
- A corrupted record with an out-of-range time breaks that session's start (`started-calls.mts`, `unknown-calls.mts`).
- Input over 4000 raw characters can lose text without a mark (`started-calls.mts`).
- On OpenCode, `state.calls` keeps entries of calls closed by a turn end (`opencode-calls.mts`).
- A missing comma in the telemetry `SKILL.md` paragraph about the reference files.
- A call delegated to a worktree with an older runtime copy is not recorded.

## Real hosts (task 4.2, run 2027-01-01 in a scratch repository with a local receiver)

- **Claude Code 2.1.358**, killed with SIGKILL during a running shell command: a record was left; the resumed session got no runtime notice (the host says itself that the outcome is unknown), the record was removed and one `harness.unknown_call` with `reported_by` `host` arrived. A SIGTERM run gave the host's "cut off" text and the same event.
- **OpenCode 2.6.7**, server killed during a running shell command: the resumed agent quoted the runtime's notice with the command and "outcome is unknown", beside the host's `Tool execution interrupted: shell`; the record was removed and the event had `reported_by` `runtime`.
- **Codex CLI** is not installed here: checked on the built entry with recorded payloads.

---

## Next step

Produce verify.md per `openspec instructions verify --change report-unknown-tool-calls`.
