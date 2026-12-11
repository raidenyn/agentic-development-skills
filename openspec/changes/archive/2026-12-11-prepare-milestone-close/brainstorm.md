## Design Summary

Input: task [#48](https://github.com/raidenyn/agentic-development-skills/issues/48) "Prepare a milestone close and
ask the owner" (`unattended-task-runs/m4-planning-items/2`), the RFC's M4 second part. The task file is the design
approval; its open choices are decided here by `openspec/decision-policy.md` ("An open design choice … Decide").

Today the conductor's Ready filter prints `skip plan-item` for a plan item (the one issue per milestone whose first
line is `<!-- plan: <rfc-slug>/<milestone-slug> -->`), so a milestone whose last task merged waits until the owner
starts `milestone-breakdown` › Close by hand. This change makes the conductor start a Ready plan item as an **item
run**, the shape #47 built for planning items, with a new **close instruction**. The thread (a **close run**)
restores the tasks folder, runs `milestone-breakdown` › Close the milestone, and asks the owner in the thread, by
`task-run` › Ask the owner, whether to close, with the proposed closing entry in full. Only the owner's yes closes:
the run writes the closing entry, runs `task-publishing` › Close a milestone (tracker milestone, then the plan item
last), reports the planning items that became ready, and records `item-closed`. Any other answer is followed under
the Decision policy and the run asks again; the run never closes on its own. A milestone that the check finds not
done is a question naming the gaps and the options, never a close.

### Reconcile with the code (task Start, steps 1 and 2)

- **Depends on:** #47 is closed as completed by PR #177 (merged, `972fa972`, the branch's base). It delivered the
  Item run: Ready rule, `chore` branch, Planning instruction, Judge `report-only item-run`, Settle of a closed item,
  Restart in `plan` only, the run-mark hand-off `item-closed`, `skills/task-run/references/item-run.md`, and the
  "In a conductor run" sections of the three breakdown skills. "Ready to start when": no conditions.
- **Where the contract parts live today** (the pre-implementation map, dated at the task Start; the pull request
  copies the later item run contract check at the end of this file): Items and Ready → `run-github.md` › Ready
  filter; Claim → Claim › Writes (branch fence) and write 6; Instruction → Instructions › Planning; Phases → Judge
  route `report-only item-run` and Switch row 8; End → `item-run.md` step 9 and Settle › Per item step 2; Waiting →
  `item-run.md` step 7 and `ask-owner-github.md`; Restart → Resume phase fence and Restart preconditions.
- **Fact that differs (filled in, no contract change):** every place #47 tells an item run from a task reads the
  board item's Phase (`Planning`). A plan item has **no Phase**: `task-publishing`'s GitHub reference sets only
  Status on a plan issue. So the plan item's kind is read from its first line (the plan marker), the same test the
  filter already makes. The contract's "branch type is `chore`" therefore needs the branch fence to read the first
  line too; the contract itself is unchanged.
- **Fact:** a plan item becomes Ready by the board automation (`scripts/project-ready.mts`), since it is blocked by
  all its children and has no "Ready to start when" paragraph. The filter's blocker and Status checks then apply to
  it unchanged.
- **Fact:** `task-publishing` › Close a milestone closes the plan item (step 3) before the tracker milestone (step
  4). For a close run the plan item's close is the run's end, which Settle acts on; a run that died between the two
  would leave the tracker milestone open with its thread settled. In a conductor run the order is swapped (see Key
  Decisions); a hand-started close keeps the order.
- **Assumption in force "Tasks folder per run":** holds; `item-run.md` step 5 restores and excludes it.
- No scope, criterion, dependency, contract or assumption has to change: no stop.

## Alternatives Considered

### Alternative A: A second item-run reference for the close run, reusing item-run.md's common steps (chosen)
- **Approach**: one item kind test in the conductor (`plan` by marker, `planning` by Phase); a `### Close`
  instruction; `skills/task-run/references/close-run.md` that runs `item-run.md`'s steps 1 to 5 with named differences, then
  its own steps (the check, the question, the answer, the close, the end, restart, review refresh).
- **Pros**: planning-item behaviour and its spec stay byte-for-byte; each reference reads in order for its kind;
  the close run's owner gate is in one place.
- **Cons**: one more reference file; `item-run.md` gains a pointer.
- **Why chosen**: smallest change to #47's shape, which the task says to reuse without changing.

### Alternative B: Fold the close run into item-run.md as branches per step
- **Approach**: every step of `item-run.md` gets "for a plan item …" clauses.
- **Pros**: one file.
- **Cons**: interleaved branches in an already dense 11-step file; the planning item's steps 6 to 9 (publish, dry
  run, Replace outlines, end) do not apply to a close at all.
- **Why not chosen**: harder to follow and to keep in step with the spec.

### Alternative C: Give plan items a Phase value (e.g. "Close") so every Phase test works
- **Approach**: `task-publishing` sets a new Phase option on plan issues; the conductor tests Phase only.
- **Pros**: one kind test everywhere.
- **Cons**: a new field option, which the task forbids ("no new … option"); existing plan issues have no Phase and
  would need a migration.
- **Why not chosen**: out of scope by the task and needs a migration.

## Agreed Approach

Alternative A. The task file approves the outcome and the contract; the approach follows #47's shape and adds only
what a plan item needs.

## Key Decisions

1. **Item kind.** Wherever #47 tests `Phase == "Planning"`, the conductor tests the item's kind: `plan` when the
   issue's first line is a plan marker, `planning` when Phase is Planning, else a task. Readers: the Ready filter
   (drops `plan-item`; a plan marker passes the key check), Repair's scope (a plan marker counts as a key, so a
   claimed plan item is repaired, listed `skip blocked`, and reaches Stuck, Refresh and Automatic restart), the branch fence (`chore` for both), Claim write 6 and
   Restart's launch (the close instruction for `plan`), the Judge (`report-only item-run` for both), Settle's
   closed-item read (both), Resume phase (both resume only in `plan`). Restart preconditions and the Judge's
   not-a-task list drop `plan-item`. The reasons table drops the `plan-item` row.
2. **Close instruction (open choice: wording).** A `### Close` section under Instructions:
   first line `<c>milestone-breakdown within <c>task-run: prepare the close of the milestone of the plan item below
   by its Close step, in a conductor run; close nothing before the owner's yes in this thread.` The field lines are
   byte-identical to Start's. It carries **no review sentence**: the Close step has no independent review, and the
   `Review model` and `Review rounds` lines go to the run mark only. Body: the load sentence, then "This worktree is
   on the branch <branch>. Work only on it. This run sends no phase report: it ends when it has closed its plan item
   as completed after the owner's yes, and records that in the run mark as task-run says." Attempt 2+ adds its own
   restart paragraph (the folder and the tracker hold the earlier attempts' work; the owner's yes is taken as
   given only when the newest question is a `Close question:`, a newer agent answer is the newest answer, and the
   plan item's body holds that question's entry verbatim under "Changes to the plan").
3. **The question (open choice: how the closing entry is shown).** In full, in the question comment on the plan
   item and in the thread: the closing entry as it would be added to "Changes to the plan", what is carried forward
   and where, anything not done, the next milestone and whether its planning item would become ready, and the
   options (yes: close; change the entry; do not close and what to do instead), with a recommendation. In full,
   because the issue comment is the durable record of what the owner agreed to; a link to a local, excluded file
   would be dead.
4. **Answers (open choice: an answer that changes the closing entry).** A yes (an unambiguous agreement to the entry
   as shown) closes. An answer that changes the entry is applied to the entry and asked again with the revised
   entry in full: only a yes to the entry as shown closes. Any other answer is followed under the Decision policy
   (for example: a follow-up task the owner asks for is created by `task-run`'s follow-up rules in a close-run
   variant, as a sub-issue that blocks the plan item (design D7); a carry-forward of
   RFC-required work still needs an approved follow-up RFC), then the run checks again and asks again. An answer
   that reads two ways is asked again. The run never closes on its own, and no timeout is consent.
5. **Not done.** When Close finds a coverage entry not delivered, a contract missing, scaffolding left, or a child
   of the plan item open or closed for another reason, the question names the gaps and the options (a follow-up
   task, a follow-up RFC, wait), with no closing entry to agree to; nothing is closed.
6. **Close order in a conductor run.** After the yes: add the closing entry to `00-plan.md`, then `task-publishing`
   › Close a milestone steps 1, 2, 4 (tracker milestone), then 3 (plan item) last (its GitHub reference's `&&`
   chain gets a conductor-run order: body edit, milestone `PATCH`, then the plan issue's close as its own command), then 5 (report only: no Status
   move, as the conductor-run "Status moves" section already says). Read the plan item's state after step 3;
   closed as completed → record `item-closed` and end. Each write is repeatable, so a restarted attempt continues at
   the first step not yet true.
7. **Restart.** Attempt 2+ continues from the worktree's folder or restores it. When the plan item's body already
   holds the closing entry verbatim, that entry was shown by the agent's newest question comment (a `Close question:`), and the
   newest answer comment follows it (the body is written only after a yes; attempt 1 never reads an entry as a yes;
   design D7 step 7), the yes is taken as given and Close a milestone continues at
   its first step not yet true; otherwise the run checks and asks again. The plan item closed by anyone before the
   run's own close: no further write, record `item-closed`, say so.
8. **Skills check.** The close run checks `milestone-breakdown` and `task-publishing` (not `rfc-breakdown`) and
   that their "In a conductor run" sections hold the close subsections; an old copy is a plain stop before the mark,
   as for planning items.
9. **Records.** Questions and answers go to the issue (the plan item) and to `00-plan.md` under the milestone's
   questions, as `item-run.md` step 7 already says for item runs. The closing entry is the record of the close.
10. **Breakdown skills.** `milestone-breakdown`'s "In a conductor run" gains `### Milestone close`: Close step 5's
    "tell the person … when they agree" is the question of the close run and the owner's yes in the thread; step
    1's "not checked" entries and step 4's carry-forward without an approved follow-up RFC are gaps in the
    question; step 6's next milestone goes into the question and the thread's last message.
    `task-publishing`'s section gains `### Milestone close`: "the person agreed" is the owner's yes in the
    thread, recorded on the plan item; the swapped order of decision 6; a child that fails step 1 is a question.
11. **Size.** `skills/project-conductor/SKILL.md` (501 lines) gets in-place edits only, no net growth. `task-run`
    `SKILL.md` names the close run in the `**Item.**` paragraph and the description; the Rules exception names the
    close writes.
12. **Review refresh.** A refresh message reaching a close run sets `reviewModel` in the mark and changes nothing
    else; the close run has no review.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): holds — `conductor-wake` and `task-run-thread`; `conductor-phase-stop` lists hand-off values only and is unchanged.
- No breaking spec change: holds — requirements are modified additively; the `plan-item` skip is replaced by a start, which the RFC asks for.
- No migration: holds — no data or config migration; installed skills are updated as for #47.
- Small work (8 or fewer checkboxes): fails — conductor fences, two task-run references, two breakdown skills, specs and tests exceed 8.
- No sensitive area: holds — no Ask or Stop row of the policy describes the planned work; closing stays behind the owner's yes.

## Decided without you

- Review mode: per-artifact (criteria: Small work fails).
- Reviewer: claudeAgent/claude-fable-5-2#medium for planning reviews (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- Approach A, and Key Decisions 1 to 12, decided under "An open design choice" (the task's three open choices are 2, 3 and 4).
- Fact filled in: plan items have no Phase, so their kind is read from the plan marker (Key Decision 1).
- Fact filled in: Close a milestone's order is swapped in a conductor run so the run-ending close comes last (Key Decision 6).
- Review of proposal: 2 rounds, clean, on claudeAgent/claude-fable-5-2#medium. Round 1: 2 high (Repair scope missed plan items; the close order lives in `github-project.md`'s fence), both fixed, 6 low fixed. Round 2: 6 low, fixed (run-mark.md and the listing requirements named, review refresh, state reads, policy unchanged, test cases named).
- Review of design: 4 rounds, clean, on claudeAgent/claude-fable-5-2#medium. Round 1: 4 high (empty-body first line, test fence lookups, follow-up for a plan item, missing requirements), fixed. Round 2: 1 high (four more requirements in D9), fixed. Round 3: 1 high (follow-up variant against the kept follow-up rules; plain stop kept, the two requirements scoped), fixed. Round 4: 5 low, fixed (dry run settled by the yes plus a body comparison, entry test scoped to "Changes to the plan", follow-up read-back and constraints, other question first lines, editorial).
- Review of specs: 2 rounds, clean, on claudeAgent/claude-fable-5-2#medium. Round 1: 1 high (a `Close check:` against the `Parked:` fourth line; decided: a close run never parks), fixed, 7 low fixed. Round 2: 5 low, fixed (Start instruction and Park requirements scoped, last milestone, entry date and ownership, refresh while waiting).
- Review of tasks: 2 rounds, clean, on claudeAgent/claude-fable-5-2#medium. Round 1: 2 high (tests split from the tasks that make them pass; close-run rules only in the spec), fixed, 7 low fixed. Round 2: 8 low, fixed (pinned preamble sentence, decision references, prose order, regression guards, test builder, preconditions text, Judge `firstline`, items added without a spec source).
- Review of plan: 2 rounds, clean, on claudeAgent/claude-fable-5-2#medium. Round 1: 1 high (Restart launch wording would drop the apply instruction; worded per place, design D4 too), fixed, 8 low fixed. Round 2: 4 low, fixed (guards as own tests, Review Focus step, preamble `<attempt>` sentence, SKILL.md Restart line).
- Decided: a close run never parks; a coverage entry that needs a real device or account is a gap of a `Close check:` (policy row for a breakdown's owner point).
- **Item run contract check (for the pull request):** each part of the issue's "Contracts between tasks", verified against the merged code for a planning item and a plan item.
  - **Items.** Planning item: `run-github.md` › Ready filter. Plan item: `run-github.md` › Ready filter.
  - **Ready and guards.** Planning item: `run-github.md` › Ready filter. Plan item: `run-github.md` › Ready filter. Both: `run-github.md` › Claim › Slots.
  - **Claim.** Planning item: `run-github.md` › Claim › Writes (the branch fence and write 6). Plan item: `run-github.md` › Claim › Writes (the same fence, write 6 with the close instruction).
  - **Instruction.** Planning item: `run-github.md` › Instructions › Planning. Plan item: `run-github.md` › Instructions › Close.
  - **Phases.** Planning item: `run-github.md` › Judge (route `report-only item-run`). Plan item: `run-github.md` › Judge (the same route, by the plan marker). Both: `run-github.md` › Claim › Writes (write 4) and `run-github.md` › Switch row 8.
  - **End.** Planning item: `item-run.md` step 9. Plan item: `close-run.md` step 6. Both: `run-github.md` › Settle › Per item.
  - **Waiting.** Planning item: `item-run.md` step 7. Plan item: `close-run.md` step 3. Both: `task-run` › Ask the owner, with `blocked` and the freed slot of `run-github.md` › Claim › Slots.

### Apply reviews

- Reviewer: claudeAgent/claude-fable-5-2#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- Task 1 (Ready filter, Repair, branch): 1 round, clean, 5 low (builder fields kept for later tasks, brief-mandated helper duplication, Repair's run-thread-only case untested, long fence lines).
- Task 2 (close instruction, Judge, Settle, Resume, Restart): 1 round, clean, 7 low (Settle prose order, plan-marker/Phase precedence only in the places that matter, `# Settle kind` marker not asserted, dead `null` branch, a misleading test name, Judge ordering not pinned, helper duplication).
- Task 3 (close run): 2 rounds. Round 1: 1 high (the sub-issue read-back was unpaginated), fixed; 6 low. Round 2 re-review: all addressed, 1 low (a dangling "line above"), fixed.
- Task 4 (breakdown skills): 1 round, clean, 5 low (a loose step attribution, `close-run.md` cited without `task-run`, a dense sentence, the automation read's purpose unstated, the pre-existing line-count warning).
- Task 5 (checks and the contract check): 1 round, clean, 2 low (the older pre-implementation map also said "for the pull request"; bare file names in the record).
- Whole-branch review: round 1, 0 critical and 0 high, 9 low; all nine fixed in one fix wave, and the scoped re-review (round 2) found `0 critical, 0 high, 0 low`.

### Finalize

- Head review: 1 round, clean, on claudeAgent/claude-fable-5-2#medium, at head `38ead79d`, before the listings commit. Round 1: 0 critical, 0 high, 2 low, both left open with a ruling:
  - Low 1 (a restart can take a superseded yes as given: the restart rule never reads what the newest answer said). Ruling: not changed in this pull request, because closing that hole needs the "Close run: restart" requirement's conditions to change, which is a spec-logic change after the archive and belongs to a follow-up task (recorded in the pull request under "Work discovered"). It needs three rare events at once and is reversible. If wrong: a rare close follows a later "no", until the follow-up lands.
  - Low 2 (no test pins the `### Milestone close` headings the close run's skills check depends on). Ruling: left open; adding the test means a code commit after the head review and a further review round, for a gap the head review classed non-blocking. If wrong: a later rename makes every close run stop before its mark.
- Verify: PASS_WITH_WARNINGS; archive `openspec/changes/archive/2026-12-11-prepare-milestone-close/`, specs synced: yes.

## Open Questions

None.
