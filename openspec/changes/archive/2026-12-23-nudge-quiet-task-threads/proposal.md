## Why

A task thread that ends its turn in the middle of a phase sits idle until the owner reads it. The conductor sees such a thread as `quiet` and only tells the owner after 60 minutes, because it cannot tell "stopped halfway" from "asked something in plain text". The run mark in the thread's worktree already records that difference, but the conductor does not read it. Issue #226 asks for one nudge back to work, as River Pilot does.

## What Changes

**A quiet thread with open work**
- From: a thread that ended its turn with nothing visible to wait for gets no message; the owner gets one notice after 60 minutes.
- To: when the run mark in its worktree holds no hand-off, or the worktree has an unfinished merge, the thread gets one "continue" message that names the open work, and the owner a notice only when that did not help. A recorded wait is never nudged.
- Reason: the thread can go on by itself.
- Impact: non-breaking; at most one message per kind of open work and commit of the worktree.

**Who reads the run mark**
- From: only the stop hook in the thread's own session.
- To: the tick reads it too. Only `task-run` writes it, as before.
- Impact: non-breaking; the mark's format is unchanged.

**Delay before a message**
- From: fixed 60 minutes for a pull request that needs its agent.
- To: the board setting `nudgeMinutes`, optional, default 30, from 1 to 1440, for that row and the new one.
- Impact: existing boards get these messages without an edit at the first pass about 30 minutes after a tick found the state, instead of 60. An earlier release takes the key for an unknown one, so it is removed before a rollback.

**Recording a wait**
- From: a thread the owner stopped, or whose pull request was closed, records nothing; the stop hook tells a waiting agent only to say so and end the turn.
- To: each of them records the hand-off `waiting`, and the stop hook's text asks for it.
- Impact: non-breaking; a turn that was interrupted cannot record anything and is never nudged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `conductor-tick`: the row `open` in "Thread table", its facts, its state and the times of "Thread table: once per state".
- `conductor-workflow`: `nudgeMinutes` among the keys of "Board registration".
- `conductor-rules`: the range of `nudgeMinutes` in "Settings and board preflight: invalid settings block".
- `board-onboarding`: `nudgeMinutes` in "Settings block in the board readme".
- `conductor-phase-stop`: the stop line and the rule ask a waiting agent to record `waiting` ("Conductor stop text", "Conductor rule text: waiting").
- `task-run-thread`: the tick reads the mark ("Hand-offs for the stop hook"), and a stopped thread records `waiting` ("The owner's messages are work").

## Impact

- Code: `modules/execution/src/conductor/lib/` (`open-work.mts` new; `thread-facts`, `thread-table`, `states`, `threads`, `settings`, `conductor.types`) with their unit tests and `tests/support/conductor/fake-driver.mts`.
- Skills: `project-conductor` (`SKILL.md`, `references/onboarding-github.md`) `task-run` (`SKILL.md`, `references/run-mark.md`, `references/care-github.md`) and `agent-harness-conductor-guards` (`SKILL.md`).
- Harness tool `conductor-guards`: the stop line in `plugin.mts`, the shipped rule `rules/conductor-run.md` and a version bump. No dependency. The conductor itself has no `tool.json`. After the release the owner installs the conductor again and updates the skills.
