## Context

The change rewrites text in four skills of `modules/planning`. The decisions, with the cause of each defect and its rewrite, are in `brainstorm.md` under "Design Summary" and "Decided without you". Design is inline: this file names the constraints and the few choices that span skills.

## Goals / Non-Goals

**Goals:**
- Each of the six defects is removed where its cause is written, and the four skills agree with each other afterwards.
- A board published by the earlier version, outlines included, still runs.

**Non-Goals:**
- No change to `contracts/board-tasks/contract.json`, the conductor or `scripts/project-ready.mts`.
- No rename of the terms "plan item" and "planning item", or of the `Close`, `Planning` and `Outline` phases.
- No rewrite of RFCs or boards that already exist.

## Decisions

- **One definition of a task, in one place.** `milestone-breakdown/references/task-sizing.md` holds it; SKILL.md, the template and `feature-rfc`'s milestone rules refer to it and do not restate a size.
- **One statement of what the RFC fixes.** `feature-rfc` SKILL.md states it as a ground rule; `references/after-acceptance.md` states what implementation may change and where it is recorded; the breakdown skills and the task template point to that rule in their own words and keep one stop: a change of direction.
- **`rfc-breakdown` keeps two modes.** "Break down" writes a plan and a planning item per milestone. "Continue" runs one planning item. The name Continue stays because the unattended texts and the conductor's item instruction refer to it.
- **`task-publishing` gets the operation "Publish a breakdown".** It publishes a milestone's tasks under the plan item, writes the full plan into the plan item and closes the planning item last. The outline steps move to `references/replace-outlines.md` under their old name, "Replace outlines", so the outline run of an older board and its spec requirement stay as they are.
- **Status is set by one rule in `task-publishing`**, and the board-automation question and the refresh go, since nothing depends on Backlog any more. In unattended mode a run still sets Status only on the items it creates. An existing item in Backlog with an open blocker is left alone in every mode, so a board with the sync automation of `board-ready-sync` is not flipped back and forth.
- **Constraints that apply:** the conventions in `AGENTS.md`; no planning file names a runner; `tests/support/board-tasks.mts` requires a key line, no run line and the "Ready to start when" label in the planning item template and the task list template, the three `skill.*` lines and `conductor-questions.md` in `task-publishing/SKILL.md`, and the Phase and Status options in `github-project.md`.

## Risks / Trade-offs

- [Larger tasks fail more expensively] → the task's "If it does not fit" rule still ships the coherent part and hands back the rest, and a task returns to the breakdown after two failed attempts.
- [A looser RFC lets a real change of direction pass as "detail"] → the skills give one test (would the person who approved the RFC say this is not what they approved) and require every adjustment to be reported where it is made.
- [Ready on a blocked item starts early on a runner that ignores blockers] → the skill states that Ready relies on the runner reading blocker links, and names the two cases held in Backlog.
- [A blocker closed as "not planned" releases the items it blocked on a board without the sync automation] → the task's own "Start" section stops a session whose dependency is not done, and every run by hand of `task-publishing` sets such an item back to Backlog and reports it.
- [Texts of older boards name outlines] → `task-publishing` keeps "Replace outlines" and the outline run.

## Migration Plan

None. The skills are text; a release publishes them.

## Open Questions

None.
