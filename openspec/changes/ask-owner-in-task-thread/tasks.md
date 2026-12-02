## 1. Decision policy template

- [x] 1.1 Add to `tests/integrations/superspec-setup/reminder.test.mts` the assertions for the conductor rows (run mark, no size stop, ask in the task's T3 thread, `blocked` and slot, home devices and park, no timeout as consent), keep every existing phrase assertion, and move the row-count assertion from 10 to 14 (rows are added; report it in the PR); run it and see it fail
- [x] 1.2 Add the conductor sentence to the preamble and the four conductor rows to `skills/superspec-setup/references/decision-policy.md`, before "No row fits", leaving every existing row unchanged; run the test and see it pass
- [x] 1.3 Record an onboard copy into a throwaway repository (onboard Step 6's `cp` into an empty `openspec/`) and save `grep -c '^| In a conductor run'` (expected 4) and the `No row fits` last-row check to `evidence/onboard-policy.txt`

## 2. Conductor Slots

- [ ] 2.1 Write `evidence/board-slots.json`: two open keyed items assigned to the agent with a "Run thread", one labelled `Blocked`, and one keyed Ready candidate; plus `evidence/board-slots-overflow.json`, where the blocked item's labels overflow; plus `evidence/repos-slots.json` for the Ready filter
- [ ] 2.2 Change the in-use jq in `skills/project-conductor/references/run-github.md` › Slots to skip issues labelled `blocked` (lower-cased), keeping an issue whose labels overflow as in use, and add the rule sentence and the fixture's expected result
- [ ] 2.3 With `maxParallel=2`, run the Ready filter and the Slots commands on both fixtures: in use 1 and candidate `a/x#3` claimable on the first, in use 2 and no free slot on the overflow one; save the commands and output to `evidence/slots-output.txt`
- [ ] 2.4 Update the Slots line in `skills/project-conductor/SKILL.md` to say a `blocked` item is not in use

## 3. task-run ask handshake

- [ ] 3.1 Add the section "Ask the owner" to `skills/task-run/SKILL.md`: reading the issue's labels (already `blocked`?), the label lookup and create, the question comment, adding `blocked`, the mark's `waiting` and `question` write command, the question in the thread, the brainstorm entry (deferred until the change exists), and ending the turn; no timeout is consent
- [ ] 3.2 Add the answer steps: the answer comment, the newest stop-or-question check with its `gh api` command, removing `blocked` only when the question is newest and did not find the label already set (a failed read keeps it), the mark reset command, the answer in the brainstorm entry, and going on at once
- [ ] 3.3 Update the Rules ("Stop for the owner in this thread", and "Only the report line, and the follow-up" with the label as the second exception) and the Run mark section (`handoff` `waiting`, `question`)
- [ ] 3.4 Check the jq commands of 3.1 and 3.2 on a temp mark and sample comments JSON (question newest; stop newest; question with `Label blocked was already set.`; CRLF body; no marker; no mark file), and save the output to `evidence/handshake-commands.txt`

## 4. Checks and proof

- [ ] 4.1 Run `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate ask-owner-in-task-thread` and `pnpm run check`
- [ ] 4.2 Do one manual ask-and-answer run in a scratch repository by the new section, and save the transcript (comments, labels, mark) to `evidence/manual-ask-run.md`, citing the #38 test that a `waiting` mark ends the turn without being held (`src/hooked-rules/conductor-stop.test.mts`)

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
