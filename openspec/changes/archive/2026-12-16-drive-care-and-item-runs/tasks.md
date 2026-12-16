Every code task is test-first: write the failing unit tests named by the spec scenarios, then the code. Unit tests use the fake driver, the fake GitHub caller and the injected clock, start no outside program and read no wall-clock time. The integration tests of 2.1 and 6.2 run real `git` and live in `tests/integrations/`. All source is in `src/conductor/`. Never edit `skills/project-conductor/assets/` by hand; run `pnpm run build`. Design sections are named D1 to D11.

## 1. Shared pieces

- [x] 1.1 Move the state helpers, the turn guard loop, the turn, the result routes, the question route and the takeover from `task-run.mts` to a new `turns.mts`, unchanged and as its own commit (D1). The existing tests prove it with no edit but import paths.
- [x] 1.2 Types and the step result: the phases `care` and `item`, `validateResult` for both, the waiting kind `care`, the optional `item` in the claim facts, and `told` and `refreshing` in the run record (specs "Step result", "Run record"). In `engine.mts` the marks of a wait are written and removed in recorded steps, with the test "Replay after an earlier hold".
- [x] 1.3 Templates and briefs for care, planning, close and refresh, the two restart paragraphs, and the line `Answered on the Workflows page: yes|no` in the answer message (spec "Message templates"). `care.md` tells the thread never to turn auto-merge on.

## 2. Care: reads and decision

- [x] 2.1 `lib/coverage.mts`: the covered head, with private refs that are always deleted; an integration test on a real repository for a clean merge, a conflict merge, a merge with an extra change and another branch (D3, spec "Covered head").
- [x] 2.2 `lib/pr.mts`: the full care read with the names the base requires, check results with name, link and completion time, each remark with its id, `behind_by` and the base tip; a failed read throws (D2, D4).
- [x] 2.3 `lib/care.mts` `decideCare`: one test per case and per action of spec "Care decision", with the keys, the tried heads and the handled cases.

## 3. Care: writes and the loop

- [x] 3.1 The guard refuses a taken-over attempt, from the run record and from the issue, including a run that was paused when the takeover was recorded and is then resumed (D6, spec "Guard before every write and turn").
- [x] 3.2 The four care writes, each with a test of the write, of a moved head, of a lost claim, of a board that names another server, of `blocked`, of a takeover and of a refusal (D5, spec "Care writes").
- [x] 3.3 `care-run.mts`: the rounds, the waits, the care marker, the care turn, its follow-up turns, the notice for a case still open, the question about auto-merge that stays on; remove the care pause and its tests' old expectations (D2, D4, specs "Care rounds", "Care turn"). One replay test of an interrupted round.
- [x] 3.4 The tick's care signal and the owner table's first row for a run in care (specs "Care signal", "Owner table").

## 4. Item runs

- [x] 4.1 Admission, look, facts, branch and the close run's guard for planning items and plan items (D7, specs "Look before claiming", "Guard before every write and turn").
- [x] 4.2 `item-run.mts`: the first turn, the routes in the phase `item`, the "Run thread" write with the issue already closed and Status Done, the check of its `done`; questions uncut, with `Resume in phase: plan.` (D7, specs "Item run", "Checks of a done result", "Owner question on the issue").
- [x] 4.3 The owner's yes for a close: the consent question, an answer with and without a session, the notice, the new ask, the takeover; `cli.mjs answer` refuses an answer to it (D8).
- [x] 4.4 Restart of an item run, only in `plan`, in the restart run and in the tick; steps 12 to 14 with the issue closed, and a restarted close run that asks after its body write (specs "Restart run", "Planning items and plan items").
- [x] 4.5 The tick: remove the skips in Start, Repair, Stuck, the owner's restart command and the status; the owner table's first row for an item run in an agent turn, with the four tests of D7.

## 5. Refresh

- [x] 5.1 The told cell written with the first plan or item brief, never by a guard replayed after the launch, and removed at the check of its `done`; the wait for the refresh turn before the first switch (D9, specs "Review cell and rounds travel unresolved", "Switch with a fresh session").
- [x] 5.2 `lib/refresh.mts` and its phase between Stuck and Start: the conditions, the message, the two marks, a failed send (spec "Refresh the review model of a planning run").
- [x] 5.3 Guard tests of this change's tick writes: the care signal, the refresh and the two new notices, each made and each refused after a change (spec "Tick writes are guarded").

## 6. Skill texts

- [x] 6.1 `workflow-run.md`: care turns, item runs and refresh; `run-mark.md` and `SKILL.md` where they name the phases or the messages (D11, the "Workflow run: …" specs).
- [x] 6.2 An integration test that runs the worktree commands of `workflow-run.md` on a real repository: a fast-forward, a kept local commit with every pushed sha unchanged, and an aborted conflict.
- [x] 6.3 The clean-merge exception, once in `care-github.md` as "A covered head", with a pointer from every place in the proposal's first list (spec "A covered head").
- [x] 6.4 `item-run.md`, `close-run.md`, `milestone-breakdown` and `task-publishing`: how each step ends in a workflow run and which yes counts (specs "Workflow run: item runs", "Breakdown owner points of a close in a conductor run").
- [x] 6.5 `board-thread.md`, and every text of the skill that says a workflow run does no care or no item run; none is left.

## 7. Install and pilot

- [x] 7.1 Raise the task workflow's version to 3 and the tick's to 2, run `pnpm run build`, and pass `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`.
- [x] 7.2 End the pilot board's open runs, install this branch's build, and record the installed versions.
- [x] 7.3 Pilot, care turns: a failed check fixed by a care turn, a comment and a review of `raidenyn` each found by the run, with the run ids and times.
- [x] 7.4 Pilot, auto-merge: with the approval withheld, push a commit to the armed pull request from outside the thread. The run turns auto-merge off, a care turn reviews the head, and the run turns it on again; each state is read back.
- [x] 7.5 Pilot, branch update: "require branches to be up to date" is set on the pilot's `main`; on a covered head that is not a draft, the owner switches auto-merge off by hand; the base moves; no update is made while the approval is missing; the owner approves; the run updates the branch with no model turn and no new review. Record the merge state GitHub reports and auto-merge read back as off before the update.
- [x] 7.6 Pilot, delay: the time between the end of the checks and the run going on, with the judgement. When it is too slow: add `check_run` and `check_suite` to the webhook filter, the hook registration, its check and `triggers-github.md`, with a `conductor-triggers` delta, and show the wake. After this or any other code change during the pilot, repeat 7.1, 7.2 and each proof the change affects.
- [x] 7.7 Pilot, long wait: one run waits in care for a day; record the journal's size and the time one wake takes. Settle 7.6 first: a reinstall needs every run to be ended and starts this wait again.
- [x] 7.8 Pilot, items: one planning item run to its published tasks and closed by its run, with the status T3 shows during its agent turn; a refresh sent to a running planning turn, with what it did.
- [x] 7.9 Write the pull request's report: each criterion with its evidence, the care parity table with one named passing test or record per row, the takeover window D6 names, the measurements of 7.6 and 7.7, and the list "Decided without you".

> Owner instruction of 2026-12-16 to complete the task now was recorded as waiving the full 24-hour wait in 7.7 and the repeat of the older-build 7.3/7.5 proofs that 7.6 would require after later code changes. The final build repeated the refresh proof (7.8) and recorded the long-wait baseline and one wake; the gap is stated in `verify.md`, `real-run.md` and the PR body.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
