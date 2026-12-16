## Why

Since #188 a board runs by itself, but a task run still pauses as soon as its pull request needs work, and the tick skips planning items and plan items. A person then has to act on every failed check, review or base update, and to run each breakdown and milestone close by hand. The old conductor does all of this today, so it cannot be replaced until the workflow does too. This change lets the run drive care, starts planning items and plan items as item runs, and brings a changed review model to a thread that is planning. After it, the workflow does everything the old conductor does, and #190 can move the boards.

## What Changes

**Care in a task run**
- From: the run reads the pull request, and any case that needs work pauses the run with a question to the owner.
- To: the run reads the pull request on every tick and webhook event and decides in code. It gives a care turn for a failed required check, a conflict, a new comment or review from an account with write access, a draft, or a head no review covers. It does the fixed calls itself: base update, auto-merge on and off, reviewer request. Otherwise it waits and no model runs.
- Reason: RFC "Care" and "Care parity".
- Impact: changes only workflow runs. Runs of the old conductor keep their care entry, watch and report.

**A clean merge of the base needs no new head review**
- From: a newer head needs a `Head review:` line of its own before auto-merge is armed, also when it only merges the base.
- To: a head that is a clean merge of the base onto a covered head counts as covered. A merge that resolved a conflict, and any other newer head, is reviewed as before.
- Reason: RFC "Parity with today", last row. The `head-review` check already exempts such commits.
- Impact: non-breaking. It holds for both kinds of conductor run.

**Planning items and plan items**
- From: the tick and the run skip them with `skipped:item-run`.
- To: both are started like a task and run as item runs: plan model only, Run phase stays `plan`, no switch, no pull request, and a `done` with no head. A restart resumes only in `plan`.
- Impact: the guard of #188 that skipped them is removed, together with the skip in Repair, Stuck and the restart command.

**The owner's yes for a milestone close**
- From: any answer to a run's question counts.
- To: for a question that starts `Close question:`, the choice `answer` counts only when the engine recorded a Workflows-page session with it. From any other route it closes nothing, and the run asks again. The choice `take over`, a withdrawn question and every other question are unchanged. The answer message also tells the thread whether the answer came from a Workflows-page session, and a close run accepts a yes only with that line, so a question with a wrong first line still closes nothing.
- Reason: RFC "Owner questions and controls" and the owner's decision of 2026-12-15.

**A changed review model during planning**
- The tick queues a refresh message to a thread that is working in `plan` when the board's review cell differs from the cell the run was told last. The message reaches the thread after its running turn.

**Owner table**
- A run that waits in care and whose own pull request merged is woken, not cancelled, so it ends `completed`.
- An item run closes its own issue during its turn. While that turn works, the closed issue does not cancel the run: it ends `completed` by its own `done`. An item run that waits (for an answer, a signal or a hold) when its issue is closed is cancelled and settled, as an ordinary task is.

### Named lists (task file, "Written before the code it builds on")

**Where the rule "a newer head needs a new review" is repeated**, and so where the clean-merge exception is written:

| Path | Place |
|---|---|
| `skills/task-run/SKILL.md` | Hand-offs › Apply: the review of the merged head and arming again |
| `skills/task-run/references/care-github.md` | Routing, route 4: "No line" and "`arming <sha>` only" |
| `skills/task-run/references/care-github.md` | "Before the hand-off", items 1 to 4 |
| `skills/task-run/references/care-github.md` | "A care turn", items 3 and 4 |
| `skills/task-run/references/care-github.md` | "The `Head review:` line in care" |
| `skills/task-run/references/care-github.md` | "Ready, and auto-merge off for an unreviewed head", with the auto-merge check |
| `openspec/specs/task-run-thread/spec.md` | "Care turn", "Auto-merge off for an unreviewed head", "Hand-off only with auto-merge settled", "Turn routed by the entry line", "Restarted attempt: apply instruction" |
| `openspec/specs/conductor-workflow/spec.md` | "Wait for the merge": the three head cases; the care pause around them is replaced |
| `src/conductor/lib/pr.mts` | `careCases`: the kinds `unreviewed-head`, `auto-on-unreviewed` and `auto-off-reviewed` |

Two places are read and not changed: `openspec/specs/head-review-coverage/spec.md` › "exempt commits", which already has the exception, and finalize steps 9 to 11 of `openspec/schemas/superspec/schema.yaml`, a vendored file whose rules `task-run` already narrows for a conductor run.

**Care features** (RFC "Care parity"), with the side that owns each one and where its proof lives:

| Feature | Owner | Proof |
|---|---|---|
| Fix a failed required check, at most 5 fixes per root cause, counted in the pull request body | thread; the run starts the turn | care decision test; `care-github.md` › Fix attempts |
| Resolve a conflict by merging the base | thread; the run starts the turn | care decision test; `workflow-run.md` › Care turns |
| Address comments and reviews from accounts with write access | thread; the run finds them | care decision and reader tests; pilot |
| Ready gate, head review, `Head review:` line | thread | `care-github.md` › A care turn |
| A clean merge of the base needs no review | code and thread | coverage tests on a real repository |
| Auto-merge only for a covered head, off before a push | thread: off before its push; code: on, and off for a head that is not covered | care write tests; pilot |
| Request a reviewer | code | care write test |
| No care work while `blocked` holds the issue | code | guard test for the care turn and for each write |
| The owner takes the pull request over | the owner's answer or cancel; code ends the work | takeover tests |
| A question in care | the turn returns it; the run asks | result route test in phase `care` |
| A merge or a close ends the work | code | care decision test; owner table test |
| Entry line, watch call, care report, routing of wakes | removed for workflow runs | `workflow-run.md` › No report and no watch |
| An unfinished push | thread: a care turn returns `done` only when no fix is left unpushed; a turn that fails ends the run, so no write follows it | `workflow-run.md` › Care turns; route test |
| Interrupted entry, which the entry line proved | code: the engine's journal and the run record | replay test of a care round |
| Work of an earlier attempt, which the entry line proved | code: the guard on Attempt; the thread's check of `Run:` and `Launch key:` | guard test; `workflow-run.md` |
| A wake with nothing to do | code: no model runs | care decision test |
| A pull request behind its base | code | care write test; pilot |

**Sections "In a conductor run" that name the owner's yes**, each extended with the route that counts in a workflow run:

| Path | Section |
|---|---|
| `skills/milestone-breakdown/SKILL.md` | In a conductor run › Milestone close |
| `skills/milestone-breakdown/references/after-the-split.md` | Close the milestone: the pointer to that section, unchanged |
| `skills/task-publishing/SKILL.md` | In a conductor run › Milestone close |
| `skills/task-publishing/references/github-project.md` | Close a milestone: the order of writes, unchanged |
| `skills/task-run/references/close-run.md` | Steps 3 and 4, and step 7 for a restarted attempt |

**Writes this task adds**, each made only after the guard, with one test of the write and one of its refusal:
1. Update the pull request's branch.
2. Turn auto-merge on.
3. Turn auto-merge off.
4. Request a reviewer.
5. Signal a run that waits in care (tick).
6. Send the refresh message (tick).
7. Send the notice for a case that is still open after its care turn.
8. Send the notice that an answer to a close question did not count.

## Capabilities

### New Capabilities

None. Care and item runs extend the two workflow capabilities of #187 and #188.

### Modified Capabilities

- `conductor-workflow`: the run order gains care rounds, care turns and item runs; the step result gains the phase `care` and a done without a head; the owner question gains the consent rule of a close; the care pause is removed.
- `conductor-tick`: planning items and plan items are started, repaired and restarted; the tick wakes runs that wait in care and refreshes the review model of a planning thread; the owner table lets a merged run in care and a working item run end by themselves.
- `task-run-thread`: a workflow run has care turns, item runs, close runs and the refresh; the clean-merge exception holds for care, the apply recovery and arming again.

`conductor-triggers` changes only if the pilot shows that the run goes on too late after the checks end. The events for finished checks are then added to the shared hook registration and its check, with their own spec delta, before the merge.

## Impact

- **Code:** `src/conductor/`: new modules for the care decision, head coverage, the care loop, the item run and the refresh; changes in the task run, the tick's admission, Repair, reconcile, Stuck and restart, and the status output. The built files under `skills/project-conductor/assets/conductor/` are regenerated.
- **Workflow versions:** the versions of the task workflow and of the tick are raised, since both bodies change. Runs in flight on the pilot board are ended before the install.
- **Templates:** `care.md`, `planning.md`, `close.md`, `refresh.md`, `restart-planning.md` and `restart-close.md` exist and become used.
- **Skills:** `task-run`, `milestone-breakdown`, `task-publishing`, `project-conductor`. The old conductor's procedure keeps running live boards.
- **GitHub:** the agent's account must be able to update a branch and to switch auto-merge, which needs write access, as it has today.
- **Pilot:** the proofs on the scratch board are a gate before the merge. `raidenyn` approves, reviews and comments by hand there.
- **Dependencies:** none new.
- **Later task:** #190 moves onboarding and the live boards and removes the old conductor.
