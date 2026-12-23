Planning: detailed

# Keep care in review Implementation Plan

**Goal:** A ready pull request of a board task reaches its merge without the owner, also when GitHub moved its item to "In review" and its branch is behind.

**Architecture:** One predicate, `inWork`, decides for the whole conductor whether an item is in work. The agent's half is text and two commands in `task-run`'s `care-github.md`.

**Tech Stack:** TypeScript with erasable syntax, `node:test`, Markdown skills.

**Spec:** `specs/` and `design.md` in this change folder.

## Global Constraints

- "In progress" is compared exactly, "In review" without case. The preflight does not require "In review", and the conductor never writes it.
- The tick's conditions for a branch update do not change.
- `task-run`'s `SKILL.md` stays at 85 lines or fewer.
- No `tool.json` bump: the conductor has none. `dist/` and `.agents/harness/` are not edited.
- No replay of #208 and no live run.

## Review Focus

- The status changes to "In review" between the tick's read and its write: the check before the write accepts it (Task 1, fresh claim). The exact comparisons of a claim (`snapshot.mts`) and of a release (`still` in `repair.mts`) stay as they are: they guard against an edit in between.
- The option is spelled "In Review" (Task 1, predicate).
- A Status that only resembles it, or none: not in work (Task 1, predicate).
- A draft pull request on an item "In review": the branch is not updated (Task 1, thread table).
- A read fails: the agent does not take that for "not behind" or "no review missing" (Task 2).
- Someone pushes between the coverage check and the update: the new head is judged first (Task 2).
- The update is refused for another reason than a conflict: no local merge (Task 2).

---

## Task 1: Items in review are in work (tasks.md 1.1)

**Files:**
- Modify: `modules/execution/src/conductor/lib/items.mts`, and in the same folder `fresh-claim.mts`, `ready.mts`, `claim.mts`, `repair.mts`, `settle.mts`, `status.mts`, `sweep.mts`, `threads.mts`, `triggers.mts`
- Test: `items.test.mts`, `ready.test.mts`, `sweep.test.mts`, `threads.test.mts` in the same folder

**Interfaces:**
- Produces: `inWork(item: BoardItem): boolean` in `items.mts`, replacing `inProgress`; `countInWork(items: readonly BoardItem[]): number` in `ready.mts`, replacing `countInProgress` (also imported by `claim.mts`)
- Unchanged: `fields.inProgress`, the option id a claim writes

- [x] **Step 1: Write the failing tests**
  - `items.test.mts`, "an item is in work while it is In progress or In review": `inWork` is true for `In progress`, `In review`, `In Review`; false for `in progress`, `Ready`, `Backlog`, `Done`, `In reviews` and a null status.
  - `items.test.mts`, "the check before a write accepts an item in review": `freshItem` answers `ok: true` for `In review`, and for `Backlog` the reason `the item is not In progress or In review`.
  - `ready.test.mts`, "an item in review takes a slot": with `maxParallel` 1, one open item "In review" and one Ready, no start run is started and the Ready one's reason is `no free slot`.
  - `sweep.test.mts`: the state and notice entries of an item "In review" stay.
  - `threads.test.mts`, in "the upkeep": for an item "In review" that is behind, covered, green and idle, the branch is updated once; with a draft pull request it is not.
  - `threads.test.mts`: an item "In review" whose pull request is reviewed, green and unarmed gets one "continue" message after 60 minutes; an item moved to Backlog gets none and no write.
- [x] **Step 2: Run them and see them fail**

  Run: `node scripts/unit-tests.mts "modules/execution/src/conductor/lib/{items,ready,sweep,threads}.test.mts"`
  Expected: the new tests fail.
- [x] **Step 3: Implement**
  - Replace `inProgress` with `inWork` and `countInProgress` with `countInWork` in every caller, comments included.
  - `itemReason` in `fresh-claim.mts` uses `inWork`; its reason reads `the item is not In progress or In review`.
- [x] **Step 4: Run all the conductor's unit tests**

  Run: `node scripts/unit-tests.mts "modules/execution/src/**/*.test.mts"` and `pnpm run typecheck`
  Expected: pass; `grep -rn "'In progress'" modules/execution/src --include=*.mts --exclude=*.test.mts` shows only `items.mts`, `board.mts` and `snapshot.mts`.
- [x] **Step 5: Commit** `fix(execution): keep caring for a task whose item is in review`

## Task 2: The agent updates a branch that is behind (tasks.md 2.1)

**Files:**
- Modify: `modules/execution/skills/task-run/references/care-github.md`, `modules/execution/skills/task-run/SKILL.md` ("Watch the pull request")
- Test: `modules/execution/tests/integration/care-auto-merge.test.mts`

**Interfaces:**
- Produces: the section `### A branch behind its base`, linked from item 4 of "A care turn" and from "Before the first hand-off"

- [x] **Step 1: Write the failing tests** in `care-auto-merge.test.mts`
  - Item 4 links `#a-branch-behind-its-base` before it names the arming.
  - The section's fence, run with `runFence` for the judged head `<sha>`, calls `pr view 5 --repo o/r --json headRefOid,baseRefName,reviewDecision …` and then `api repos/o/r/compare/<sha>...main --jq .ahead_by`, with the base's name taken from the first answer and never filled into the script. It prints one line: `moved` for another head (and makes no compare call), `behind <count>`, `current` for a count of 0, or `review missing` for a decision other than empty or `APPROVED`. When either read fails, prints nothing or gives no number, it exits non-zero and prints nothing on stdout.
  - The section turns auto-merge off before the update call with `expected_head_sha`, says to record `waiting`, that a draft pull request is not updated, and that a missing review means no update.
  - The section says for `moved` and for a refused update to start the whole care turn again, with the worktree and the auto-merge check, not at item 1; and to ask after a second refusal.
  - "Before the first hand-off" says that a check re-run by marking the pull request ready is not waited for.
- [x] **Step 2: Run them and see them fail**

  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test modules/execution/tests/integration/care-auto-merge.test.mts`
- [x] **Step 3: Write the text**
  - Item 4: before arming auto-merge or leaving it on, make the check of the new section.
  - The new section, after "A covered head": when it applies (ready gate holds, head covered, pull request ready; never on a draft or during the implementation), the fence, and what each printed line means: `current` and `review missing` go on to arming (the tick updates after the approval), `moved` starts the whole care turn again (the worktree and the auto-merge check first), `behind` updates, and a failed fence is run once more, then asked. The update: auto-merge off and read back as before every push, then `gh api -X PUT repos/<repo>/pulls/<n>/update-branch -f expected_head_sha=<sha>`, watch, `waiting`, end the turn. A refusal, as the spec's "Refused branch update" says.
  - Step 4 of "Before the first hand-off": `waiting` also after such an update; a required check that the base branch enforces, that had passed on this head and that `gh pr ready` alone re-ran counts as passed, so go on with item 4 in the same turn.
  - `SKILL.md`, "Watch the pull request": record `pr-armed` or `waiting`, as `care-github.md` says.
- [x] **Step 4: Run the test file again.** Expected: pass.
- [x] **Step 5: Commit** `fix(execution): let the agent update a branch that is behind before auto-merge`

## Task 3: Documentation (tasks.md 3.1)

**Files:**
- Modify: `modules/execution/skills/task-run/SKILL.md` (the "Stop" bullet), `modules/execution/skills/project-conductor/SKILL.md` ("How an item is run", the settings row), `references/board-thread.md` (the `status` row, "leave a task alone"), `references/onboarding-github.md` (`maxParallel`, step 1 of "Moving from hidden runs")

- [x] **Step 1: Edit.** Where a text says how many items may be "In progress" or lists them, it says "In progress" or "In review". The two takeover sentences say: move the item to a Status other than "In progress" and "In review", or unassign the agent.
- [x] **Step 2: Check.** `wc -l modules/execution/skills/task-run/SKILL.md` prints at most 85; `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass.
- [x] **Step 3: Commit** `docs(execution): say that an item in review stays with the conductor`

Tasks 1 and 2 are independent. Task 3 describes both and comes last; the tree is green after each task.
