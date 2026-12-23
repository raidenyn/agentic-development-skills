## ADDED Requirements

### Requirement: Open work of a thread
For a live, idle thread that is the item's own and whose task has no open pull request, and for one of an item run, the tick SHALL read whether its worktree shows open work, with `git` in the thread's worktree and by reading the run mark `<git dir>/agent-harness/conductor-run.json` there (`task-run-thread`, "Run mark"). It SHALL write neither. The worktree shows open work when the mark is a JSON object whose `launchKey` is the item's launch key, its `handoff` is not `waiting`, and one of these holds, in this order:
- git has an unfinished merge in the worktree (`MERGE_HEAD` exists);
- `handoff` is `null`: the thread ended its turn without handing off its phase.

A `handoff` of `waiting` is an explicit wait and SHALL never be open work, whatever else holds. A thread with a pending question or background work is `busy` and is not read. A thread whose newest turn was cancelled, interrupted or stopped SHALL show no open work: somebody may have stopped it on purpose, and it had no chance to record that. A thread without a worktree, a worktree or mark that cannot be read, and a mark of another launch key SHALL count as no open work; none of them SHALL stop the tick or hide another row. Pending checks of a pull request are no open work.

The message SHALL name what is open: the unfinished merge, or the phase that has no hand-off, told by the mark's `phase` only when it is `plan` or `implement`. No other text of the mark SHALL reach a message or a notice.

#### Scenario: Turn ended halfway through the implementation
- **WHEN** the mark's `handoff` is `null`, the task has no open pull request, and the thread has been idle for the wait of `nudgeMinutes` since a tick found that
- **THEN** the thread gets one "continue" message that says phase `implement` has no hand-off

#### Scenario: Turn interrupted
- **WHEN** the owner interrupted the newest turn, so the mark's `handoff` is still `null`
- **THEN** the thread gets no message, and the board thread gets the notice of `quiet` after 60 minutes

#### Scenario: Merge left unfinished
- **WHEN** the mark's `handoff` is `plan-reported` or `null` and `MERGE_HEAD` exists in the worktree
- **THEN** the message names the unfinished merge

#### Scenario: Plain-text question
- **WHEN** the mark's `handoff` is `waiting`, with or without an unfinished merge
- **THEN** the thread gets no message, and the board thread gets the notice of `quiet` after 60 minutes

#### Scenario: Item run stopped halfway
- **WHEN** the thread of a planning item ended its turn with `handoff` `null`
- **THEN** it gets one "continue" message like a task

#### Scenario: Mark missing, damaged or of another attempt
- **WHEN** the worktree has no mark, one that is not JSON, or one whose `launchKey` is not the item's
- **THEN** the row is `quiet` and the thread gets no message

#### Scenario: Worktree removed
- **WHEN** the thread's worktree folder no longer exists
- **THEN** the row is `quiet`, and the other items of the board are judged as usual

## MODIFIED Requirements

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
| `open` | A thread with no open pull request whose worktree shows open work ("Open work of a thread") | One "continue" message naming the open work, then one notice |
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

### Requirement: Thread table: once per state
An item's state SHALL be its attempt, the remote head of its branch and the row that held, for `needs` with the need it names (a comment by its id), and for `open` with the kind of open work and the commit the worktree has checked out. Each action of a row SHALL be made once per state: "continue" first, where the row has one, and one notice when the same state is found again on a later tick; then nothing until the state changes. `busy` and `unknown` SHALL leave the state as it is, so a thread that fails again after its "continue" gets the notice, not a second message. The state SHALL be kept in the store entry `project-conductor/state/<repo>#<n>` with the time it was first found, and SHALL be written before the message is sent, so a crash loses a message and never doubles it. A write that is made once per head or per pull request ("Pull request upkeep") SHALL be recorded in the same entry before it is made, also for a thread that is busy, and a new state SHALL keep that record. Every message SHALL be sent only after a fresh read shows the thread idle: T3 delivers a message to a thread with a pending question as its answer.

`needs`, `open` and `quiet` SHALL act only when both the thread's last activity and the time the state was first found are at least a wait ago; for the notice of `needs` and `open` the wait counts from the "continue" or the thread's last activity after it, whichever is later. The wait SHALL be the board's `nudgeMinutes` for `needs` and `open` (the default 30 when the setting is missing or invalid), and 60 minutes for `quiet`. From the wait of `nudgeMinutes` a slack SHALL be taken off, 5 minutes and at most half of the value, so that a tick a whole period later counts as due although it reaches the item a little sooner ("Timer pace by reconcileMinutes"). The other rows act at once.

#### Scenario: Lost watch
- **WHEN** a required check failed, `nudgeMinutes` is 30, a tick found that 30 minutes ago, the thread has been idle since and no "continue" was sent for this head
- **THEN** the thread gets one message that names the failed check

#### Scenario: Continued and still failing
- **WHEN** the same check still fails for the same head 30 minutes after the thread's turn for that message ended
- **THEN** the board thread gets one notice, and later ticks are silent until the head, the need or the row changes

#### Scenario: Turn fails again
- **WHEN** a thread was continued after a failed turn and its next turn fails too, with the same remote head
- **THEN** the board thread gets one notice and the thread no second message

#### Scenario: Quiet planning thread
- **WHEN** a thread ended its turn in Run phase `plan`, its run mark says `waiting`, its branch has no complete plan, and a tick found that 60 minutes ago
- **THEN** the board thread gets one notice that names the thread

#### Scenario: Long idle, found just now
- **WHEN** a tick finds for the first time a `quiet` thread that has been idle for a day
- **THEN** nothing is sent on this tick, and the notice follows when 60 minutes have passed since

#### Scenario: Stopped halfway, then silent
- **WHEN** a thread was continued for open work, its turn ended again without a hand-off and without a commit, and the wait has passed since that turn
- **THEN** the board thread gets one notice that names the thread, and the thread no second message

#### Scenario: Stopped again after progress
- **WHEN** a continued thread committed in its worktree and later ended a turn without a hand-off again
- **THEN** it is a new state, and the thread gets one more message after the wait

#### Scenario: Board sets its own wait
- **WHEN** the settings block holds `nudgeMinutes: 90` and a required check failed
- **THEN** the thread gets its message no earlier than 85 minutes after a tick found the failure and after its last activity

#### Scenario: Next pass comes a little early
- **WHEN** `nudgeMinutes` is 30 and the tick that found the open work is followed by one that judges the item 29 minutes later
- **THEN** the thread gets its message on that tick

#### Scenario: Store entry lost
- **WHEN** the entry of an item is deleted
- **THEN** at most one message and one notice of its state are repeated
