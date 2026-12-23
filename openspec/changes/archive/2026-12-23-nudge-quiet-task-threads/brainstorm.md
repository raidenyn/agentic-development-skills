## Design Summary

The input is issue #226, written by hand: it has no Start section and no task file format, and it leaves three points "To decide". The owner answered two of them in the task thread; the rest is decided below.

A tick already judges every idle task thread by one row of the "Thread table" (`conductor-tick`). Failed checks, conflicts, unanswered comments, an uncovered head and a failed turn already get one "continue" message. The gap is the row `quiet`: a thread that ended its turn in the middle of a phase gets no message, only a notice to the owner after 60 minutes, because it may have asked something in plain text.

- A new row `open`, just before `quiet`: the thread would be quiet, and its worktree shows open work. It gets one "continue" message, then one notice.
- Open work is read from the thread's own worktree: the run mark holds no hand-off, or git has an unfinished merge there. A mark that says `waiting` is an explicit wait and is never nudged; it keeps today's notice.
- A new optional board setting `nudgeMinutes` (default 30, 1 to 1440) is the idle time before the message of `open` and `needs`, and before the notice that follows it. The notice of `quiet` keeps its 60 minutes.
- A thread the owner stopped records `waiting`, so it is not nudged, and a turn that was interrupted is no open work.
- The stop hook's text and rule tell a waiting agent to record `waiting`; today they only tell it to say so and end the turn.

## Outcome

Outcome: ready
Authority: the owner's two answers of 2026-12-23 in the task thread (Key Decisions); the other choices by `openspec/decision-policy.md`, row "An open design choice that adds no dependency".
Assumptions:
- T3's command line shows no plan state and no pull request watch — `t3 thread show --json` and `t3 thread list --json` of this thread on T3 0.1.17, 2026-12-23: neither has a plan field; `pendingRequestCount`, `pendingBackgroundTasks` and `worktreePath` are there.
- The tick can read the mark and the merge state of a linked worktree from outside the thread — `git -C <worktree> rev-parse --absolute-git-dir HEAD` prints the worktree's own git folder and its commit; `git -C <worktree> rev-parse --quiet --verify MERGE_HEAD` exits 0 during a conflicted merge, 1 without one, and 128 for a missing folder. Tried in a scratch repository, 2026-12-23. The tick runs on the server that owns the worktrees and already has `deps.git` and `deps.readFile`.
- A turn that ends with no hand-off is unfinished work, not a normal end — `task-run` sets `handoff` just before it ends a turn, and the stop hook (`conductor-phase-stop`) blocks the first turn end of a phase without one.
- A thread that asked in plain text is recognisable — `task-run-thread`, "Hand-offs for the stop hook": it records `waiting` with the question. A question asked with the question tool makes the thread `busy`.
Constraints: `AGENTS.md` (complexity 15 and 80 lines per function, no wall clock in tests, unit tests start no program); `modules/execution/AGENTS.md` (the conductor has no `tool.json` and gets no version bump, `conductor-guards` has one and gets it once per pull request); `task-run/SKILL.md` stays within 85 lines (`task-run-thread`).

## Approach and alternatives

- **Chosen: read the run mark and the merge state.** The mark is the only place that tells "ended in the middle" from "waits for the owner".
- **Worktree and branch only** (unticked tasks in `tasks.md`, or an unfinished merge): could message a thread that asked the owner in plain text, and misses a planning thread that has no `tasks.md` yet. Offered to the owner, not chosen.
- **Notice only, with a configurable delay**: drops most of the issue. Offered to the owner, not chosen.
- **A timer run per idle turn, as River Pilot arms one:** a second mechanism beside the tick with its own cancel handling. The tick recomputes the state each time, so there is nothing to arm or to clear. Not offered: same outcome for the owner, only the delay differs.

## Key Decisions

- 2026-12-23, owner, on how the conductor decides that a quiet thread has open work: "Read the run mark (Recommended)". The option said: the tick reads the run mark and the merge state in the thread's worktree; no hand-off recorded, or an unfinished merge, gives one "continue" message, then a notice; a recorded wait is never nudged and keeps today's notice. This replaces the 2026-12-22 decision that the conductor does not read the mark.
- 2026-12-23, owner, on the delay: "Default 30 minutes (Recommended)". The option said: an optional setting `nudgeMinutes`, which also replaces the fixed 60 minutes for a pull request that needs its agent; existing boards get messages sooner without an edit.

## Work decisions

Design: inline — the specs fix the facts, the order of the rows, the state key and the times, so two implementers cannot diverge in a way that matters.
Planning: detailed — `openspec/decision-policy.md` has no "Planning depth of a change" row.
Execution: direct — the tasks share `conductor.types.mts` and `threads.mts`, so the write scopes are not disjoint.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — one new row and one setting; no intermediate decision carries much later work.
- Reversible: holds — no requirement is removed or renamed, and nothing is migrated; the new setting is optional.
- No staged review required: holds — the policy marks none of the planned work Ask or Stop once the owner's two answers are given, and the owner asked for no staged review.

Re-check: holds
Re-check: holds (apply)
Batched review: 2 rounds, clean

## Decided without you

- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Review mode: batch, by the criteria.
- Re-check: holds (apply)
- Batched review: 2 rounds, clean
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Pending checks are not open work: nothing is left for the agent to do. When they finish, the pull request merges or becomes `needs`. River Pilot nudges for them.
- "Any wake clears the nudge" needs no code: a turn moves the thread's last activity, and the wait counts from it.
- "The next idle re-arms it" is bounded by progress: the state holds the kind of open work and the worktree's commit, so each new commit allows one more message, and a thread that ends its turn again without a commit gets the owner's notice instead. River Pilot allows three nudges per request.
- An interrupted or stopped turn is no open work: the agent had no chance to record a wait, and T3 does not say who stopped it. The owner gets today's notice.
- `nudgeMinutes` counts with a slack of 5 minutes, at most half of it, like the board's pace. Without it a pass that judges the item seconds early would double the delay.
- The stop line and the rule `conductor-run` change (contract `conductor-phase-stop`, additive: one more thing to record), with a version bump of `conductor-guards`. The installed copy in `.agents/harness/` changes only with a later release pin.
- A missing, damaged or foreign mark, or a worktree that cannot be read, is no open work: the thread stays `quiet` and the owner gets today's notice.
- #175 stays open. Its lost watch is covered by the row `needs`, which this change makes faster; whether that is enough for its criteria is for that issue. Nothing here depends on it.
- #120 is about another tool's stop line and is not touched.
- Onboarding knows `nudgeMinutes` and keeps it, and does not add it on its own, like `model.switch`.

## Open Questions

None.

## Questions to the owner

### 2026-12-23: Open work of a quiet thread

How should the conductor decide that a quiet task thread still has open work? Options: read the run mark (recommended); worktree and branch only; keep the notice only.

Answer: "Read the run mark (Recommended)".

### 2026-12-23: Nudge delay

How long should a thread be idle before the message? Options: default 30 minutes (recommended); 60; 10.

Answer: "Default 30 minutes (Recommended)".
