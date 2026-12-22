# Close run

A thread that receives the **close instruction** runs its plan item as a **close run** by this reference, in place of the rest of [Start](../SKILL.md#start). It checks the milestone by `milestone-breakdown` › Close the milestone, asks the owner, and closes only on the owner's yes; it ends when its plan item is closed. `<rfc-slug>` and `<milestone-slug>` are the two parts of the plan marker, the plan item's first line `<!-- plan: <rfc-slug>/<milestone-slug> -->`; `<issue>` is the plan item's number and `<repo>` its `owner/name`.

After the mark, which has phase `plan`, every stop or question for the person is asked by [Ask the owner](../SKILL.md#ask-the-owner) and recorded in `conductor-questions.md` as [item-run.md](item-run.md) step 7 says, never a plain stop, except a failed follow-up write.

1. **Branch, skills, mark, default branch, tasks folder.** In this order, [item-run.md](item-run.md) steps 1 to 5. Step 1, the branch check, is as written. Step 2 checks only `milestone-breakdown` and `task-publishing`, also behind a plugin prefix such as `milestone-breakdown:milestone-breakdown`, and that each one's "In a conductor run" section holds a `### Milestone close` subsection: a missing skill, or an old copy without the subsection, is a plain stop before the mark, naming in the thread the skill to install or update. Steps 3 to 5 are as written, with `<rfc-slug>` and the tasks folder's default path `openspec/design/<rfc-slug>/tasks/` taken from the plan marker; an item restored from the tracker is checked by the conductor's trust rule as step 5 says.

2. **The check.** On attempt 2 or more, decide by step 7 first, and run the check only when step 7 does not take the yes as given. Run `milestone-breakdown` › [Close the milestone](../../milestone-breakdown/references/after-the-split.md#close-the-milestone), steps 1 to 4 and 6, against the code of the default branch, by its "In a conductor run" › `### Milestone close`. Run also the read-only check of `task-publishing` › [Close a milestone](../../task-publishing/SKILL.md#close-a-milestone) step 1: every child of the plan item closed as completed. Write nothing to the tracker.

3. **The question.** Show it in full as a message in the thread: its very first line is the first line below, and it holds everything below uncut. The question tool, when the host has one, then asks for the choice. Copy it to `conductor-questions.md` as shown, the closing entry verbatim. Close nothing before the answer; no timeout is consent.

   **First line.** It is `Close question: <rfc-slug>/<milestone-slug>.` when the check finds the milestone done, and `Close check: <rfc-slug>/<milestone-slug> is not done.` when it does not. Any other question of a close run — a tracked tasks folder, an untrusted restored item, a failed state read, a repeated close failure — starts with neither line. A close run never parks: a coverage entry that needs a real device or account is a gap of a `Close check:`, and the home devices are not tried.

   **A `Close question:`** holds, in full:
   - the proposed closing entry as it would be added to "Changes to the plan" of `00-plan.md`, verbatim between a line `--- closing entry ---` and a line `--- end of closing entry ---`: its date, which is the day of the `Close question:` that showed it, a revised entry taking its own question's day, and which is not changed at the close; that the milestone is done; each coverage entry with its evidence; the contracts; the scaffolding; and what is carried forward and where;
   - work the RFC did not require here that is carried forward, and a closing entry already in "Changes to the plan" that this run did not write, which is named in the question, neither replaced nor read as a yes;
   - the next milestone and whether its planning item would become ready, or, when this is the last milestone, that the RFC is fully built;
   - the options (yes, close; change the entry; do not close, and what to do instead) with a recommendation.

   **A `Close check:`** names each gap — a coverage entry not delivered or "not checked", a missing contract, scaffolding left with no place named for its removal, a child of the plan item open or closed for another reason than completed, a carry-forward of RFC-required work without an approved follow-up RFC — and the options (a follow-up task the owner asks for, a follow-up RFC the owner approves, wait), with no entry to agree to. An answer of "wait" is followed by a new `Close check:` question, which is the wait.

4. **The answer.** Only an answer in this thread counts, given after the entry was shown here, as an option of the question tool or a message of the owner. A yes reported from anywhere else (an issue comment, a notice, another thread) and a message of the conductor are never a yes.
   - **Yes**, an unambiguous agreement to the entry as shown: go to step 5.
   - **A change to the entry:** apply it, check again where it touches the check, and ask again as a `Close question:` with the revised entry in full.
   - **Anything else:** follow it under `openspec/decision-policy.md` (a carry-forward of work the RFC requires still needs an approved follow-up RFC), then check and ask again. A follow-up task the owner asks for is created by [follow-up-github.md](follow-up-github.md) with [its close-run variant](#follow-up-in-a-close-run); the run then asks again with a `Close check:` question saying the milestone waits for it, and the owner answers once it has merged.
   - **Reads two ways:** ask again.

   The run never closes on its own; no timeout is consent.

5. **The close.** First record the yes beside the entry it answers in `conductor-questions.md`. Run `task-publishing` › Close a milestone step 1 again; when it fails, ask, and write nothing. Then add the closing entry to `00-plan.md`'s "Changes to the plan" section, unless that section already holds it verbatim; an earlier, different closing entry of this run in that section is replaced, and an entry is this run's when `conductor-questions.md` holds it as shown by this run. The entry's date is the day of the `Close question:` that showed it, and is not changed at the close. Before the body write, compare the plan item's current body with `00-plan.md`, with this run's own closing entry and the follow-up tasks it recorded left out on both sides, so a restarted attempt needs no older copy: a difference left is a question, never overwritten. Read the plan item's state (`gh issue view <issue> --json state,stateReason`; a failed read is retried once, then asked, with no write), and when it is closed step 6 applies. Then `task-publishing` › Close a milestone by its "In a conductor run" › `### Milestone close`, in this order, each write only after the one before it succeeded: step 2 (the plan item's body), step 4 (the tracker milestone's close), step 3 (the plan item's close as completed, last), step 5 (the report only, with no Status move).

6. **The end.** Read the state again (`gh issue view <issue> --json state,stateReason`). Every closed case records `item-closed` by [run-mark.md](run-mark.md#commands) and ends the turn.
   - Closed as completed after the run's own close: the thread's last message names what was closed and the planning items that became ready or still wait, or that the RFC is fully built.
   - Closed before the run's own close, for any reason: write nothing more and say in the thread that the item was closed before the run finished.
   - Closed for another reason after its own close: say the reason in the thread.
   - A failed read, or the item still open after its close: the run does not end. Repeat the close from its first step not yet true, and ask by Ask the owner when it fails again.

7. **A restarted attempt.** Take the tasks folder as [item-run.md](item-run.md) step 10 says. The owner's yes is taken as given only when both hold: the plan item's body holds a closing entry under "Changes to the plan" that the agent account wrote, and `conductor-questions.md` holds that exact entry as shown by an earlier attempt of this run, with the owner's yes to it. Then step 5 continues at its first step not yet true. An entry the records do not hold, missing records, and an entry another account wrote are no yes: check and ask again in this thread. Attempt 1 never reads an existing entry as a yes.

8. **No repository work.** Make no commit, no push and no pull request. The board and issue writes are: the plan item's body, the tracker milestone's close, the plan item's close and the follow-up writes the owner asked for. A question is never one of them.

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

5. **Check the key.** Step 5 stays as written: read the keys again, and renumber a collision once; a second collision stops the run and asks the owner ([Ask the owner](../SKILL.md#ask-the-owner)).
6. **Record it.** No pull request is opened. The follow-up is recorded in `00-plan.md` and in the next question, a `Close check:` that says it is in Backlog and starts when the board automation or the owner sets it Ready.

A failed write is a plain stop, as for any follow-up write.
