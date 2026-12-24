## Design Summary

The owner listed six defects of the planning skills (`feature-rfc`, `rfc-breakdown`, `milestone-breakdown`, `task-publishing`) and asked that each be fixed at its cause in the text, not by one more clause. Each defect below names the text that causes it and the rewrite.

### 1. Pull requests are too granular

**Cause.** `milestone-breakdown` defines the unit as the smallest thing that can stand alone: "exactly one behavior", a title that "needs 'and'" is split, 2 to 5 acceptance criteria, "more than one kind of test approach" is too big. The ordering list (spike, refactor, thinnest path, contract producers, slices, closing task) reads as a minimum set of separate tasks, and enabling work is its own task. The reason given for the bound is a person's review ("a person has to understand and accept the change", "each task costs a review", "2 to 3 tasks in flight per reviewer"), which no longer holds: agents write and review the changes. `feature-rfc` anchors the same way with "Milestone size: about 3 to 6 PRs".

**Rewrite.** A task is a logically complete part of the milestone that can be tested as a whole: a capability someone can use end to end, with the contract, migration, refactor and tests it needs. The breakdown starts from the milestone as one task and splits only at a seam where both sides are complete and testable on their own and the split buys something named: an order that unblocks other work, parallel work in separate areas, a risky step isolated so it can be verified or rolled back alone. The criteria cap, the tasks-per-milestone cap and the "one behavior" tests go. Enabling work lives in the first task that uses it unless several parallel tasks consume it. A closing task exists only when something is left that no task could prove. The RFC's milestone size setting drops to a few PRs.

### 2. `rfc-breakdown` writes subtasks that are thrown away

**Cause.** The "Two depths" principle: every milestone that cannot start gets outline tasks, which the later breakdown replaces through a replacement table. The outlines carry cross-milestone blockers that the planning item already carries.

**Rewrite.** `rfc-breakdown` writes, for every milestone, the milestone's plan and one planning item under it, and nothing else. It does not slice any milestone, the first included. Running a planning item (the Continue mode) breaks its milestone down with `milestone-breakdown`, publishes the tasks under the plan item and closes the planning item. Order between milestones is the planning item's blocker on the plan items of the milestones before it. Work moved into a milestone that has no tasks yet is named, with the receiving milestone, in the plan that moves it, and the receiving milestone's breakdown reads the other plans.

Boards published by the earlier version still hold outlines. The `outline` kind stays in the board contract and in the conductor; `task-publishing` keeps the steps that retire an outline, in a reference file, for those boards only.

### 3. The milestone's parent item has an unclear name

**Cause.** The plan item is titled `Plan: <milestone name>`, which names the document it holds, not what closing it means. It reads like the planning item ("Break down … into tasks").

**Rewrite.** The pair is `Plan milestone: <name>` (closed when the milestone's tasks are published) and `Complete milestone: <name>` (the parent of the tasks; closed when the milestone is checked against the RFC and done, which unblocks the next milestone). Titles of items already published are left as they are.

### 4. Published items are not Ready

**Cause.** `task-publishing` computes Status from the blockers (Ready only when every blocker is closed) and then "does not move Status on its own", so a board without the sync automation never releases a blocked item, and an unattended run only names it. The conductor already reads the blocker links itself (`modules/execution/src/conductor/lib/ready.mts` skips a Ready item with an open blocker), so Backlog repeats what the links say.

**Rewrite.** Status says whether an item is released, and the blocker links say when it can start. Every item is set Ready as the last write of a publish, after its links are written and read back. Two exceptions stay in Backlog, because Ready would start them wrongly: an item whose "Ready to start when" names a condition the person has not confirmed (the conductor takes Ready as that confirmation), and an item with a blocker that was closed without being completed.

### 5. Spikes are postponed into tasks

**Cause.** `feature-rfc` step 3 allows only inline spikes before the direction is agreed and turns a bigger one into "a separate task"; a non-blocking open question becomes "an assumption the accepted RFC rests on" with the milestone that checks it; the first milestone is "shaped to test the riskiest assumption". `milestone-breakdown` makes a bigger question "the first task" and puts "a spike" first in its order.

**Rewrite.** Unknowns are resolved before the design is written. In `feature-rfc`, the step lists every unknown a decision rests on and spikes each one in place, in the session or in a separate session started at once, before the direction check. In `milestone-breakdown`, a question only an experiment can answer is answered during the breakdown. A spike that would be huge is not turned into a task: the agent stops and works out with the person what to do (narrow the question, pick a design that does not depend on the answer, cut that part, run the experiment as its own piece of work first, or carry it as a named risk). An open question remains only for what cannot be known before the feature exists.

### 6. RFCs and decision records harden detail

**Cause.** `feature-rfc` tells the author to "settle shared contracts here" with a shape of "operations, fields, types, invariants and error cases" and a stability of `frozen` or `provisional`; the after-acceptance text says "There are no amendments" and sends every deviation to a follow-up RFC; decision records "may never contradict … a frozen contract". The breakdown skills enforce it: "Frozen contracts are untouched", "the whole shape", "behavior the RFC does not describe is needed" is a stop, and every moved entry or added ordering needs a follow-up RFC. Conditions and checks are written as gates ("the milestone does not close while it is unchecked").

**Rewrite.** An RFC fixes direction: the problem, the approach, the boundaries, each milestone's outcome, what each shared contract is for and what its consumers rely on, and the hard-to-reverse choices. Shapes are illustrations. Stability levels go. The skills state what implementation may do without a new RFC (extend or adjust a contract while its consumers still get what they rely on, choose differently where the RFC only illustrated, move detail between milestones while both outcomes hold) and where that is recorded (the plan, the pull request, a decision record when durable). A follow-up RFC is for a change of direction only: a reversed decision, a changed goal or milestone outcome, a moved boundary, a different hard-to-reverse step, a contract that no longer gives its consumers what they rely on. A gate is written only when the person asks for it as a hard requirement.

## Outcome

Outcome: ready
Authority: the owner's request of 2026-12-24, recorded under Key Decisions; items it leaves open are decided by `openspec/decision-policy.md` ("An open design choice …", "wording no document fixes") and listed under "Decided without you".
Assumptions:
- The conductor starts a Ready item only when no blocker is open, so setting blocked items Ready is safe — `notReadyReason` in `modules/execution/src/conductor/lib/ready.mts` returns `blocker-open` before it reads Status.
- The conductor takes Ready on a conditioned item as the confirmation — same function: a start condition holds an item only while its Status is Backlog.
- The board sync script does not fight the new rule — `openspec/specs/board-ready-sync/spec.md`: it moves a Ready item with an open blocker to Backlog and back to Ready when the blockers complete, so the item is released either way.
- Nothing outside the planning skills reads the outline files, the replacement table or the plan item's title — search of `modules/execution`, `contracts/` and `tests/`: only `tests/support/board-tasks.mts` and `tests/unit/board-tasks.test.mts` name `outline-template.md`, and `openspec/specs/conductor-rules/spec.md` uses a "Plan: …" title as an example value only.
- The board contract needs no change — `contracts/board-tasks/contract.json` lists kinds, markers, Status names and the unattended section; none of them changes.
Constraints: skill conventions in `AGENTS.md` (description starts "Use when", SKILL.md under about 500 lines); "No planning skill names a runner" (`modules/planning/tests/integration/unattended.test.mts`); the board contract checks in `tests/support/board-tasks.mts`; specs `milestone-task-sizing`, `unattended-breakdown-runs` and `board-task-contract`; a contract logic change is a Stop in the decision policy, so the contract and the conductor are left as they are.

## Approach and alternatives

Rewrite the four skills and their references in place, and change the two specs that state the old behaviour (`milestone-task-sizing`, `unattended-breakdown-runs`). No tool source, contract or conductor change.

One trade-off was material: removing the `outline` kind from the board contract and the conductor as well. It would delete more text, but it changes a contract's logic and breaks boards that still hold outlines, which the decision policy makes a Stop. Rejected: the planning skills stop producing outlines, and the kind stays readable.

## Key Decisions

- Owner, 2026-12-24: "RFC tends to break each milestones to too granular PRs. Any changes currently created and reviewed by agents, so they could be bigger. I would pay more attention on the logical complitness in each PR and the logical testability rather then size of the PRs."
- Owner, 2026-12-24: "Rfc breakdown should create only the milestone plan tasks and 1 subtask to make the milestone breakdown."
- Owner, 2026-12-24: "name of the milestone parent task should be more related to milestone name. Something like "Complete <milestone name>". Suggest better naming. It should be obvious what happens when we close the tasks."
- Owner, 2026-12-24: "After all tasks creation and set up dependencies and blockers, put all of them to Ready status. Executor should be able to pick them up just after that in the right order."
- Owner, 2026-12-24: "Spikes before design, not as the first tasks. Don't postpone any unknown clarification to tasks, do spikes in place where it's possible. If the spike is going to be huge, brainstorm with user what to do."
- Owner, 2026-12-24: "The documents should formulate directions and design, not each detail. Most common cases for now are strict gates and detailed contracts. Nessesary extension or amedments what not change the direction or high level design should be acceptable without rewriting RFC."
- Owner, 2026-12-24, on the method: "For each of the item is not enough to add one more clause to describe the fix, but we need to analyze the current text, find the reason why it happens and rephrase it in better way."

## Work decisions

Design: inline — the decisions above fix what each skill says; the remaining choices are wording.
Planning: detailed — no tasks-only opt-in row in `openspec/decision-policy.md`.
Execution: direct — the edits share one vocabulary across four skills and must agree with each other, so a split would not pass the delegation test.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the artifacts restate the decisions above; a wording mistake in one does not invalidate the others.
- Reversible: holds — requirements are modified, none removed or renamed; no data, config or install migration.
- No staged review required: holds — no planned work falls under an Ask or Stop row; the contract is not changed.
Re-check: holds
Batched review: 3 rounds, clean

## Decided without you

- Review mode: batch, by the criteria.
- Re-check: holds
- Batched review: 3 rounds, clean
- Reviewer: openai/gpt-6.3-astra for the review of the finished work (owner instruction: "When you done, review with Astra. Max 8 times.")
- Review cap: 8 for the review of the finished work (owner instruction: "When you done, review with Astra. Max 8 times.")
- `rfc-breakdown` slices no milestone, the first included: the first milestone gets a plan and a planning item like the others, and that item is Ready at once. The owner's sentence names no exception.
- The planning skills stop writing outlines; the `outline` kind stays in the board contract and the conductor for boards published earlier.
- Titles: `Plan milestone: <name>` for the planning item and `Complete milestone: <name>` for the plan item.
- Two items are not set Ready on publish: one with an unconfirmed start condition, and one with a blocker closed without being completed.
- The Spike phase stays as a label for a spike the person chose to run as a task after the talk the skills now require.
- The mode name "Continue" of `rfc-breakdown` is kept, so the unattended sections and the conductor's texts keep their references.
- `task-run`'s follow-up for work that does not fit (`modules/execution/skills/task-run/references/follow-up-github.md`) is left as it is, with Status Backlog: it belongs to the execution module and is outside this request. It is reported to the owner as an open point.
- Work moved into a milestone that has no tasks yet is named, with the receiving milestone, in the plan that moves it; the receiving milestone's breakdown reads the other plans. No tracker write to another milestone's planning item is needed.
- An order between milestones that the RFC does not state and that changes no outcome is added as a blocker and told to the person, without a follow-up RFC.
- A milestone close shows carried-forward work in the closing entry and the owner's yes covers it; it stops for a follow-up RFC only when the milestone's outcome is not met.
- The template file `outline-template.md` is renamed `planning-item-template.md`; the two test files that name it follow.
- Apply, whole-branch review: 8 rounds with openai/gpt-6.3-astra, the cap. Findings per round (critical, high, low): 0/9/3, 1/6/1, 0/4/1, 0/3/1, 0/4/0, 0/2/0, 0/1/0, 0/1/0. Every finding of rounds 1 to 7 was fixed and seen again by the next round.
- Apply, whole-branch review: open high: a breakdown that adds an order between two other milestones did not publish the blocker on the later milestone's planning item (`rfc-breakdown` Continue step 4). Fixed after the cap in 70782950, one sentence, because leaving a known defect helps nobody; no ninth round reviewed it, as the owner's cap forbids one.
- Head review round 1 (reviewer: a separate child on the session's model, since the owner's eight rounds with Astra were used): one high finding in the sentence of 70782950, fixed: an added order also covers the milestone being broken down and is written into the later planning item's file before it is published. One low finding, fixed: the board readme and the Backlog option name the blocker that delivered nothing.
- Head review round 2: no critical or high finding. Two low findings in the same sentence, fixed: the changed plans are published too, and the question to the person covers a planning item that has run or is running.

## Open Questions

None.
