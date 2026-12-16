# Close run

A thread that receives the **close instruction** runs its plan item as a **close run** by this reference, in place of the rest of Hand-offs › Start. It checks the milestone by `milestone-breakdown` › Close the milestone, asks the owner, and closes only on the owner's yes; it sends no phase report, and it ends with `item-closed` when its plan item is closed. `<rfc-slug>` and `<milestone-slug>` are the two parts of the plan marker, the plan item's first line `<!-- plan: <rfc-slug>/<milestone-slug> -->`; `<issue>` is the plan item's number and `<repo>` its `owner/name`. The close instruction's field lines are the Start fields.

In a workflow run it is an item run with the mark in phase `plan`: every stop or question for the owner is returned as `question`, every plain stop as `stopped`, the thread posts no question or answer comment and changes no label, and in place of `item-closed` it records `step-done` and returns `{"kind":"done","phase":"item"}` in the same cases and no other ([workflow-run.md](workflow-run.md#item-runs)).

After the mark, every stop or question for the person is asked by [Ask the owner](../SKILL.md#ask-the-owner), never a plain stop, except a failed follow-up write.

1. **Branch, skills, mark, default branch, tasks folder.** In this order, [item-run.md](item-run.md) steps 1 to 5. Step 1, the branch check, is as written. Step 2 checks only `milestone-breakdown` and `task-publishing`, also behind a plugin prefix such as `milestone-breakdown:milestone-breakdown`, and that each one's "In a conductor run" section holds a `### Milestone close` subsection: a missing skill, or an old copy without the subsection, is a plain stop before the mark, naming in the thread the skill to install or update. Steps 3 to 5 are as written, with `<rfc-slug>` and the tasks folder's default path `openspec/design/<rfc-slug>/tasks/` taken from the plan marker; an item restored from the tracker is checked by the conductor's trust rule as step 5 says.

2. **The check.** On attempt 2 or more, decide by step 7 first, and run the check only when step 7 does not take the yes as given. Run `milestone-breakdown` › [Close the milestone](../../milestone-breakdown/references/after-the-split.md#close-the-milestone), steps 1 to 4 and 6, against the code of the default branch, by its "In a conductor run" › `### Milestone close`. Run also the read-only check of `task-publishing` › [Close a milestone](../../task-publishing/SKILL.md#close-a-milestone) step 1: every child of the plan item closed as completed. Write nothing to the tracker.

3. **The question.** Ask by [Ask the owner](../SKILL.md#ask-the-owner) with the variant of [item-run.md](item-run.md) step 7: the question and answer comments on the plan item, `blocked` with a freed slot, `waiting` in the mark, and the entries in the milestone's `00-plan.md` in place of a brainstorm file. Close nothing before the answer; no timeout is consent. In a workflow run the question is returned as `question` with `step-question` recorded first; its text has the first line below as its very first line and holds everything below uncut. The run makes the issue comment and the label, while the thread posts no question or answer comment and changes no label and keeps the `00-plan.md` entries.

   **First line.** The question's first line, the comment's fourth (in a workflow run, the returned text's first line), is `Close question: <rfc-slug>/<milestone-slug>.` when the check finds the milestone done, and `Close check: <rfc-slug>/<milestone-slug> is not done.` when it does not. Any other question of a close run — a tracked tasks folder, an untrusted restored item, a failed state read, a repeated close failure — starts with neither line. A close run never parks: a coverage entry that needs a real device or account is a gap of a `Close check:`, with no `Parked:` line, and the home devices are not tried.

   **A `Close question:`** holds, in full:

   - the proposed closing entry as it would be added to "Changes to the plan" of `00-plan.md`, verbatim between a line `--- closing entry ---` and a line `--- end of closing entry ---`: its date, which is the day of the `Close question:` that showed it, a revised entry taking its own question's day, and which is not changed at the close; that the milestone is done; each coverage entry with its evidence; the contracts; the scaffolding; and what is carried forward and where;
   - work the RFC did not require here that is carried forward, and a closing entry already in "Changes to the plan" that this run did not write, which is named in the question, neither replaced nor read as a yes;
   - the next milestone and whether its planning item would become ready, or, when this is the last milestone, that the RFC is fully built;
   - the options (yes, close; change the entry; do not close, and what to do instead) with a recommendation.

   **A `Close check:`** names each gap — a coverage entry not delivered or "not checked", a missing contract, scaffolding left with no place named for its removal, a child of the plan item open or closed for another reason than completed, a carry-forward of RFC-required work without an approved follow-up RFC — and the options (a follow-up task the owner asks for, a follow-up RFC the owner approves, wait), with no entry to agree to. An answer of "wait" is followed by a new `Close check:` question, which is the wait.

4. **The answer.** After the answer handshake of [ask-owner-github.md](ask-owner-github.md#answer). In a workflow run an answer is a yes only when the answer message holds `Answered on the Workflows page: yes` and the answer is an unambiguous agreement; with `Answered on the Workflows page: no`, the answer is never a yes: close nothing, follow any other instruction in the answer as the bullets below say, and ask again.

   - **Yes**, an unambiguous agreement to the entry as shown (in a workflow run, only with `Answered on the Workflows page: yes`): go to step 5.
   - **A change to the entry:** apply it, check again where it touches the check, and ask again as a `Close question:` with the revised entry in full.
   - **Anything else:** follow it under `openspec/decision-policy.md` (a carry-forward of work the RFC requires still needs an approved follow-up RFC), then check and ask again. A follow-up task the owner asks for is created by [follow-up-github.md](follow-up-github.md) with [its close-run variant](#follow-up-in-a-close-run); the run then asks again with a `Close check:` question saying the milestone waits for it, and the owner answers once it has merged.
   - **Reads two ways:** ask again.

   The run never closes on its own; no timeout is consent.

5. **The close.** Run `task-publishing` › Close a milestone step 1 again; when it fails, ask, and write nothing. Then add the closing entry to `00-plan.md`'s "Changes to the plan" section, unless that section already holds it verbatim (a restarted attempt; a question record elsewhere in the file does not count); an earlier, different closing entry of this run in that section is replaced, and an entry is this run's when an agent `Close question:` comment on the plan item holds it verbatim between the marker lines. The entry's date is the day of the `Close question:` that showed it, and is not changed at the close. Before the body write, compare the plan item's current body with `00-plan.md` with this run's own entries left out on both sides (question and answer records, the closing entry), which is the baseline whether or not the entry was already added, so a restarted attempt needs no older copy: a difference left is a question, never overwritten. Read the plan item's state (`gh issue view <issue> --json state,stateReason`; a failed read is retried once, then asked, with no write), and when it is closed step 6 applies. Then `task-publishing` › Close a milestone by its "In a conductor run" › `### Milestone close`, in this order, each write only after the one before it succeeded: step 2 (the plan item's body), step 4 (the tracker milestone's close), step 3 (the plan item's close as completed, last), step 5 (the report only, with no Status move).

6. **The end.** Read the state again (`gh issue view <issue> --json state,stateReason`). In a workflow run, in the three closed bullets below `item-closed` is `step-done` by [run-mark.md](run-mark.md) with the `{"kind":"done","phase":"item"}` result; a failed read or an item still open after its close returns `question`, recording no `step-done`.

   - Closed as completed after the run's own close: record `item-closed` by [run-mark.md](run-mark.md) and end the turn; the thread's last message names what was closed and the planning items that became ready or still wait, or that the RFC is fully built.
   - Closed before the run's own close, for any reason: write nothing more, record `item-closed`, say in the thread that the item was closed before the run finished, and end the turn.
   - Closed for another reason after its own close: record `item-closed`, say the reason in the thread, and end the turn.
   - A failed read, or the item still open after its close: record no `item-closed`; repeat the close from its first step not yet true, and ask by Ask the owner when it fails again.

7. **A restarted attempt.** Attempt 2 or more continues from the tasks folder the reused worktree holds, and restores it only when it is gone. The owner's yes is taken as given only when all hold: the agent account's newest `Question from the task thread.` comment on the plan item is a `Close question:`; an agent `Answer from the task thread.` comment is newer than it and is the newest answer; and the plan item's body holds that question's entry verbatim under "Changes to the plan", since the body is written only after a yes. Then step 5 continues at its first step not yet true. Otherwise, also when a newer question of any other kind exists, the run checks and asks again. Attempt 1 never reads an existing entry as a yes. In a workflow run this holds as written, with its three conditions above (the newest question is a `Close question:`, the newest answer is an agent `Answer from the task thread.` comment newer than that question, and the closing entry is already in the plan item's body), also its yes taken from the issue, without a new answer message, because the run posts no answer that did not count.

8. **No report, no repository work.** Send no phase report, and make no commit, no push and no pull request. The board and issue writes are: the plan item's body, the tracker milestone's close, the plan item's close, the question and answer comments, the label `blocked`, and the follow-up writes the owner asked for. In a workflow run the run makes the question and answer comments and the label; the thread posts none and changes no label.

9. **A review refresh.** A [review refresh](../SKILL.md#review-refresh) sets `reviewModel` by the refresh command of [run-mark.md](run-mark.md) and changes nothing else: a close run has no review. It writes no brainstorm entry, and a mark that is `waiting` stays `waiting`. In a workflow run it is accepted by its form and follows [Refresh](workflow-run.md#refresh): in phase `plan` it changes only `reviewModel`, leaves `handoff` as it is, does no other work, returns no result and ends the turn; when the plan is finished (`handoff` is `step-done`) it changes nothing.

## Follow-up in a close run

[follow-up-github.md](follow-up-github.md), in its Order, changed so. `<plan issue>` is the run's own plan item, the `<issue>` of the intro.

1. **Read the keys.** The key's prefix is the plan marker's `<rfc-slug>/<milestone-slug>`, so the key is `<!-- task: <rfc-slug>/<milestone-slug>/<next> -->`, with `<next>` one above the highest number under it, and the plan item's milestone is read as step 1 says.
2. **Reuse, then create.** Before creating the issue, look for an issue under the prefix with the follow-up's title and reuse it, so a restarted attempt never creates it twice. Create it in the plan item's repository and tracker milestone, with the design constraints of the milestone plan: the RFC link and the milestone.
3. **Put it on the board.** Add it to the `Board:` board with Status Backlog, as step 3 says, and copy no Phase or Area: the plan item has none.
4. **Links.** Only the plan item is linked, and no other issue is. The follow-up is a sub-issue of the plan item, and the plan item is blocked by it, never the follow-up by the plan item:

   ```bash
   gh issue edit <plan issue> --repo <repo> --add-sub-issue <follow-up>
   gh issue edit <plan issue> --repo <repo> --add-blocked-by <follow-up url>
   ```

   Step 4's read-back checks instead that the plan item is the follow-up's parent and is blocked by it, each list holding `<follow-up>`:

   ```bash
   gh api --paginate "repos/<repo>/issues/<plan issue>/sub_issues?per_page=100" --jq '.[].number'
   gh api --paginate "repos/<repo>/issues/<plan issue>/dependencies/blocked_by?per_page=100" --jq '.[].number'
   ```

5. **Check the key.** Step 5 stays as written: read the keys again, and renumber a collision once; a second collision stops the run and asks the owner in this thread.
6. **Record it.** No pull request is opened. The follow-up is recorded in `00-plan.md` and in the next question, a `Close check:` that says it is in Backlog and starts when the board automation or the owner sets it Ready.

A failed write is a plain stop, as for any follow-up write.
