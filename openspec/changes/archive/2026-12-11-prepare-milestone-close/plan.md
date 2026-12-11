# Prepare a milestone close Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor starts a Ready plan item as an item run whose thread checks the milestone, asks the owner with the proposed closing entry, and closes the milestone only on the owner's yes.

**Architecture:** Documented procedure only: the conductor's fences and texts in `skills/project-conductor/references/run-github.md` (tested by running the fences with `tests/support/doc-fence.mts`), the close-run protocol in a new `skills/task-run/references/close-run.md`, and `### Milestone close` subsections in two breakdown skills. No TypeScript tool changes, so no `tool.json` bump.

**Tech Stack:** Markdown skills with bash/jq fences; Node 26 `node:test` integration tests (`.mts`, strict).

**Spec:** `openspec/changes/prepare-milestone-close/` — `design.md` (D1–D10), `specs/conductor-wake/spec.md`, `specs/task-run-thread/spec.md`, `brainstorm.md` (Key Decisions, Reconcile), `tasks.md`; input: issue #48.

## Global Constraints

- Run an integration test file as `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>`; "Run the test file" means this command.
- The plan-marker regex everywhere is `^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$`, applied to the first line written exactly as `(.body // "") | (split("\n")[0] // "") | rtrimstr("\r")` (D1).
- No new Settings key, field, option or name; no new dependency; `openspec/decision-policy.md` and its template unchanged.
- Planning items keep their behaviour; `planning-item.test.mts` changes only its mixed-board assertion (plan item `start`, and the test's title loses "plan item" from its skip list) and its Restart preconditions assertion (no `plan-item`). Its branch and Settle fence lookups must keep matching (D4, D6 keep those first lines), and its preamble assertion "`<restart sentences>` in the start instruction" stays true.
- `skills/project-conductor/SKILL.md` ≤ 501 lines; `skills/task-run/SKILL.md` ≤ 85 lines; descriptions start "Use when", ≤ 1024 characters, no `<` or `>`.
- A session without the run mark keeps every owner point of a close unchanged, with `task-publishing`'s hand-started write order.
- Conventional Commits; test functions under Biome's complexity 15 / 80 lines.

## Review Focus

- A plan item whose body is empty or has a `\r\n` first line → Task 1 tests the empty-body branch case and a `\r\n` plan marker printing `start`.
- A plan item still being judged a task by one reader (Judge → `act`, Settle → `none`) → Task 2 tests the Judge route and Settle kind for a plan item with `phase: null`.
- The close instruction gaining a review sentence when the board has a review cell → Task 2 tests the first line with `model.review` set.
- A restart attempt reading an old yes after a newer question → `close-run.md` step 7 wording, checked in Task 3 Step 3 against the spec scenarios of "Close run: restart".
- A hand-started close changing order → Task 4 keeps `github-project.md`'s fence as written and adds the conductor-run order as a separate paragraph.

**Tasks to `tasks.md`:** Task 1 = 1.1, Task 2 = 1.2 and 1.3, Task 3 = 2.1 and 2.2, Task 4 = 3.1, Task 5 = 4.1; each checkbox is ticked at its task's commit.

---

### Task 1: Ready filter, Repair scope and branch for plan items

**Files:**
- Create: `tests/integrations/project-conductor/plan-item.test.mts`
- Modify: `tests/integrations/project-conductor/planning-item.test.mts` (mixed-board case, ~line 92)
- Modify: `skills/project-conductor/references/run-github.md` (Ready filter `not_ready` ~400-401 and reasons table ~456-457; Repair scope prose ~492 and fence ~498; Claim › Writes branch prose ~808 and fence ~811-812)

**Interfaces:**
- Consumes: `DOC`, `fenceStartingWith`, `runFence`, `FenceRun` from `tests/support/doc-fence.mts`.
- Produces (in `plan-item.test.mts`, used by Task 2): `boardItem(over)` copied from `planning-item.test.mts` with `Over` gaining `noPhase?: boolean` (→ `phase: null`), `body?: string` (whole body, overrides key), `blockers?: Array<{ state: string }>` (→ `blockedBy`), `noContent?: boolean`; `filter(items)`; `PLAN = '<!-- plan: scratch-rfc/m1-greeting -->'`.

- [ ] **Step 1: Write the failing tests** in `plan-item.test.mts`:
  - `ready filter starts a plan item` — items (numbers 1–7): plan item Ready trusted untaken `noPhase` → `o/r#1 start`; same with `author: 'stranger'` → `o/r#2 skip untrusted`; `status: 'Backlog'` → `o/r#3 skip not-ready`; `blockers: [{ state: 'OPEN' }]` → `o/r#4 skip blocker-open`; plan marker with `phase: 'Outline'` → `o/r#5 skip outline`; body `PLAN + '\r\nplan'` → `o/r#7 start`. Assert `run.code === 0` and the exact lines.
  - Guards, each its own `test()`: `ready filter keeps a keyless issue not-task` (`body: 'no key here'` → `skip not-task`), `repair scope leaves a keyless issue` (assigned keyless issue → no line), `branch rule keeps feat for an empty body` (`body: ''`, Feature → `feat/15-r1-add-a-greeting-function`).
  - `repair scope takes a plan item` — run the fence starting `cat > <work>/repair-scope.jq` then the `jq -r --arg agent` line (fill `<agent>`), on: plan item assigned to `AGENT` with `runThread` → `repair`; plan item assigned and `labels: ['blocked']` → `skip blocked`. The fence prints nothing: read `repair-scope.txt` from `run.dir`, as `filter()` reads `filter.txt`.
  - `branch rule gives chore for a plan item` — reuse the branch fence lookup `jq -r '\.\[0\] \| \(\(\.phase\.name` (regex constant `BRANCH` as in `planning-item.test.mts`) on `[boardItem({ noPhase: true, body: PLAN, number: 30, title: 'Plan: M3 PR care and recovery' })]` → `chore/30-plan-m3-pr-care-and-recovery`.
  - In `planning-item.test.mts`, change the mixed-board expectation for the Ready plan item from `skip plan-item` to `start`.
- [ ] **Step 2: Run the test files** `plan-item.test.mts` and `planning-item.test.mts`. Expected: FAIL on the plan-item `start`, Repair and `chore` tests; the guards (keyless `not-task`, keyless Repair, empty-body `feat`), each in its own `test()` block, PASS.
- [ ] **Step 3: Change `run-github.md`** by D2 (remove the `plan-item` line; key check `(test(task) or test(plan)) | not`; drop the `plan-item` reasons row; `not-task` text "an issue without a task key or plan marker"), D3 (Repair fence and the two prose sentences) and D4's branch fence (first line kept, `$planitem` bound on the next line, `if $planitem then "chore" elif …`; prose "`chore` for Spike, Planning or a plan item").
- [ ] **Step 4: Run the two test files and `restart-recovery.test.mts`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(project-conductor): start a Ready plan item as an item run`.

### Task 2: Close instruction, Judge, Settle, Resume phase, Restart

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (Claim write 6 ~864 and ~871; Resume phase fence ~978-981 and sentence ~991; Restart preconditions ~1030; Restart launch ~1164, ~1185; Judge `route` ~1453-1455, the "A task is an item…" sentence ~1479, routes table ~1488; Switch row 8 ~1516; Refresh ~1721; Settle step 2 ~691-711; Instructions preamble ~2016-2028; new `### Close` after `### Planning`)
- Modify: `skills/project-conductor/SKILL.md` (lines ~281, ~289, ~311, ~376, ~479; in place)
- Modify: `tests/integrations/project-conductor/plan-item.test.mts`, `planning-item.test.mts` (preconditions case ~381)

**Interfaces:**
- Consumes: Task 1's `boardItem`, `PLAN`; `render`, `instructionFill`, `fieldLines`, `judgeScript`/`judgeRoute` copied from `planning-item.test.mts`.
- Produces: the close instruction text (D5), whose first line `<c>milestone-breakdown within <c>task-run: …` Task 3's `task-run` description names.

- [ ] **Step 1: Write the failing tests** in `plan-item.test.mts`:
  - `close instruction field lines equal the start instruction's` — render the `<c>milestone-breakdown` text fence and the `<c>openspec-ff-change` fence with `instructionFill('1', '')`: equal `fieldLines`; first line starts `/milestone-breakdown within /task-run`; first line ends `close nothing before the owner's yes in this thread.` both with `<start review sentence>` filled and empty (the fence has no such placeholder); no line starts `phase-done`; no `This is attempt`.
  - `close instruction for attempt 2` — paragraph found by `fenceStartingWith(doc, "This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there and restore", 'text')`, contains `A closing entry already in the plan item's body counts as the owner's yes only as task-run says.`; rendered text holds `Attempt: 2` and the paragraph.
  - `judge routes a plan item report report-only` — the copied Judge helpers (`judgeFiles`, `inbox`) take the issue number as a parameter instead of fixing 47; a claimed plan item (`noPhase`, `PLAN` body, assignee, runThread, runPhase `plan`, attempt 1, branch) with `phase-done o/r#1 attempt=1 phase=plan seq=1 head=<40 hex>` → `report-only item-run`.
  - `settle kind and verdict` — the kind fence (opening text `jq -r --arg r '<repo>' --argjson n <issue>`, fill `<repo>` `o/r`, `<issue>` the number) prints `Planning` for a `noPhase` plan item, `Planning` for `phase: 'Planning'`, `Feature` for Feature, an empty line for `noPhase` with `body: ''`; and, as a guard in its own `test()` (`settle verdict for Planning`), the verdict fence `jq -r --arg phase '<Phase>'` with `Planning` and `{"state":"CLOSED","stateReason":"COMPLETED"}` → `item-closed COMPLETED`.
  - `resume phase of a plan item` — the Resume fence (lookup as in `planning-item.test.mts`) on a `noPhase` plan item: `plan` → `plan`, `implement` → `stop an item run resumes only in plan, not implement`; guard in its own `test()` (`resume phase without content`): `[{ runPhase: { name: 'plan' } }]` → `plan`.
  - `restart preconditions list` — the doc holds ``must not be `not-task`, `closed` or `outline` `` and no `plan-item` in that sentence; in `planning-item.test.mts` change the expected list the same way.
- [ ] **Step 2: Run the test files.** Expected: new-behaviour tests FAIL; the guards (no-`content` Resume, verdict with `Planning`), each in its own `test()` block, PASS.
- [ ] **Step 3: Change `run-github.md`** by D5 (`### Close` with the exact first line, field lines, body and attempt paragraph; preamble: the `<attempt>` sentence names the start, planning or close instruction; command character "for Start, Planning and Close"; a sentence that the close instruction's `<restart sentences>` is its own paragraph in Close; the "start instruction" restart sentence unchanged) and D6 (Judge: `def firstline` copied from the filter into `judge.jq`, `IN("not-task", "closed", "outline")`, the item-run line with the plan test; routes table and Switch row 8 "a planning item or a plan item"; Settle kind fence at column 0 ending `# prints the Phase that the verdict fence takes`, step 2 prose "a planning item or a plan item"; Resume `$kind`; Restart preconditions text), and D4's prose: write 6's `message` (~864) `<the close instruction for a plan item; else the planning instruction when Phase is Planning; else the start instruction>`; Restart launch `message` (~1164) `<the resume phase's instruction; in plan, the close instruction for a plan item, else the planning instruction when Phase is Planning>`; ~1185 adds "or the [close instruction](#close) (its own attempt paragraph) for a plan item" after the planning clause; the `### Planning` intro (~2062) adds "and it is not a plan item"; Claim's (~871) and Refresh's (~1721) "start, planning or close instruction".
- [ ] **Step 4: Change `SKILL.md`** in place (Ready: "a task key or a plan marker"; Repair step 1; Settle step 3 "a closed planning or plan item"; Claim step 4 "or the close instruction for a plan item"; Restart paragraph "the start, planning or close instruction" and "a planning or plan item resumes only in plan"). Check `wc -l skills/project-conductor/SKILL.md` ≤ 501.
- [ ] **Step 5: Run `plan-item.test.mts`, `planning-item.test.mts`, `restart-recovery.test.mts`, `judge.test.mts`.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(project-conductor): send the close instruction to a plan item's run`.

### Task 3: The close run in `task-run`

**Files:**
- Create: `skills/task-run/references/close-run.md`
- Modify: `skills/task-run/SKILL.md` (lines 3, 10, 33, 79 and Ask the owner; in place), `references/item-run.md` (top), `references/run-mark.md` (lines 5, 9), `references/care-github.md` ("Told apart" ~76, "Its own run" ~78), `references/follow-up-github.md` (top), `references/ask-owner-github.md` (Park), `README.md` (`task-run` row), `.claude-plugin/marketplace.json` (`task-run` description)

**Interfaces:**
- Consumes: Task 2's close instruction; the subsection name `### Milestone close` that Task 4 adds (the skills check looks for it).
- Produces: the question first lines `Close question: <rfc-slug>/<milestone-slug>.` and `Close check: <rfc-slug>/<milestone-slug> is not done.`, the entry markers `--- closing entry ---` / `--- end of closing entry ---`.

- [ ] **Step 1: Write `close-run.md`**: an intro (who runs it, ends with `item-closed`), steps 1–9 of design D7 with every rule of the `task-run-thread` requirements "Close run" to "Close run: review refresh" (the list in `tasks.md` 2.1), then `## Follow-up in a close run` with all of D7's follow-up paragraph, including its commands: prefix from the plan marker; the key check (step 5 of `follow-up-github.md`) stays; sub-issue via `gh issue edit <plan issue> --repo <repo> --add-sub-issue <follow-up>` read back with `gh api --paginate "repos/<repo>/issues/<plan issue>/sub_issues?per_page=100" --jq '.[].number'`; the plan item blocked by it; step 4's first and second halves skipped and its read-back replaced; plan item's tracker milestone, `Board:` board, Status Backlog; no Phase/Area; constraints from the milestone plan; reuse by title; plain stop on a failed write; no pull request.
- [ ] **Step 2: Edit the other files** in place: `SKILL.md` description adds `milestone-breakdown` and "its close instruction for a plan item"; field sentence "the planning and close instructions have the Start fields"; Rules exception adds "in a close run, the writes of `task-publishing` Close a milestone"; `**Item.**` adds the close-run sentence; Ask the owner adds "a close run never parks ([close-run.md](references/close-run.md))"; trim words to stay ≤ 85 lines. `item-run.md` first line after the title: "A thread that receives the close instruction runs [close-run.md](close-run.md) instead." `run-mark.md`, `care-github.md`: "start, apply, planning or close instruction"; `phase` `plan` for the close instruction. `follow-up-github.md`: a close run follows [its variant](close-run.md#follow-up-in-a-close-run). `ask-owner-github.md` › Park: "A close run never parks ([close-run.md](close-run.md))." `README.md` row and `marketplace.json` description match.
- [ ] **Step 3: Check** `wc -l skills/task-run/SKILL.md` ≤ 85; `node scripts/skills.mts validate` 0 errors; walk the scenarios of "Close run: restart" against `close-run.md` step 7.
- [ ] **Step 4: Commit** `feat(task-run): run a close run that asks the owner before closing a milestone`.

### Task 4: Breakdown skills

**Files:**
- Modify: `skills/milestone-breakdown/SKILL.md` (In a conductor run, before `## Output`), `skills/milestone-breakdown/references/after-the-split.md` (Close the milestone), `skills/task-publishing/SKILL.md` (In a conductor run, after "Status moves"), `skills/task-publishing/references/github-project.md` (Closing a milestone, after the fence's paragraph ~335)

**Interfaces:**
- Produces: the heading `### Milestone close` in both skills (Task 3's skills check).

- [ ] **Step 1: Add the subsections** by D8 and the requirement "Breakdown owner points of a close in a conductor run": `milestone-breakdown` (step 5's agreement is the close run's question and the owner's yes; "not checked" entries, device entries (never parked) and carry-forwards without an approved follow-up RFC are gaps; step 6's next milestone, or the RFC fully built, in the question and the last message; the owning session asks); `task-publishing` (the yes is "the person agreed" and the "Dry run first" agreement, no second wait; order 1, 2, 4, 3; a failing step 1 is a question; step 5 moves no Status; automation read from the plan item's repository). `after-the-split.md` › Close the milestone: one line "In a conductor run, see SKILL.md › In a conductor run › Milestone close." `github-project.md`: a paragraph "In a conductor run, run the writes in this order, each only if the one before it succeeded: the body edit, the milestone `PATCH`, then `gh issue close <plan issue number> --repo <repo> --reason completed` on its own", fence unchanged.
- [ ] **Step 2: Run** `node scripts/skills.mts validate`. Expected: 0 errors.
- [ ] **Step 3: Walk the scenarios.** For every scenario of the `task-run-thread` requirements "Close run" through "Close run: review refresh" and "Breakdown owner points of a close in a conductor run", find the sentence of `close-run.md` or a `### Milestone close` subsection that produces its THEN; fix any gap.
- [ ] **Step 4: Commit** `feat(milestone-breakdown): close a milestone on the owner's yes in a conductor run`.

### Task 5: Checks and evidence

- [ ] **Step 1: Run** `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate --all`, `pnpm run check`. Expected: all pass.
- [ ] **Step 2: Confirm** `wc -l` (project-conductor `SKILL.md` ≤ 501, task-run `SKILL.md` ≤ 85) and the `task-run` description length < 1024.
- [ ] **Step 3: Record the contract check** in `brainstorm.md` under "Decided without you": for Items, Ready and guards, Claim, Instruction, Phases, End and Waiting, the `run-github.md` / `task-run` section that holds it, for planning items and plan items.
- [ ] **Step 4: Commit** `docs(openspec): record the item-run contract check`.
