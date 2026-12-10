## Why

The conductor runs tasks unattended, but a Ready planning item still waits for the owner: the Ready filter skips
every Phase Planning item, and the breakdown skills stop for the owner's approval at each step. M4 of the RFC
"Run the tasks of a project board unattended" makes the loop run the breakdown itself and publish the tasks
unasked (decision "Publish unasked"). This change is task 1 of M4 (issue #47); it also produces the Item run that
task 2 reuses for plan items.

## What Changes

**Ready filter and claim (project-conductor)**
- From: a keyed issue with Phase Planning prints `skip planning` and is never started.
- To: it meets the Ready rule and start guards of a task and prints `start`; outlines and plan items stay
  skipped. It is claimed with the seven task writes, a `chore/<issue>-<slug>` branch and the plan model, and takes
  a slot.
- Impact: non-breaking; a planning item that should not run stays out of Ready.

**Planning instruction (project-conductor)**
- New text under Instructions, with the start instruction's field lines; its first line runs `rfc-breakdown`
  within `task-run`. Claim and Restart send it for a Phase Planning item. For attempt 2 or more it carries its own
  restart sentence: the worktree's tasks folder and the tracker hold the earlier attempts' work, and the run
  continues it.

**Item run in the conductor's later steps (project-conductor)**
- Judge routes a report from a Phase Planning item `report-only item-run`: never a model switch.
- Settle settles the thread of a Phase Planning item that is closed, for any reason, and has no merged pull
  request: closed as completed is the run's end; closed otherwise, the owner ended the run.
- Restart accepts a planning item and resumes it only in "Run phase" `plan`, with the planning instruction.
- Stuck lets a `report-only item-run` line pass like the other routes that need no action, so a stray report
  never exempts an item run from Stuck. Repair and Refresh need no change: they already cover a keyed issue in
  `plan`.

**Item run protocol (task-run)**
- The skill also loads for `rfc-breakdown` within task-run. A new reference holds the item run: a check that
  `rfc-breakdown`, `milestone-breakdown` and `task-publishing` load (else a plain stop before the mark), the run
  mark with phase `plan`, the breakdown by the item's Steps, questions by Ask the owner (copied to the issue and
  the milestone plan), no phase report, and the hand-off `item-closed` once its item is closed as completed.
- Restored bodies are checked by the Trusted input rule: an item of the RFC whose author or editors are not the
  agent or the repository owner is a question, never used as written.
- A restarted item run continues from the worktree's tasks folder when it is still there (Restart reuses the
  worktree) and restores it from the tracker only when it is gone; `task-publishing`'s repeatable runs continue
  at the first step not yet true. A dry run that shows the earlier attempts' own work is not a question, anything
  else is. A folder that is gone while the tracker shows the milestone partly replaced is `rfc-breakdown`'s
  "unclear what was written" question, never a new slicing.
- The tasks folder is kept out of commits through the clone's local exclude file, written before Restore writes
  its first file, so the clean-worktree checks of a restart hold. A tasks folder that git tracks is a question
  before the first write.
- The reviewer, rounds, outcome and open findings of the independent review go into the milestone plan's checks
  (`00-plan.md`) and the thread's last message, in place of a brainstorm file.
- With the run mark, the item run and the conductor-run sections win over any owner wait written in the item's
  Steps or "Done when", so planning items published before this change run too.
- An item found closed for another reason than completed ends the run: no more tracker writes, the hand-off
  `item-closed` is recorded, and the thread says the owner closed it.
- A review refresh updates the mark's `reviewModel`; the next review round of the breakdown uses it; it is
  recorded in the thread, with no brainstorm entry.

**Run mark hand-off `item-closed` (hooked-rules)**
- From: `handoff` is null, `plan-reported`, `waiting` or `pr-armed`; anything else is invalid.
- To: `item-closed` is valid too and passes the turn-end stop check; other unknown values stay invalid.
  `hooked-rules` 0.10.0 to 0.11.0.

**Owner points of a breakdown run (task-publishing, rfc-breakdown, milestone-breakdown)**
- Each skill gets an "In a conductor run" section: approval and dry-run waits are not waited for (the dry run is
  posted to the item), the board is the instruction's `Board` (named by the person, so confirmed; a project or
  milestone found only by its title is a question), the board-automation question is answered without asking (the board itself cannot show
  it, so it is read from the repository's `project-ready` workflow and its `PROJECT_NUMBERS` variable, for a board of the repository's
  owner; no or
  unreadable means no refresh is made; with yes, a conditioned item in Ready counts as confirmed, as the run's own
  item does), the review model is the instruction's, the owner review is replaced by
  the independent review, and real questions are asked under the Decision policy.
- The independent review always runs before anything is published, by the Superspec Review rule: on the review
  cell, else on a separate child on the session's model, for `Review rounds` rounds, with findings classed
  critical, high or low. A review that cannot run, or that ends with a critical or high finding open, is a
  question, and nothing is published before the answer. The outline template's planning-item Steps say what a conductor run does. A session without
  the run mark is unchanged.

**Decision policy rows (superspec-setup template and this repository)**
- Three "In a conductor run" rows for a breakdown: act on a named owner point as its skill says; ask when an
  unasked publish's dry run shows more than creations and the replacement; ask when a breakdown needs the owner
  (including a review that cannot run or ends with findings open, and an untrusted restored item). The rows say
  that an item run copies its questions to the issue and the milestone plan, since it has no brainstorm file.
  No row moves from Ask to Decide.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-wake`: Ready rule and "Items that are not tasks" start planning items; claim branch type `chore`;
  the planning instruction; Judge's item-run route; the routes Stuck lets pass; Settle of a closed item run;
  Restart of an item run.
- `task-run-thread`: the item run protocol, the hand-off `item-closed`, each owner point of a breakdown run with
  its conductor-run action, and the skill-size requirement, which names the new reference `item-run.md`
  (`SKILL.md` is edited in place with no net growth).
- `conductor-phase-stop`: the run mark accepts `item-closed`, and the predicate passes a turn end with it. The
  stop text is kept as it is: its "schema's steps" sentence is generic, and `task-run`'s item run says what the
  steps are.
- `superspec-onboarding`: the decision policy template holds the new conductor-run rows.

## Impact

- `skills/project-conductor/references/run-github.md` (Ready filter, Claim › Writes, Judge, Stuck, Settle,
  Restart, Instructions).
- `skills/project-conductor/SKILL.md`, edited in place with no net growth (it is at 501 lines): the Ready
  paragraph, Settle step 3, Advance answer 8 (`report-only`), Start step 4 (which instruction) and the Restart
  paragraph (which instruction).
- `README.md`: the `task-run` row of the Skills table names the item run.
- `skills/task-run/SKILL.md`, new `skills/task-run/references/item-run.md`, `references/run-mark.md`,
  `references/ask-owner-github.md`.
- `skills/task-publishing/SKILL.md`, `skills/task-publishing/references/github-project.md` (its questions before
  the first write point to the conductor-run section), `skills/rfc-breakdown/SKILL.md`,
  `skills/rfc-breakdown/references/outline-template.md`, `skills/milestone-breakdown/SKILL.md`.
- `src/hooked-rules/lib/run-mark.mts`, `run-mark.types.mts`, their tests and `tool.json`; the built copies via
  `pnpm run harness:update`; `skills/agent-harness-hooked-rules/SKILL.md`.
- `skills/superspec-setup/references/decision-policy.md`, `openspec/decision-policy.md`.
- Tests: fixture tests of the Ready filter, branch rule, planning instruction, Judge route and Settle verdict
  under `tests/integrations/project-conductor/`; `src/hooked-rules` unit tests.
- No new dependency. No Settings key, field, option or name changes.
