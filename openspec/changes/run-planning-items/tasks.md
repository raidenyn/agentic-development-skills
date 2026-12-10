## 1. Run mark hand-off `item-closed` (hooked-rules)

- [x] 1.1 Add `item-closed` to the `src/hooked-rules` run-mark tests first (`run-mark.test.mts` "each handoff value parses", `conductor-stop.test.mts` "handed off passes"; the invalid `done` case stays), see them fail, then add it to `HANDOFFS` in `src/hooked-rules/lib/run-mark.mts`, to `Handoff` in `run-mark.types.mts` and to the `readRunMarkWithId` doc comment (design D7)
- [x] 1.2 Bump `src/hooked-rules/tool.json` 0.10.0 to 0.11.0, move the hooked-rules version pins of `tests/integrations/hooked-rules/cli.test.mts` with it, run `pnpm run harness:update`, and list `item-closed` in `skills/agent-harness-hooked-rules/SKILL.md` (the `handoff` list) and in `skills/task-run/references/run-mark.md`: the `handoff` field, the hand-off command's choice `<plan-reported|pr-armed|item-closed>`, and the "start or apply instruction" / `phase` lines, which name the planning instruction with phase `plan`

## 2. Conductor: start and claim a planning item (project-conductor)

- [x] 2.1 Create `tests/integrations/project-conductor/planning-item.test.mts` with the Ready filter fixture (Ready trusted untaken Planning item, Ready Outline, Ready plan item, untrusted Ready Planning item) and the branch-rule fixture (Planning, Spike, Feature); see the new cases fail (Planning `start`, Planning `chore`); the unchanged cases pass before and after (design D11)
- [x] 2.2 Ready filter in `skills/project-conductor/references/run-github.md`: drop the `planning` branch of `not_ready`; the reasons table keeps `outline` (never started) and `plan-item`; the branch fence maps Planning to `chore`, with its prose line (design D1, D2); the tests of 2.1 pass
- [x] 2.3 Add to `planning-item.test.mts` first the cases that fill Start and Planning and compare their field lines, first line, review sentence (with and without `model.review`) and the attempt-1 / attempt-2 restart paragraph; see them fail; then add the `### Planning` instruction text under Instructions with its own restart paragraph, the preamble's "for Start and Planning", scope the preamble's `<restart sentences>` and `<attempt>` sentences to the start instruction, and make Claim write 6 send it for a Phase Planning item (design D3)

## 3. Conductor: later steps of an item run (project-conductor)

- [x] 3.1 Add to `planning-item.test.mts` first the Judge cases (a report from a Planning item, an earlier attempt's report from it, a `blocked` Planning item) and the Stuck report-filter case; see them fail; then add the `report-only item-run` route to the `route` fence and drop `planning` from its not-a-task list and from the sentence under it ("A task is an item the filter does not call …"); the routes table and Switch row 8 name it; Stuck's awk pattern passes `report-only item-run` (design D4)
- [x] 3.2 Add to `planning-item.test.mts` first the Settle fence cases (COMPLETED, NOT_PLANNED, open, a Feature item); see them fail; then add the Phase Planning `none` branch to Settle step 2 with the issue re-read only for Phase Planning and its fence, no branch deletion; the failed read is `unknown` in prose, with no fixture (design D5)
- [x] 3.3 Add to `planning-item.test.mts` first the Resume phase fence cases (Planning in `plan`, Planning in `implement`), the claimed Planning item's filter line (`skip not-ready`) and an assertion that the preconditions sentence no longer lists `planning`; see the new cases fail (Planning in `implement`, the preconditions sentence); the unchanged cases pass before and after; then drop `planning` from the Restart preconditions' forbidden list, make the Resume phase fence read Phase from the snapshot (Planning: `plan` or stop), and name the planning instruction for a Phase Planning item in the Resume phase sentence ("`plan` uses the plan model and the Start instruction") and in write 11's sentence and launch, which uses the planning instruction's own restart paragraph for a Phase Planning item; `restart-recovery.test.mts` still passes (design D6)
- [x] 3.4 `skills/project-conductor/SKILL.md`: edit in place the Ready paragraph, Settle step 3, Advance answer 8, Start step 4 and the Restart paragraph; `wc -l` stays at or below 501 (design D1, design Risks)

## 4. task-run: the item run

- [x] 4.1 Write `skills/task-run/references/item-run.md` with steps 1 to 11 of design D8 and every rule of the `task-run-thread` requirements "Item run", "Item run: end" (read retried once before a write, then asked; still open or unreadable after step 7 repeats Replace outlines and asks when the close fails again), "Item run: questions", "Item run: tasks folder and restart", "Item run: trusted restored items" and "Item run: review refresh"
- [x] 4.2 `skills/task-run/SKILL.md`: description trigger, field-table sentence, the `handoff` values sentence of Run mark, Rules exceptions and Reviewer scope for the planning instruction, a `**Item.**` Hand-offs paragraph linking `item-run.md`; no net growth (85 lines) (design D8)
- [x] 4.3 `skills/task-run/references/ask-owner-github.md`: the item-run variant of Ask step 6 and Answer step 5; `references/care-github.md` › Routing, "Told apart" and "Its own run": "a start, apply or planning instruction" (design D8)
- [x] 4.4 `README.md`: the `task-run` row of the Skills table names the item run

## 5. Breakdown skills in a conductor run

- [x] 5.1 `skills/task-publishing/SKILL.md`: section "In a conductor run" (approval and dry-run waits, dry-run comment, board from `Board`, automation from the repository, no Status moves, child sessions); `references/github-project.md` › "Before the first write" points to it (design D9)
- [x] 5.2 `skills/milestone-breakdown/SKILL.md`: section "In a conductor run" (review model, how a task is started, questions of steps 3 and 5 and follow-up RFC findings, independent review replacing step 8 by the Superspec Review rule, step 9 tracker) (design D9)
- [x] 5.3 `skills/rfc-breakdown/SKILL.md`: section "In a conductor run" (approval, Ready as confirmation, Continue step 1 question, step 5 review); `references/outline-template.md`: a conductor-run sentence in the planning item's Steps 2, 4, 5 and "Done when" (design D9)

## 6. Decision policy rows

- [x] 6.1 In `tests/integrations/superspec-setup/reminder.test.mts` first change the pinned counts (17 to 20 decision rows, 6 to 9 conductor rows); see it fail; then add the three rows of design D10 to `skills/superspec-setup/references/decision-policy.md` and `openspec/decision-policy.md`, identical, before "No row fits"

## 7. Checks and the report

- [x] 7.1 Run `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate --all` and `pnpm run check`; fix what fails
- [x] 7.2 Write, for the pull request description, the table of the owner points of a breakdown run (point, skill section, `task-run-thread` requirement), check that each named section exists, and add the note that board automation is read from the repository, which differs from the task's "answered from the board"; record it in `brainstorm.md` under "Decided without you" so finalize copies it

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
