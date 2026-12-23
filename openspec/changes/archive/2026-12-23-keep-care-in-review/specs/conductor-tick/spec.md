## MODIFIED Requirements

### Requirement: Parallel limit and Start
The tick and the start run SHALL apply conductor-rules' "Ready rule", "Items that are not tasks", "Waiting for Ready is reported", "Trusted issues only", "Taken items are left alone" (with "fork pull requests") and "Parallel limit: start order" as written there. The slots in use SHALL be the number of open, unarchived issues on the board whose Status is "In progress" or "In review" (conductor-rules, "An item in review counts as in progress"), and nothing else: assignees, labels, threads, runs and whether a task waits for an answer SHALL NOT change the count. While it is below `maxParallel`, the tick SHALL start one start run per Ready item with the Run key, counting each started run at once. The start run counts again inside the lock ("Admission inside the board's lock" of `conductor-workflow`), so a run that is queued when another tick counts cannot exceed the limit.

A run key that has an unfinished run, or a run a person cancelled, SHALL start nothing; when all its runs ended otherwise, the next `try` is started. After a cancel the task is started again only on a new Ready stamp. A failed run lookup SHALL start nothing on this tick. A Ready item whose claimed branch exists locally or in a worktree on this machine SHALL be refused by the tick itself, before it takes a slot: it is one notice, and the next item in the order is judged. A Ready, trusted item run without a run line SHALL be refused in the same way, reported as `no-run-line` (conductor-rules, "The skill an item names"). A Ready item whose start runs ended `stopped` two times or more in the last 24 hours, under whatever Ready stamp, SHALL NOT be started before a pause after the last of them has passed: 10 minutes after two, doubled with each further one, at most an hour. It takes no slot, the next item in the order is judged, and the result names the time of the next try. A tick started by hand for that very item does not wait. An issue hint of a tick started by hand SHALL NOT change the start order; it only selects what the tick's result reports first: whether that issue was started and, when not, why.

#### Scenario: Limit reached
- **WHEN** `maxParallel` is 2, two open items are "In progress" and a third is Ready
- **THEN** nothing is started

#### Scenario: Task in review
- **WHEN** `maxParallel` is 1 and the one task in work is "In review" with an open pull request
- **THEN** nothing is started until it is merged, closed or moved to another Status

#### Scenario: Task that waits for an answer
- **WHEN** `maxParallel` is 1 and the one item "In progress" has a thread that waits for the owner's answer
- **THEN** nothing is started

#### Scenario: Item moved by hand
- **WHEN** `maxParallel` is 1 and the owner moves the item "In progress" to Backlog while its thread is still open
- **THEN** the next Ready task is started

#### Scenario: Item the owner works on
- **WHEN** `maxParallel` is 1 and the owner set an item "In progress" and assigned it to themselves
- **THEN** nothing is started

#### Scenario: Merged task not moved
- **WHEN** a closed issue still shows Status "In progress"
- **THEN** it takes no slot

#### Scenario: First Ready task cannot start here
- **WHEN** one slot is free, the first Ready task's branch is left in a local worktree and a second task is Ready
- **THEN** the second task is started, and the board thread gets one notice for the first

#### Scenario: Item without a run line
- **WHEN** one slot is free, the first Ready item is a planning item without a run line and a task is Ready after it
- **THEN** the task is started, and the board thread gets one notice for the planning item

#### Scenario: Start keeps failing
- **WHEN** one slot is free, T3 refused to open a thread for the first Ready task twice in the last ten minutes, each start's claim was released, and a second task is Ready
- **THEN** the second task is started, and the result says when the first is tried again

#### Scenario: Run queued behind another tick
- **WHEN** `maxParallel` is 1, a tick started a run that has not executed yet, and a second tick starts a run for another Ready task
- **THEN** the run that gets the lock second ends `skipped` with "no free slot"

#### Scenario: Refused run retried
- **WHEN** a run under the plain key ended `skipped` with "no free slot" and a slot is free on a later tick
- **THEN** the tick starts the task with `<run key> try 2`

#### Scenario: Cancelled before the claim
- **WHEN** a person cancelled a run before its first claim write and the task is still Ready with the same stamp
- **THEN** no tick starts it again; after the owner moves it away and back to Ready, the next tick starts it

#### Scenario: Hint on the second Ready task
- **WHEN** two tasks are Ready, one slot is free, and a hand start names the second in the start order
- **THEN** the first is started, and the result says the named task waits for a free slot

#### Scenario: Hint on a task that is not Ready
- **WHEN** a hand start names an issue whose Status is Backlog
- **THEN** the tick starts nothing for it and the result says why

### Requirement: Thread table
For every open board item with Status "In progress" or "In review" that is assigned to the agent and has a "Run thread", the tick SHALL read the thread with `t3` and, for a task, the branch and its pull request with `gh`, and act by the first row that holds. The decision SHALL be one pure function of these facts and the time.

| Row | The tick finds | It does |
|---|---|---|
| `gone` | The thread is confirmed missing or archived, or is a hidden workflow thread of an earlier version | One notice with the restart command |
| `unknown` | A fact cannot be read | Nothing; a line in the result |
| `foreign` | The thread is live but not the item's own (`conductor-workflow`, "Switch run: the switch", step 1) | One notice that names the thread and what does not fit; the owner corrects "Run thread" |
| `busy` | The thread runs, waits for the owner's answer, or has background work | Nothing, for as long as it takes |
| `switch` | A task in Run phase `plan` whose thread already holds the apply instruction, or that has no open pull request and passes the plan check, both as `conductor-workflow`'s "Switch run: the switch" says | Starts the switch run, on every tick that finds it and no unfinished switch run |
| `needs` | A task with an open pull request that needs its agent | One "continue" message naming the need, then one notice |
| `failed` | The thread's newest turn failed | One "continue" message, then one notice |
| `waits` | A task with an open pull request that only waits: for checks, an approval, or its merge | Nothing |
| `quiet` | None of these | One notice, no message to the thread: it may have asked in plain text |

A pull request needs its agent when it is open and one of these holds: a required check failed or was cancelled; it has a conflict; its required checks passed and it is a draft; its required checks other than `head-review` passed and its head is not covered (`conductor-workflow`, "Covered head"); a review or comment by an account with write access, other than the agent's own, is unanswered; or its head is covered, its required checks passed, it is mergeable and auto-merge is off.

Whether a comment is unanswered SHALL be read from GitHub alone, never from the thread's times. A comment in a review thread is answered when that thread is resolved or holds a later comment of the agent. A comment on the pull request, and a review with a text of its own, is answered by a later comment of the agent on the pull request. A review without text counts only by its comments.

For a `foreign` thread the tick SHALL send nothing and write nothing else: no "continue", no switch, no link and no upkeep.

An item that is neither "In progress" nor "In review", or not assigned to the agent, is the owner's: the tick SHALL do nothing for its thread, branch and pull request. No thread SHALL be replaced or interrupted by a tick on its own.

The thread's facts come from one `t3 thread show --json`. T3 leaves out the background tasks and the pull requests when there are none, so a missing list is an empty one; it lists merged and closed pull requests too: linking, upkeep and this table use only those with the state `open`, while Settle looks for the merged one in the whole list. "Runs" is an active run; "the newest turn failed" is the thread's status `failed`; a cancelled or interrupted turn is no failure. The thread's last activity is its `updatedAt`, which can only be later than its last turn, so an action may come late and never early. It serves only the waits of "Thread table: once per state".

#### Scenario: Waiting for the owner
- **WHEN** a thread has waited three days for an answer
- **THEN** the tick does nothing for it

#### Scenario: Forgotten switch
- **WHEN** a thread pushed its complete plan and ended its turn without requesting the switch
- **THEN** the next tick starts the switch run

#### Scenario: Long turn
- **WHEN** a thread has been running one turn for 90 minutes
- **THEN** the tick does nothing for it

#### Scenario: Archived thread
- **WHEN** the owner archived the thread of an item that is still "In progress"
- **THEN** the board thread gets one notice that holds the restart command, and no thread is opened

#### Scenario: Run thread names another task's thread
- **WHEN** "Run thread" of `o/r#7` names the live thread titled `o/r#9 attempt 1`
- **THEN** that thread gets no message, its pull requests are not linked to `#7`, and the board thread gets one notice

#### Scenario: Pull request waits for an approval
- **WHEN** the head is covered, auto-merge is on and the review decision is `REVIEW_REQUIRED`
- **THEN** the tick does nothing, however long it takes

#### Scenario: Review comment with a lost watch
- **WHEN** a write-access account commented on a covered, armed pull request, a tick found that 60 minutes ago, and the thread did nothing since
- **THEN** the thread gets one "continue" message that names the comment

#### Scenario: Comment that a later turn passed over
- **WHEN** the thread ran a turn after a write-access comment and neither answered it nor resolved its review thread
- **THEN** the comment is still a need

#### Scenario: Comment answered
- **WHEN** the agent replied in the review thread and left it open
- **THEN** the comment is no need

#### Scenario: Apply instruction sent, phase not written
- **WHEN** the thread holds the apply instruction, "Run phase" is `plan`, and the thread archived its change
- **THEN** the switch run writes "Run phase" `implement` and sends nothing

#### Scenario: Failed turn with a waiting pull request
- **WHEN** the newest turn failed and the open pull request only waits for its checks
- **THEN** the thread gets one "continue" message

#### Scenario: Thread cannot be read
- **WHEN** `t3 thread show` fails for another reason than a missing thread
- **THEN** the row is `unknown`, nothing is sent and the result names the item

#### Scenario: Owner took the task
- **WHEN** the owner assigns the item to themselves and unassigns the agent
- **THEN** the tick sends nothing, updates no branch and settles its thread only after the issue is closed

### Requirement: Pull request upkeep
For the open pull request of a task's claimed branch, the tick SHALL make these writes itself, each after its own fresh read:
- write Run phase `care` when it is `plan` or `implement` and the pull request is no draft, and `implement` when it is `plan` and the pull request is a draft;
- turn auto-merge off when it is on and the head is not covered (`conductor-workflow`, "Covered head"), and read it back; auto-merge that is still on after a second try is one notice;
- at the pull request stage only, never while the task is being implemented, update the branch with GitHub's update-branch call and the expected head when it is behind its base and otherwise ready to merge: no draft, mergeable, its merge state none of `BLOCKED`, `DIRTY` and `DRAFT`, its required checks passed, approved or with no review decision, its head covered, nothing in it that needs the agent but auto-merge, and the thread idle; once per head and base tip;
- request the repository's owner as reviewer when the pull request is no draft, no reviewer was requested and no review exists; once per pull request, whatever the outcome. The tick alone makes this request; the thread makes none.

It SHALL NOT turn auto-merge on, merge, comment or push. When the fresh read shows another head, or a condition no longer holds, nothing SHALL be written.

#### Scenario: Behind and ready
- **WHEN** the branch is behind, the head is covered, the checks passed, the pull request is approved and the thread is idle
- **THEN** the branch is updated once for this head and base tip

#### Scenario: Behind and in review
- **WHEN** the same holds and the item's Status is "In review"
- **THEN** the branch is updated the same way

#### Scenario: Behind during the implementation
- **WHEN** the branch is behind and its pull request is a draft, or it has none
- **THEN** the branch is not updated

#### Scenario: Behind without an approval
- **WHEN** the branch is behind and the review decision is `REVIEW_REQUIRED`
- **THEN** the branch is not updated

#### Scenario: Behind with an open review comment
- **WHEN** the branch is behind and a write-access comment is unanswered
- **THEN** the branch is not updated

#### Scenario: Reviewer request fails while the thread is busy
- **WHEN** the reviewer request fails during a turn of the thread
- **THEN** no later tick asks again

#### Scenario: Armed for an uncovered head
- **WHEN** a push by another account moved an armed pull request to a head no `Head review:` line covers
- **THEN** the tick turns auto-merge off

#### Scenario: Pull request becomes ready
- **WHEN** the agent marked the pull request ready and Run phase is `implement`
- **THEN** the next tick writes Run phase `care`

#### Scenario: Owner is the author
- **WHEN** the reviewer request fails because the owner is the author
- **THEN** the tick goes on and does not ask again
