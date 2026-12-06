## 1. Test support

- [x] 1.1 Move the fence helpers of `tests/integrations/project-conductor/switch-care.test.mts` (`fenceStartingWith`, `runFence`, the `gh` stub) to `tests/support/doc-fence.mts`, with an optional fence language that defaults to `bash`, and no change of behaviour in its tests

## 2. Resume in the recorded phase (`skills/project-conductor/references/run-github.md`, Restart and Instructions)

- [ ] 2.1 Add the resume phase fence, the head read and the change folder fences (design D4) with tests: plan, empty, implement, care, closeout, no branch, pull requests open, closed, merged and none, one active, one archived and several folders
- [ ] 2.2 Change Restart preflight and preconditions to the model and the conditions of the resume phase, and the Restart intro, which says that it never runs as part of a wake
- [ ] 2.3 Change writes 2, 3, 7, 10 and 11 and the `## Restart` report (design D6), and test the restart comment with its `Reason:` line
- [ ] 2.4 Make the Apply text's last field `Change folder: <change folder>`, filled by Switch and by Restart (design D7), and test the filled line for an active and an archived folder

## 3. Dead threads (Repair)

- [ ] 3.1 Add the "Run thread" fence and change Repair's rows 6, 10 and 12 (design D2), with tests: live, missing, archived, another title, another error; and the remark "Repair stops an open item for it" in Settle step 1
- [ ] 3.2 Add the section "Automatic restart" with the gate fence and its order (design D5), with tests: attempts left, attempts used up, restart comment present, unfinished restart, "Attempt" empty, agent not assigned, owner took over; and the Step `Restart` in Stop without a report
- [ ] 3.3 Add `dead.txt` and `restarted.txt` (design D1): Advance's `report-only` answer for a dead item, and the Slots count by item, with tests: a listed and an unlisted item; a restarted item already in use, and one left `blocked` and unassigned

## 4. Stuck threads

- [ ] 4.1 Add the section `## Stuck` right after `## Switch` (its steps 1 to 6), with the skip fence and the stuck fence (design D3), and tests: running, pending request, care, 59 and 61 minutes, failed, background work, open report, unreadable reports

## 5. Skills and documents

- [ ] 5.1 Update `skills/project-conductor/SKILL.md`: the description (at most 1024 characters), the wake order, Repair, the new step Stuck, Advance, Start, Restart a task and the wake report (design D8)
- [ ] 5.2 Update `skills/task-run/SKILL.md` (design D7; at most 85 lines) and the `project-conductor` row of `README.md`

## 6. Checks

- [ ] 6.1 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass, and every link in the three changed skill files resolves

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
