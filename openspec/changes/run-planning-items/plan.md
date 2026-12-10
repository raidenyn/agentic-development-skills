# Run planning items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The conductor starts a Ready planning item as an item run that breaks the milestone down, publishes its tasks unasked and closes the item, and later settles its thread.

**Architecture:** Mostly documented procedure: the conductor's fences and texts in `skills/project-conductor/references/run-github.md` (tested by running the fences with `tests/support/doc-fence.mts`), the item-run protocol in `skills/task-run`, conductor-run sections in three breakdown skills, three decision-policy rows, and one hand-off value in `src/hooked-rules`.

**Tech Stack:** Markdown skills with bash/jq fences; Node 26 `node:test` integration tests (`.mts`, strict); TypeScript tool `src/hooked-rules` built by `pnpm run harness:update`.

**Spec:** `openspec/changes/run-planning-items/` — `design.md` (D1–D11), `specs/*/spec.md`, `brainstorm.md`, `tasks.md`; input: issue #47.

## Global Constraints

- Run an integration test file as `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>` (the isolate-home preload keeps tests out of the developer's home); "Run the test file" in any step means this command.
- No new Settings key, field, option or name; no file named `repo-unattended-run.md`; no new dependency.
- Run mark: only the hand-off value `item-closed` is added; any other unknown `handoff` stays invalid.
- `skills/project-conductor/SKILL.md` ends at 501 lines or fewer; `skills/task-run/SKILL.md` at 85 or fewer.
- A session without the run mark keeps every owner point of the breakdown skills unchanged.
- An outline is never started; a plan item still prints `skip plan-item`.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; bump `src/hooked-rules/tool.json` once (0.10.0 → 0.11.0).
- Conventional Commits; functions under Biome's complexity 15 / 80 lines.
- English; skill descriptions start "Use when", at most 1024 characters, no `<` or `>`.

## Review Focus

- A claimed planning item reaching Judge/Switch as a task (would switch an item run to the implement model) → Task 4 tests a report from a Planning item at the current attempt, an earlier attempt and with `blocked`.
- A closed task without a merged PR being settled by the new Settle branch → Task 5 tests a Feature item closed with `none`.
- The Start instruction's attempt paragraph leaking into the planning instruction for attempt 2 → Task 3 tests attempt 2's planning text holds its own paragraph and not "openspec/changes".
- A Restart of a planning item in `implement` launching the apply instruction → Task 6 tests the resume fence prints `stop an item run resumes only in plan, not implement`.
- The new filter starting an Outline because its branch moved → Task 2 tests `skip outline` on a Ready Outline.

---

### Task 1: Run-mark hand-off `item-closed`

**Files:**
- Modify: `src/hooked-rules/lib/run-mark.mts:29,136`, `src/hooked-rules/lib/run-mark.types.mts:3`, `src/hooked-rules/tool.json`
- Test: `src/hooked-rules/lib/run-mark.test.mts:123-131`, `src/hooked-rules/conductor-stop.test.mts:187-194`, `tests/integrations/hooked-rules/cli.test.mts` (the version pins)
- Modify (docs): `skills/agent-harness-hooked-rules/SKILL.md:249`, `skills/task-run/references/run-mark.md`

**Interfaces:**
- Produces: `Handoff = null | 'plan-reported' | 'waiting' | 'pr-armed' | 'item-closed'`; the mark command `jq --arg h item-closed '.handoff = $h'` used by Task 7.

- [ ] **Step 1:** In `run-mark.test.mts` "each handoff value parses", add `'item-closed'` to `handoffs`; in `conductor-stop.test.mts` "handed off passes", add `'item-closed'` to the loop list. Keep the `done` invalid case.
- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: both tests FAIL (`invalid run mark … handoff is not null, plan-reported, waiting, pr-armed`).
- [ ] **Step 3:** Add `'item-closed'` to `HANDOFFS` and to the `Handoff` type; update the `readRunMarkWithId` doc comment's list.
- [ ] **Step 4:** Run `pnpm run test:unit`. Expected: PASS.
- [ ] **Step 5:** Set `"version": "0.11.0"` in `src/hooked-rules/tool.json`; in `tests/integrations/hooked-rules/cli.test.mts` move the hooked-rules version pins `0.10.0` to `0.11.0` (the `entry.version` and lock assertions, the `use update to install 0\\.10\\.0` match and the test title "update install 0.10.0"), leaving `setLockVersion(r, 'hook-runtime', '0.10.0')` as it is: this is the pin every tool bump moves, not a weakened test. Run `pnpm run harness:update` and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/cli.test.mts`. Expected: PASS; rebuilt `skills/agent-harness-hooked-rules/assets/hooked-rules/lib/run-mark.mjs` and `.agents/harness/hooked-rules/lib/run-mark.mjs` contain `item-closed`.
- [ ] **Step 6:** Docs: `agent-harness-hooked-rules/SKILL.md` lists `item-closed` among `handoff` values; `task-run/references/run-mark.md`: `handoff` field lists `item-closed`, the hand-off command reads `--arg h <plan-reported|pr-armed|item-closed>`, the intro's "start or apply instruction" and `phase` line name the planning instruction (phase `plan`).
- [ ] **Step 7:** Commit `feat(hooked-rules): accept the run-mark hand-off item-closed`.

### Task 2: Ready filter and branch type for planning items

**Files:**
- Create: `tests/integrations/project-conductor/planning-item.test.mts`
- Modify: `skills/project-conductor/references/run-github.md` (Ready filter `not_ready`, reasons table; Claim › Writes branch fence and its prose line)

**Interfaces:**
- Consumes: `DOC`, `fenceStartingWith`, `runFence` from `tests/support/doc-fence.mts`.
- Produces: in `planning-item.test.mts`, a helper `boardItem(over: {phase?: string; status?: string; key?: string; author?: string; number?: number; title?: string}): object` building one `board.json` item in the shape the filter reads (Tasks 4 and 6 extend `over` with the claim fields — Run phase, Attempt, run thread, assignee, linked branch, `blocked` label — that `item()` in `judge.test.mts` sets; copy the fields from `openspec/changes/archive/*conductor-owns-the-board*/evidence/fixtures/board-two-repos.json`), and `repos.json` `{ "o/r": { "projectIds": ["p1"] } }`; later tasks add cases to this file.

- [ ] **Step 1:** Test `ready filter starts a planning item and skips outline, plan item, untrusted`: run the `cat > <work>/filter.jq` fence with `<agent>`=`agent-bot`, board of four Ready items `o/r#1` Planning (author `agent-bot`), `o/r#2` Outline, `o/r#3` with first line `<!-- plan: unattended-task-runs/m4-planning-items -->`, `o/r#4` Planning authored by `stranger`; assert `filter.txt` lines equal `o/r#1 start`, `o/r#2 skip outline`, `o/r#3 skip plan-item`, `o/r#4 skip untrusted`.
- [ ] **Step 2:** Test `branch rule gives chore for Planning`: select the fence with the escaped pattern `"jq -r '\\.\\[0\\] \\| \\(\\(\\.phase\\.name"` (`fenceStartingWith` builds a RegExp), run it with fill `{'<owner>':'o','<name>':'r','<issue>':'47','<branch>':'x'}` on `claim-o-r-47.json` (one item, title "Run a Ready planning item", number 47) for Phase Planning, Spike and Feature; assert `code` 0 and `out` `chore/47-run-a-ready-planning-item`, `chore/47-run-a-ready-planning-item`, `feat/47-run-a-ready-planning-item`.
- [ ] **Step 3:** Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/project-conductor/planning-item.test.mts`. Expected: FAIL: the filter prints `o/r#1 skip planning` and `o/r#4 skip planning` (today `not_ready` runs before trust), and the Planning branch case exits non-zero with empty output (jq's error goes to stderr); the `o/r#2` and `o/r#3` lines and the Spike and Feature branch cases are already as expected.
- [ ] **Step 4:** In `not_ready`, delete `elif (.phase | val) == "Planning" then "planning"`. Reasons table: replace the `planning`, `outline` row by `` `outline` | Phase Outline: an outline is never started. ``. Branch fence: `elif $p == "Spike" or $p == "Planning" then "chore"`; prose: "`chore` for Spike or Planning".
- [ ] **Step 5:** Run the test file. Expected: PASS.
- [ ] **Step 6:** Commit `feat(project-conductor): start a Ready planning item with a chore branch`.

### Task 3: The planning instruction

**Files:**
- Modify: `run-github.md` › Instructions (preamble; new `### Planning` after `### Start`), Claim › Writes step 6
- Test: `planning-item.test.mts`

**Interfaces:**
- Produces: the `text` fence starting `<c>rfc-breakdown within <c>task-run` (exact text in design D3, with its own attempt paragraph).

- [ ] **Step 1:** Test `planning instruction field lines equal the start instruction's`: take the `text` fences starting `<c>openspec-ff-change` and `<c>rfc-breakdown` via `fenceStartingWith(doc, …, 'text')`; fill `<c>`=`/`, `<repo>`=`o/r`, `<issue>`=`47`, `<attempt>`=`1`, `<branch>`=`chore/47-x`, `<board URL>`, `<conductor id>`, `<model.review cell, or none>`=`a/b#high`, `<reviewRounds>`=`5`, `<start review sentence>`=` Use a/b#high for review.`, `<restart sentences>`=``; assert the lines matching `/^(Issue|Launch key|Attempt|Branch|Board|Conductor thread|Review model|Review rounds): /` are equal arrays; the planning first line starts `/rfc-breakdown within /task-run` and ends `confirmation of its conditions. Use a/b#high for review.`; with `<start review sentence>`=`` it ends `confirmation of its conditions.`; the text has no `phase-done`; the attempt-1 text does not contain `This is attempt`, and `Load the task-run skill` starts its paragraph.
- [ ] **Step 2:** Test `planning instruction for attempt 2`: fill the planning template with `<attempt>`=`2` and `<restart sentences>` = the `text` fence starting `This is attempt <attempt>; the worktree's tasks folder` (filled, plus a blank line); assert the result holds `Attempt: 2`, `Launch key: o/r#47 attempt 2`, that paragraph, no `phase-done` and no `openspec/changes`. One doc assertion: the preamble sentence that defines `<restart sentences>` says "in the start instruction".
- [ ] **Step 3:** Run the test file. Expected: FAIL (`block not found: <c>rfc-breakdown`).
- [ ] **Step 4:** Add `### Planning` with the design D3 text; preamble: `<c>` from `.model.plan` "for Start and Planning"; `<restart sentences>` and `<attempt>` sentences say "in the start instruction", and Planning's attempt-2 paragraph is defined in its section; Claim write 6: `"message": "<the start instruction, or the planning instruction when Phase is Planning>"`; the sentence under write 6 ("The start instruction is in Instructions.") and Refresh › The decision ("the start instruction or a later refresh message") say "the start or planning instruction".
- [ ] **Step 5:** Run the test file, `restart-recovery.test.mts` and `refresh.test.mts` (they read the Instructions fences). Expected: PASS.
- [ ] **Step 6:** Commit `feat(project-conductor): send the planning instruction to a planning item`.

### Task 4: Judge and Stuck treat item-run reports as report-only

**Files:**
- Modify: `run-github.md` › Judge (`judge.jq` `route`, the sentence "A task is an item the filter does not call …", routes table), Switch row 8, Stuck "Reports come first" awk
- Test: `planning-item.test.mts` (pattern of `judge.test.mts`: `board.json`, `claims.json`, `filter.txt`, `stops.json`, `unreadable.txt`, `inbox-1.json`, then the `reports.jq` and `judge.jq` fences)

- [ ] **Step 1:** Tests `judge routes an item-run report report-only`: join the Collect fence (`cat > <work>/reports\\.jq`) and the Judge fence (`cat > <work>/judge\\.jq`) with `'\n'` into one `runFence` call, as `careScript` does in `switch-care.test.mts`, with fill `{'<agent>':'agent-bot','<conductor id>':'conductor','<trigger>':'m0'}` (add any further placeholder the fences hold) and the six fixture files of `judge.test.mts`; read the route from the first column of `judged.tsv` in `run.dir`. Cases: one item `o/r#47` Phase Planning, Run phase plan, Attempt 2, run thread `t2`, filter line `o/r#47 skip taken:assignee`; reports (a) from `t2` attempt 2 → `report-only item-run`; (b) from `t1` attempt 1 → `report-only item-run` (not `earlier-attempt`); (c) same as (a) with label `blocked` → `report-only item-run`. A Phase Feature copy of (a) still routes `check`.
- [ ] **Step 2:** Test `stuck lets a report-only item-run line pass`: run the fence starting `grep -qxF '<repo>#<issue>' <work>/unreadable.txt` (as `stuckSkip` in `restart-recovery.test.mts` does) with fill `{'<repo>':'o/r','<issue>':'47'}`, files `unreadable.txt` empty and `judged.tsv` one six-column tab-separated line `report-only item-run`, `o/r#47`, `m1`, `t2`, the line, `chore/47-x`; assert output `judge`.
- [ ] **Step 3:** Run the test file. Expected: FAIL.
- [ ] **Step 4:** In `route($i)`, right after the `$i == null or …not-task…` branch add `elif ($i.phase | val) == "Planning" then "report-only item-run"`; drop `"planning"` from that `IN(…)` and from the sentence under the fence; routes table adds `report-only item-run` ("an item run sends no phase report; nothing is switched"); Switch row 8 names it; awk pattern `^(recorded|superseded|earlier-attempt|handled|report-only item-run)$`, and the sentence under the Stuck fence ("The routes `recorded`, `superseded`, `earlier-attempt` and `handled` need no action of Advance") names `report-only item-run` too.
- [ ] **Step 5:** Run the test file and `judge.test.mts`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(project-conductor): answer an item run's report report-only`.

### Task 5: Settle a closed item run

**Files:**
- Modify: `run-github.md` › Settle › Per item step 2 (and the actions list)
- Test: `planning-item.test.mts`

**Interfaces:**
- Produces: two fences: the bash fence `gh issue view <issue> --repo <repo> --json state,stateReason > <work>/settle-issue-<f>.json; echo "exit $?"`, and a second fence starting `jq -r --arg phase '<Phase>'` printing `item-closed <reason>` or `none`. Both are written at column 0, not indented inside the list item: `fenceStartingWith` matches only column-0 fences (the Resume phase fence at `run-github.md:964` is the example).

- [ ] **Step 1:** Tests `settle verdict`: assert `fenceStartingWith(doc, "jq -r --arg phase '<Phase>'")` returns a body containing `settle-issue-<f>.json` and no `gh issue view` (no other fence starts with `jq -r --arg phase`; Stuck's `--arg phase '<Run phase>'` line is inside its `cat > <work>/stuck.jq` fence); run that second fence with fill `{'<Phase>': …, '<f>': 'o-r-47'}`, `<Phase>`=`Planning` on `settle-issue-o-r-47.json` `{"state":"CLOSED","stateReason":"COMPLETED"}` → `item-closed COMPLETED`; `NOT_PLANNED` → `item-closed NOT_PLANNED`; `{"state":"OPEN","stateReason":null}` → `none`; `<Phase>`=`Feature` closed → `none`.
- [ ] **Step 2:** Run. Expected: FAIL (`block not found`).
- [ ] **Step 3:** Add to step 2: on `none`, when the board item's Phase is Planning, `gh issue view <issue> --repo <repo> --json state,stateReason > <work>/settle-issue-<f>.json; echo "exit $?"` (non-zero: `unknown`), then, in its own fence, the design D5 `jq`; both new fences at column 0; `item-closed …` goes to step 4 with detail "item run closed without a pull request (<reason>)", skipping step 3; other Phases keep `none` with no call; no branch is deleted.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(project-conductor): settle the thread of a closed item run`.

### Task 6: Restart an item run

**Files:**
- Modify: `run-github.md` › Restart preconditions (forbidden list), Resume phase fence and its sentence "`plan` uses the plan model and the Start instruction", Restart writes › write 11 (sentence and launch message)
- Test: `planning-item.test.mts`; keep `restart-recovery.test.mts` passing

- [ ] **Step 1:** Tests: the fence starting `jq -r --arg branch '<branch>'` (as `resumePhase` in `restart-recovery.test.mts` runs it) with fill `{'<f>':'o-r-47','<branch>':'chore/47-x'}`, files `restart-o-r-47.json` (one item, Phase Planning) and `prs-o-r-47.json` `[]`: Run phase `plan` → `plan`; `implement` → `stop an item run resumes only in plan, not implement`; the filter fence on a claimed Planning item (Status In progress, assigned) → `o/r#47 skip not-ready`; the Restart preconditions sentence of the doc does not contain `` `planning` ``.
- [ ] **Step 2:** Run. Expected: FAIL on the `implement` case and the preconditions sentence; the others pass.
- [ ] **Step 3:** Fence: `(.[0].phase.name // "") as $kind` and a first branch `if $kind == "Planning" then (if $p == "" or $p == "plan" then "plan" else "stop an item run resumes only in plan, not \($p)" end) elif …`; preconditions list: `not-task`, `closed`, `plan-item` or `outline`; the Resume phase sentence and write 11 name "the planning instruction (its own attempt paragraph) for a Phase Planning item".
- [ ] **Step 4:** Run the test file and `restart-recovery.test.mts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(project-conductor): restart an item run in plan`.

### Task 7: project-conductor SKILL.md and the task-run item run

**Files:**
- Modify: `skills/project-conductor/SKILL.md` (Ready paragraph `:281`, Settle step 3 `:311`, Advance answer 8 `:340`, Start step 4 `:376`, Restart paragraph `:479`)
- Create: `skills/task-run/references/item-run.md`
- Modify: `skills/task-run/SKILL.md`, `skills/task-run/references/ask-owner-github.md` (Ask step 6, Answer step 5), `skills/task-run/references/care-github.md` (Routing › "Told apart", "Its own run"), `README.md` (`task-run` row)

**Interfaces:**
- Consumes: the planning instruction (Task 3), `item-closed` (Task 1).

- [ ] **Step 1:** Conductor `SKILL.md`, in place: Ready "whose Phase is not Outline"; Settle step 3 "None: nothing, except a closed planning item, whose thread is settled"; answer 8 adds "a report from an item run"; Start step 4 "start instruction, or the planning instruction for a planning item"; Restart "`plan` or empty, … the start or planning instruction; a planning item resumes only in plan". Run `wc -l skills/project-conductor/SKILL.md`. Expected: ≤ 501.
- [ ] **Step 2:** Write `item-run.md` with design D8 steps 1–11 and the rules of the `task-run-thread` requirements "Item run", "Item run: end" (state read retried once before a write then asked; unreadable or still open after step 7: repeat Replace outlines, ask if the close fails again), "Item run: questions", "Item run: tasks folder and restart", "Item run: trusted restored items", "Item run: review refresh".
- [ ] **Step 3:** `task-run/SKILL.md`, in place: description "…invokes openspec-ff-change, openspec-apply-change or rfc-breakdown within task-run (… or its planning instruction for a planning item) …"; field table note "the planning instruction has the Start fields"; Run mark's `handoff` sentence adds `item-closed`; Rules › Reviewer: the planning instruction's sentence covers the breakdown's independent review; Rules › "Only the two report lines": item-run exception (task-publishing writes, its own close, the dry-run comment); an `**Item.**` sentence appended to the end of the existing `**Start.**` line (no new line), linking `references/item-run.md` and saying a planning instruction follows it instead of the rest of Start; the field-table note goes into an existing sentence. Run `wc -l`. Expected: ≤ 85 (`delivery.test.mts` fails above 85).
- [ ] **Step 4:** `ask-owner-github.md`: Ask step 6 and Answer step 5 add "In an item run, write to the milestone's `00-plan.md` instead (carried into the full plan; before the folder exists, once it does)". `care-github.md`: "a start, apply or planning instruction" in "Told apart" and "Its own run". `README.md` `task-run` row adds "the item run of a planning item".
- [ ] **Step 5:** Run `node scripts/skills.mts validate` and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/task-run/care-auto-merge.test.mts tests/integrations/project-conductor/restart-recovery.test.mts tests/integrations/hooked-rules/delivery.test.mts`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(task-run): run a planning item as an item run`.

### Task 8: Breakdown skills in a conductor run

**Files:**
- Modify: `skills/task-publishing/SKILL.md`, `skills/task-publishing/references/github-project.md` (Before the first write), `skills/milestone-breakdown/SKILL.md`, `skills/rfc-breakdown/SKILL.md`, `skills/rfc-breakdown/references/outline-template.md` (planning item Steps 2, 4, 5, Done when)

- [ ] **Step 1:** Each `SKILL.md` gets `## In a conductor run` (after Rules, or before Output): "Applies when `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` exists; otherwise nothing here applies. Only the session that wrote the mark asks and publishes; a child returns its questions and findings." Then its owner points with actions from design D9 and the `task-run-thread` requirement "Breakdown owner points in a conductor run", each named by heading (task-publishing: approval, dry run + comment, Board, automation read and no Status moves; milestone-breakdown: review model, how a task is started, steps 3 and 5 and follow-up findings, step 8 replaced by the Superspec Review rule with `Review rounds`, step 9; rfc-breakdown: approval, Ready is the confirmation, Continue step 1, step 5 review), and "these win over owner waits written in a planning item's Steps".
- [ ] **Step 2:** `github-project.md` "Before the first write": one line "In a conductor run, see SKILL.md › In a conductor run instead of asking". `outline-template.md`: one sentence each in Steps 2, 4, 5 and Done when, e.g. Step 2 "In a conductor run, the item's Ready status is that confirmation."
- [ ] **Step 3:** Run `node scripts/skills.mts validate` and `grep -c "## In a conductor run" skills/{task-publishing,milestone-breakdown,rfc-breakdown}/SKILL.md`. Expected: PASS; `1` each.
- [ ] **Step 4:** Commit `feat(task-publishing): publish a breakdown unasked in a conductor run`.

### Task 9: Decision policy rows

**Files:**
- Modify: `tests/integrations/superspec-setup/reminder.test.mts:197,200`, `skills/superspec-setup/references/decision-policy.md`, `openspec/decision-policy.md`

- [ ] **Step 1:** In the test, `17` → `20` ("the twenty decision rows") and `6` → `9` ("nine conductor-run rows").
- [ ] **Step 2:** Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/superspec-setup/reminder.test.mts`. Expected: FAIL on the counts.
- [ ] **Step 3:** Add the three rows of design D10 / brainstorm KD13 (with the dry-run row's "and, in a restarted attempt, the earlier attempts' own work" and the record in the issue and the milestone's plan) after the last "In a conductor run" row, before "No row fits", identically in both files.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat(superspec-setup): add the breakdown rows of a conductor run to the policy`.

### Task 10: Checks and the PR's owner-point table

- [ ] **Step 1:** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate --all`, `pnpm run check`. Expected: all pass; fix and recommit what fails.
- [ ] **Step 2:** Add under "Decided without you" in `brainstorm.md` the table: owner point → skill section → `task-run-thread` requirement ("Breakdown owner points in a conductor run"), one row per point of the task's list, each section checked with `grep`; plus "Board automation is read from the repository's `project-ready` workflow, not from the board as the task words it: a board cannot show outside automation."
- [ ] **Step 3:** Commit `docs(run-planning-items): list the owner points and where each is handled`.
