Planning: detailed

# Improve the RFC planning skills: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans, as the `Execution:` line of `brainstorm.md` says. Tick the boxes of `tasks.md`, whose numbers the tasks below use.

**Goal:** The four planning skills size tasks by logical completeness, write only milestone items for a whole RFC, release what they publish, spike before designing, and keep RFCs at the level of direction.

**Architecture:** Text only. Each rule has one home (below) and the other files point to it in their own words. A text check in the planning module's integration tests pins the parts a search can prove; the rest is checked by reading against the specs in this folder.

**Tech Stack:** Markdown skills, `node:test` in strict `.mts`, Biome for formatting.

**Spec:** `brainstorm.md` ("Design Summary" gives the cause and the rewrite of each defect), `design.md` and `specs/**/spec.md` in this folder.

## Global Constraints

- Root-cause rewrites: where a rule changes, the sentences that caused the old behaviour are replaced or removed. No "exception" clause is appended to a rule that stays.
- No file under `modules/planning/skills/` uses the words "conductor" (outside `conductor-questions.md`), "task-run" or "run mark".
- `SKILL.md` descriptions start with "Use when", stay under 1024 characters and hold no `<` or `>`; each `SKILL.md` stays under about 500 lines.
- `## Unattended mode` stays in `rfc-breakdown`, `milestone-breakdown` and `task-publishing`, with its `Needs:` first line and the phrase `in unattended mode`.
- `task-publishing/SKILL.md` keeps the lines `skill.Planning: rfc-breakdown`, `skill.Outline: task-publishing`, `skill.Close: milestone-breakdown` and the name `conductor-questions.md`.
- `github-project.md` keeps the Phase options `Spike,Refactor,Foundation,Feature,Migration,Hardening,Outline,Planning,Close` and the Status options Backlog, Ready, In progress, In Review, Done.
- The planning item template and the task list template keep a `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->` key line with no run line after it, and the label `**Ready to start when:**`.
- Terms kept: "plan item" (Phase Close), "planning item" (Phase Planning), mode names "Break down" and "Continue", operation names "Publish", "Close a milestone", "Restore", "Replace outlines".
- Exact strings: plan item title `Complete milestone: <milestone name>`; planning item heading `## Plan milestone: <milestone name>`; new operation `Publish a breakdown`; new files `rfc-breakdown/references/planning-item-template.md`, `task-publishing/references/replace-outlines.md`.
- Docs say what and why; no counts of items or versions in `README.md`.
- No `tool.json` version changes: no tool source changes.
- Checks after each task: `pnpm exec biome check --write <changed files>`, `pnpm run test:unit`, `node --test modules/planning/tests/integration/`.
- Commit after each task group with a Conventional Commit (`docs(planning): …`, `test(planning): …`).

## Where each rule lives

| Rule | Home | Files that point to it |
|---|---|---|
| What a task is and when to split | `milestone-breakdown/references/task-sizing.md` | its SKILL.md steps 4, 5 and 7, the task list template's checks, `feature-rfc` milestone rules |
| What an RFC fixes | `feature-rfc/SKILL.md`, ground rule "Direction, not detail" | `rfc-template.md`, `review-checklist.md` |
| What may change without a follow-up RFC, and where it is recorded | `feature-rfc/references/after-acceptance.md`, "What implementation may change" | `feature-rfc` step 9, `milestone-breakdown` "When the breakdown and the RFC disagree", `gaps-and-decisions.md`, the task template's Design constraints and "If it does not fit", `rfc-breakdown` findings |
| Spikes in place, and the talk when one is huge | `feature-rfc/SKILL.md` step 3; `milestone-breakdown/references/gaps-and-decisions.md` "Spikes" | `milestone-breakdown` step 3 |
| The backlog of a whole RFC | `rfc-breakdown/SKILL.md` | `planning-item-template.md`, `after-the-split.md` close step 6 |
| Status of a published item | `task-publishing/SKILL.md` "Status" | `github-project.md` step 7 and the board readme, `unattended-close.md` follow-up step 6 (already Ready last) |

## Review Focus

- A board published by the earlier version with open outlines: Continue must still write the replacement table and `task-publishing` must still retire the outlines (4.1, 5.1).
- A deferral into a milestone that has no tasks: the plan that moves it must name the receiving milestone, and Continue must read every other plan for entries that name its milestone, or the work is lost (3.2, 4.1).
- A conditioned task published in an unattended run: it must be Backlog and named, never Ready (5.1).
- An RFC accepted with "frozen" contracts: the breakdown must have a reading for it (3.1).
- A restarted unattended breakdown after the tasks were published and before the planning item closed: the run must continue, not slice again (4.2).

## Order and intermediate states

1.1 adds an integration test that fails until groups 2 to 5 are done; it stays red until 5.2, and the verify gate runs no integration test. 1.2 renames the template with `git mv` and edits the two test files in the same step, so the unit tests pass after every task; the renamed file keeps its old content until 4.2. Groups 2 to 5 can be read in any order but are written 2, 3, 4, 5, because 3 uses the rule 2 states and 4 and 5 share the operation names. 6 comes last.

---

## Task 1.1 and 1.2: Checks

**Files:** Create `modules/planning/tests/integration/planning-texts.test.mts`; modify `tests/support/board-tasks.mts` (`OUTLINE` constant becomes `PLANNING_ITEM`, path `rfc-breakdown/references/planning-item-template.md`), `tests/unit/board-tasks.test.mts` (same path; the test "the outline template tells no one to keep a skill in the item" keeps its assertion under the name "the planning item template …").

- [ ] Write the test file. `SKILLS` is `modules/planning/skills`; `all()` reads every `.md` under it. Tests:
  - `a plan item and a planning item are titled by what closing them means`: `github-project.md` includes `--title "Complete milestone: <milestone name>"` and not `--title "Plan: <milestone name>"`; `planning-item-template.md` includes `## Plan milestone: <milestone name>`.
  - `no contract has a stability level`: no file matches `/frozen or provisional|frozen contract|\*\*Stability:\*\*/i`.
  - `a task has no criteria cap and a milestone no task cap`: `milestone-breakdown/SKILL.md` does not include `Task size, acceptance criteria` or `Tasks per milestone`; `task-sizing.md` does not match `/exactly one/`.
  - `rfc-breakdown writes no outline`: the folder `rfc-breakdown/references` has no `outline-template.md` and no `breakdown-brief.md`; `rfc-breakdown/SKILL.md` does not match `/Phase is "Outline"/`. (The template file exists from 1.2; this test checks the old name is gone.)
  - `a published item is released`: `task-publishing/SKILL.md` includes `Publish a breakdown` and does not include `whether the board has automation`; `task-publishing/references/replace-outlines.md` starts with `# Replace outlines`.
  - `an unknown is not turned into a spike task`: `feature-rfc/SKILL.md` does not include `as a separate task`; `milestone-breakdown/SKILL.md` does not include `the first task is a spike`.
- [ ] Run `node --test modules/planning/tests/integration/planning-texts.test.mts`: every test fails.
- [ ] `git mv modules/planning/skills/rfc-breakdown/references/outline-template.md modules/planning/skills/rfc-breakdown/references/planning-item-template.md`, edit the two board-tasks test files, and add `rfc-backlog-publishing` and `rfc-design-direction` to `specs` in `modules/planning/module.json`. Run `pnpm run test:unit` and `pnpm run check:modules`: pass.

## Task 2.1: feature-rfc SKILL.md

- [ ] Opening: "A feature can become tens of PRs" becomes a neutral "several milestones". Add ground rule **Direction, not detail**: the RFC fixes the problem, the approach, the boundaries, each milestone's outcome, the hard-to-reverse choices and what each shared contract is for; anything shown beyond that is an illustration and says so; test for a sentence: "if the implementation did this differently, would the person need to be asked?".
- [ ] Settings: "Milestone size" becomes "a few PRs, often one to three"; spike budgets stay.
- [ ] Step 3 becomes "Resolve the unknowns before you design": list every unknown a decision would rest on; spike each now, inline or in a separate session started at once, findings to the Appendix; a spike over the standalone budget, or one that needs people or a real environment, stops the work for a talk with the person with the five options of spec `rfc-design-direction`; the sentence that limits step 4 to inline spikes and the "separate task" wording go.
- [ ] Step 5: "Settle shared contracts here" becomes "Name the shared contracts and what they are for" (purpose, producer, consumers, what consumers rely on, an illustrative shape at most; no stability). "Plan milestones, not tasks": the first milestone is the thinnest end-to-end path, without "which is usually also the riskiest" (risk was spiked). "Needs your call" list: "a frozen contract" becomes "what a contract's consumers rely on". Add to the writing rules: write a condition or a check as a gate only when the person states it as a hard requirement.
- [ ] Step 8 item 4 and step 9: the RFC text stays unchanged after acceptance; what implementation may change is in `after-acceptance.md`; a follow-up RFC is for a change of direction.
- [ ] Description: "milestones and shared contracts, settled before" stays true; keep it.

## Task 2.2: feature-rfc references

- [ ] `rfc-template.md`: Contracts block becomes What it is for / Produced by, Consumed by / Consumers rely on / Illustrative shape / Needs your call, and "Left to implementation" says everything not listed under "Consumers rely on" is the producing milestone's choice. Milestones rules: drop "shaped to test the riskiest assumption". Decisions table note: "A frozen contract is always …" becomes "A contract is always 'needs your call'". Open questions: columns Question, Needs your call?, Blocks the decision?, Owner, Why no spike could answer it, How it will be known; the sentence "The milestone does not close while it is unchecked" goes.
- [ ] `review-checklist.md`: Evidence line on spikes; Design gets "Nothing in the draft fixes detail the direction does not need: shapes are marked as illustrations, and no gate is written that the person did not ask for"; Contracts line lists purpose, producer, consumers and what consumers rely on; the "frozen contract" lines are reworded; "tests the riskiest assumption" goes.
- [ ] `after-acceptance.md`: new section "What implementation may change" (the three kinds of the spec, where each is recorded, the test question); "When the design must change" becomes the direction list; the suggested repo rule and the decision record rule ("may adjust detail the RFC shows and says so; never reverses a decision") follow; follow-up 1 names the planning item when the RFC is broken down as a whole.

## Task 3.1: milestone-breakdown sizing

- [ ] `task-sizing.md`: opening defines the task (spec `milestone-task-sizing`); sections: "Start from one task", "Reasons to split" (order that unblocks, parallel areas, a step verified or rolled back alone, a repository size limit), "Signs a split went too far" (cannot be tested without a sibling, enabling only for one consumer, exists because of a file or layer, its tests need stand-ins for sibling work), "Signs a task is not one thing" (unrelated capabilities, a decision not made, no place in the code named), mechanical changes, where one task is not one pull request (spike row: "a spike the person chose to run as a task"), stacking, repository size limit, parallel tasks. The sentences on a person's review capacity go.
- [ ] SKILL.md: principle "One behavior, one way to verify it" becomes "Complete and testable"; principle "The RFC is the authority" becomes authority for direction; Settings lose the two rows, "Tasks in flight" becomes "every task that is not blocked, unless the person sets a cap"; step 1 (a produced contract is one coverage entry per thing its consumers rely on; it is listed by parts only when several tasks build it); step 3 (new gap row for RFC detail that does not fit, spike in place, the huge-spike talk); step 4 "Start from one task"; step 5 rewritten: split at seams, enabling work inside its first user, order list without the spike and with the closing task only when something is left to prove, expand-migrate-contract only for live data or callers that cannot move in one change; step 6 Phase text; step 7 checks reworded (contract intent, no "whole shape", "none split without a reason"); the overrun paragraph keeps its two options and loses the tasks-per-milestone setting; "When the breakdown is part of a whole RFC" becomes "When a planning item runs the breakdown": run through the checks of step 7 and stop, since the review with the person and the hand-over are steps of `rfc-breakdown` Continue; use the vocabulary and the next free key given; read the other milestones' plans for work carried in; "When the split contradicts the RFC" becomes "When the breakdown and the RFC disagree" with the two tiers and the reading of older RFCs, worded as: an RFC accepted earlier may mark a contract "frozen" or "provisional"; read either mark as "consumers rely on this". (This wording does not match the text check's pattern.) The "Milestone size overrun" setting becomes about 3 times the RFC's estimate and stays a question about the milestone, never a reason to merge or split tasks.

## Task 3.2: milestone-breakdown references

- [ ] `gaps-and-decisions.md`: five ways to handle a gap (adds "Adjust detail the RFC shows"); the decision table and the design-gap table lose the spike task; "Spikes" rewritten.
- [ ] `task-list-template.md`: coverage deferral names the receiving task, or the receiving milestone when that milestone has no tasks yet; "Differs from the RFC" lists adjustments with reasons; Order table has a "Split because" column; checks reworded; task block: Outcome is the capability, Contracts line without stability, Rule and "If it does not fit" per spec `milestone-task-sizing`; notes follow.
- [ ] `task-list-template.md` Start step 2 and the table of `after-the-split.md` "Reconcile a task before it starts": a contract detail that differs from the task is a fact to fill in and report; the stop is for what a contract's consumers rely on, the scope, a criterion, a dependency or an assumption the code contradicts.
- [ ] `after-the-split.md` close step 2: every contract the milestone produces gives its consumers what the RFC says they rely on, and each adjustment of the shape the RFC showed is recorded in the plan.
- [ ] `after-the-split.md`: close step 4 (each carried entry names the task or the milestone that receives it; a follow-up RFC only when this milestone's outcome is not met without it), the closing sentence of the section to match, step 6 (the next milestone's planning item); "When to break down the rest again" loses the size-estimate trigger; "When a task fails" sends a task back for "a design step or an experiment run during the new breakdown".
- [ ] `unattended-close.md` sections 2 and 3 and SKILL.md › Unattended mode › Milestone close: the gap is "work carried forward without which the milestone's outcome is not met, with no approved follow-up RFC"; other carried work is shown in the closing entry with its receiver. Wording as the delta of `unattended-breakdown-runs` has it.

## Task 4.1: rfc-breakdown SKILL.md

- [ ] Description: keeps "Use when an accepted feature RFC must be turned into a backlog …"; "outline tasks" leave it; it names the milestone items and the planning item run.
- [ ] Body: principles (one plan and one planning item per milestone; a milestone is sliced when its planning item runs; one vocabulary; findings by the direction rule); "What is produced"; Break down steps: check the RFC, settle the choices, sort the milestones (done or dropped, open), fix the vocabulary, write the plans and planning items, check across milestones (one planning item each, blockers cover the RFC's "Depends on", plus any order added without changing an outcome, which both plans record; no cycle, every "What changes" row belongs to a milestone that has a plan or is done, every open question is named in a planning item), review, hand over. Continue, with these step numbers: 1 get the current state; 2 confirm the milestones before it are closed and the conditions; 3 run `milestone-breakdown` through its checks with the next free key; 4 check against the other plans (contracts consumed are in the code; work carried in, read from every other plan's deferrals and closing entries that name this milestone, is covered; hotspots against a milestone in flight); 5 review with the person; 6 hand over to `task-publishing` Publish a breakdown; 7 retire the planning item file. A short section "A board that still has outlines" holds the replacement table rule and points to `task-publishing`'s Replace outlines.
- [ ] Unattended section: same headings as today; "Continue step 1" and "Step 5's review" keep their numbers.

## Task 4.2: rfc-breakdown references

- [ ] `git mv references/outline-template.md references/planning-item-template.md`; content: the milestone plan stub (`# Milestone: <name>`, outcome, produces and consumes, depends on, what the RFC places here by link, vocabulary, "Not broken down yet") and the planning item (heading `## Plan milestone: <milestone name>`, Phase Planning, Goal, Blocked by, Ready to start when, Steps, "This breakdown must settle", "must assign", Done when, Design constraints). Its Steps tell the run to read the other milestones' plans for work carried into this one; the item itself holds no list of it.
- [ ] `git rm references/breakdown-brief.md`.
- [ ] `unattended-run.md`: "Replace outlines" becomes "Publish a breakdown" with its step names; the partly-published case as spec `unattended-breakdown-runs` words it.

## Task 5.1: task-publishing SKILL.md

- [ ] Description: adds publishing a milestone's tasks when its planning item ran; keeps outline replacement as "on a board that still has outlines".
- [ ] "What is published": plan item title and meaning; planning item; items; outline rows move to the reference. Status section rewritten to the one rule of spec `rfc-backlog-publishing`, including the sentence that Ready relies on the runner reading blocker links and that a board automation may show a blocked item as Backlog. Operations: Publish, Publish a breakdown (1 publish the tasks under the plan item, 2 on a board with outlines Replace outlines, 3 the plan item's body and Phase, 4 close the planning item last), Close a milestone, Restore.
- [ ] Status rule details: a created item is Ready; an existing item in Backlog with an open blocker is left alone and not reported; a run by hand sets Ready an existing Backlog item with no open blocker, no unconfirmed condition and no blocker closed without completing, and sets Backlog a Ready item with an unconfirmed condition or such a blocker. The title of a plan item or planning item is written at creation only and is no difference in a dry run.
- [ ] "Close a milestone" step 5 reports the planning items the close unblocked, with no refresh and no automation question.
- [ ] Unattended section: "Board automation" goes, and "Milestone close" loses its sentence about it; "Status moves" says a run sets Status on what it creates and only reports an existing item the rule would move; "Approval and the dry run" names Publish a breakdown.
- [ ] Create `references/replace-outlines.md` from old steps 2 to 5 of the operation only (new blocker links and bodies, the outline's links removed, the outline detached, the outline closed), numbered 1 to 4, with their commands. Old steps 1, 6 and 7 are steps 1, 3 and 4 of Publish a breakdown and are not repeated there. `unattended-outline.md` step 4 names the four steps of the reference; `github-project.md` "Publishing a breakdown" refers to "Order of writes" step 6 for the plan issue's blockers.
- [ ] An item with no Status (a publish that stopped before its last write) is set by the rule in every mode, as a creation that was not finished. When the person confirms a condition that held an item, the plan's "Questions and answers" records who confirmed it and when, the task's "Ready to start when" becomes "no conditions", and the item is then released by the rule like any other.

## Task 5.2: task-publishing references

- [ ] `github-project.md`: the automation question goes from "Before the first write"; board readme "How to read the board"; plan issue title; planning issue under step 5; step 7 sets Status last by the rule, and the Status option descriptions become "Held: a condition is not confirmed, or a board automation holds it while a blocker is open" and "Released: starts when its blockers are closed"; section "Publishing a breakdown" with the commands of steps 3 and 4; the outline commands move to `replace-outlines.md`.
- [ ] `unattended-outline.md`: links to `replace-outlines.md`.

## Task 6.1 and 6.2: Repository texts and checks

- [ ] `README.md` rows of the four skills and the matching `description` values in `.claude-plugin/marketplace.json`.
- [ ] Edit the Purpose paragraphs of `openspec/specs/milestone-task-sizing/spec.md` (a task is a logically complete, testable part of the milestone; no line or file limit by default) and `openspec/specs/unattended-breakdown-runs/spec.md` ("the replacement of an outline" becomes "the retiring of an outline on a board that still has one"). A delta cannot carry a Purpose, and the archive keeps it.
- [ ] Run `node scripts/skills.mts validate`, `node scripts/modules.mts map`, `pnpm run format`, `pnpm run check:modules`, `pnpm run test:unit`, `node --test modules/planning/tests/integration/`, `claude plugin validate .` and `pnpm run check`. Expected: all pass, `planning-texts.test.mts` included.
- [ ] Read each scenario of the four spec files against the texts and note any that the texts do not satisfy.
