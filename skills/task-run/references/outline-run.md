# Outline run

A thread that receives the **outline instruction** runs its outline item as an **outline run** by this reference, in place of the rest of [Start](../SKILL.md#start). An outline is a placeholder for a milestone that was not broken down yet; it is never implemented. When it is Ready, its milestone's breakdown should already have replaced it, so the run finishes the outline's part of `task-publishing` › [Replace outlines](../../task-publishing/SKILL.md#replace-outlines) or asks the owner. It ends when the outline is closed. `<issue>` is the outline's number, `<repo>` its `owner/name`, and `<rfc-slug>/<milestone-slug>` the first two parts of its key.

After the mark, which has phase `plan`, every stop or question for the person is asked by [Ask the owner](../SKILL.md#ask-the-owner) and recorded as [item-run.md](item-run.md) step 7 says, never a plain stop.

1. **Branch, skills, mark, default branch, tasks folder.** In this order, [item-run.md](item-run.md) steps 1 to 5. Step 2 checks only `task-publishing`, also behind a plugin prefix such as `task-publishing:task-publishing`, and that it holds its "In a conductor run" section. Steps 3 to 5 are as written, with `<rfc-slug>` from the outline's key; an item restored from the tracker is checked by the conductor's trust rule as step 5 says.

2. **Read.** Read the outline (`gh issue view <url> --comments`, with its blocker links, its parent and its state) and its milestone's plan: the plan item, the parent of the outline, and `00-plan.md` of the milestone in the tasks folder. The plan's replacement table names, for each outline key, the keys of the tasks that replace it and, for each item the outline blocks, the task that blocks it from now on.

3. **Ask when the plan does not settle it.** Ask the owner and write nothing to the tracker when the milestone was not broken down yet (its plan is still an outline plan, or its planning item is open), when the replacement table is missing, leaves this outline out, or leaves out an item the outline blocks, or when a replacing task is not published yet. Never guess the replacing tasks.

4. **Replace.** With the table naming this outline's replacing tasks, all published, do this outline's part of Replace outlines, as `task-publishing`'s "In a conductor run" section says and in this order, each step only when it is not yet true: step 2's blocker links from the table for every item the outline blocks, read back; step 3, the outline's blocker links to everything it blocked, the plan item included, removed, its own blockers kept; step 4, the outline detached from the plan item; step 5, the outline closed as "not planned" with the comment that links the tasks that replace it. Publish nothing else, change no other item's body, and close no planning item.

5. **No repository work.** Change no code, and make no commit, no push and no pull request. The only tracker writes are those of step 4.

6. **The outline's state.** Read it before the first tracker write and after step 5: `gh issue view <issue> --json state,stateReason`. A closed outline ends the run: record `item-closed` by [run-mark.md](run-mark.md#commands) and end the turn, whatever the close reason; say in the thread when it was closed before the run's own step 5. A read that fails, or an outline still open after step 5, is retried once, then asked by Ask the owner, and the run does not end.

7. **A restarted attempt.** Attempt 2 or more reads the outline's blocker links, parent and state again and continues at the first step of step 4 that is not yet true.
