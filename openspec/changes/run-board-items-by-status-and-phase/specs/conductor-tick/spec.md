## MODIFIED Requirements

### Requirement: End of the board
The tick SHALL decide anew on every tick whether the board has ended. It has ended when all three hold:
- every milestone that holds an item of the board, open or closed, is closed;
- at least one such milestone exists;
- no open board issue is assigned to the agent or has Status "In progress", "In review" or "Ready".

 For an ended board, Start and the trigger check SHALL be skipped, while Repair and Settle run. No trigger SHALL be disabled. The board SHALL be conducted fully again on the first tick where it no longer counts as ended.

#### Scenario: Milestone reopened
- **WHEN** a milestone of an ended board is reopened and holds a Ready task
- **THEN** the next tick starts it

#### Scenario: Issue without a milestone
- **WHEN** every milestone that holds an item is closed and an open issue without a milestone is Ready
- **THEN** the board does not count as ended, and the issue is started

#### Scenario: Open issue still assigned
- **WHEN** every milestone is closed and one open board issue is assigned to the agent with no thread
- **THEN** the board does not count as ended

### Requirement: Guarded writes of the tick
This is the one list of the tick's writes; each has a test of the write after its check and one of the refusal after a competing change: Repair's record of a discovered thread, its release, and its removal of the agent from a Ready issue that shows no claim (conductor-rules, "Half-made claims"); Settle's helper turn; the writes of "Pull requests are linked to the issue" and "Pull request upkeep"; a "continue" message; a hook write of `register-hook`; the trigger check's reinstall; the writes of a restart; the start of a start run or a switch run; and notices. Each SHALL be made in its own code step, after a fresh read that the board names this server (for a hook write: names this server or is held) and that the preconditions of its rule still hold. A changed fact SHALL count as unknown and write nothing. The tick SHALL write no label.

#### Scenario: Board renamed between read and write
- **WHEN** the board stops naming this server after Repair decided to release and before the write
- **THEN** nothing is written

#### Scenario: Claim appears before the removal
- **WHEN** a Ready issue got an "Attempt", a linked branch or another Status after Repair decided to remove the agent from it
- **THEN** the agent stays assigned and nothing is written

#### Scenario: Board renamed before a start
- **WHEN** the board stops naming this server after preflight and before a start run is started
- **THEN** no run is started

#### Scenario: Owner answers before a continue message
- **WHEN** the thread started a turn between the tick's read and its "continue" message
- **THEN** no message is sent

### Requirement: Planning items and plan items
The tick SHALL apply conductor-rules' "Board items are started as item runs" and "The skill of an item run" to Start, by the same admission rule, slot count and start order as for a task. The start run opens the item's thread with the item instruction. Repair, Settle, "Thread table" and "Restart step" SHALL judge a claimed planning item, outline item or plan item as they judge a task, with conductor-rules' "Owner's restart: item run": it resumes only in Run phase `plan`, and an empty Run phase counts as `plan`. Any other Run phase SHALL refuse the restart before any write, with "an item run resumes only in plan, not <phase>".

#### Scenario: Ready plan item
- **WHEN** the settings name its skill, a trusted plan item is Ready and a slot is free
- **THEN** a run is started for it, on the same terms as a task

#### Scenario: Ready planning item with one slot
- **WHEN** `maxParallel` is 1 and a planning item whose skill the settings name and a task are Ready
- **THEN** one of them is started, by the start order, and the other waits

#### Scenario: Ready outline
- **WHEN** the settings name its skill, a trusted item with Phase Outline is Ready and a slot is free
- **THEN** a run is started for it, on the same terms as a task

#### Scenario: Dead item run
- **WHEN** the settings name its skill, the thread of a planning item is archived in Run phase `plan` and the owner runs `restart`
- **THEN** a new thread on the plan model gets the item instruction of the next attempt

#### Scenario: Item run in implement
- **WHEN** a plan item's Run phase is `implement` and the owner runs `restart`
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

### Requirement: Models and branch types a start needs
Every Ready task SHALL have a branch type: a Phase the branch rule of conductor-rules' "Claim order" does not name, and an empty Phase, give `feat`, and an item run (planning, outline or plan item) gives `chore`, so no Phase value refuses a start, by the same admission rule the start run's look uses. Starting an item needs `model.plan` and `model.implement`, not `model.switch`; a gap in `model.plan` or `model.implement` is a whole-board preflight gap, while a missing `model.switch` is no gap (`conductor-workflow`, "Helper model").

#### Scenario: Phase the branch rule does not name
- **WHEN** a Ready task's Phase is "Research", which the branch rule does not name, and the task passes every start guard
- **THEN** a run is started for it on a `feat/<n>-<slug>` branch

#### Scenario: Phase Outline
- **WHEN** a Ready item's Phase is Outline and the settings name its skill
- **THEN** a run is started for it as an item run on a `chore/<n>-<slug>` branch

### Requirement: Parallel limit and Start
The tick and the start run SHALL apply conductor-rules' "Ready rule", "Items that are not tasks", "Waiting for Ready is reported", "Trusted issues only", "Taken items are left alone" (with "fork pull requests") and "Parallel limit: start order" as written there. The slots in use SHALL be the number of open, unarchived issues on the board whose Status is "In progress" or "In review" (conductor-rules, "An item in review counts as in progress"), and nothing else: assignees, labels, threads, runs and whether a task waits for an answer SHALL NOT change the count. While it is below `maxParallel`, the tick SHALL start one start run per Ready item with the Run key, counting each started run at once. The start run counts again inside the lock ("Admission inside the board's lock" of `conductor-workflow`), so a run that is queued when another tick counts cannot exceed the limit.

A run key that has an unfinished run, or a run a person cancelled, SHALL start nothing; when all its runs ended otherwise, the next `try` is started. After a cancel the task is started again only on a new Ready stamp. A failed run lookup SHALL start nothing on this tick. A Ready item whose claimed branch exists locally or in a worktree on this machine SHALL be refused by the tick itself, before it takes a slot: it is one notice, and the next item in the order is judged. A Ready, trusted item run that conductor-rules' "The skill of an item run" holds SHALL be refused in the same way, reported as `phase-not-close` or `no-skill`. A Ready item whose start runs ended `stopped` two times or more in the last 24 hours, under whatever Ready stamp, SHALL NOT be started before a pause after the last of them has passed: 10 minutes after two, doubled with each further one, at most an hour. It takes no slot, the next item in the order is judged, and the result names the time of the next try. A tick started by hand for that very item does not wait. An issue hint of a tick started by hand SHALL NOT change the start order; it only selects what the tick's result reports first: whether that issue was started and, when not, why.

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
- **WHEN** one slot is free, the settings hold `skill.Planning`, and the only Ready item is a planning item without a run line
- **THEN** it is started

#### Scenario: Item run without a skill
- **WHEN** one slot is free, the first Ready item is a planning item, the settings have no `skill.Planning` and a task is Ready after it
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

### Requirement: Restart step
Only a tick started by `cli.mjs restart --board <url> <repo>#<issue> attempt <n>` SHALL restart an item; no other tick replaces a thread. Inside the board's lock it SHALL apply conductor-rules' "Owner's restart" with its parts, and "Attempt printed as a whole number", as written there. The restarted item is "In progress" already, so a restart needs no free slot. A restart that needs a new thread for an item run whose skill the settings do not name SHALL be refused (conductor-rules, "Owner's restart: item run"). A whole-board gap or a gap of the item's repository SHALL refuse it. The command SHALL wait for the tick and print its report: `continued`, `restarted` with the new thread, or the reason nothing was done.

#### Scenario: Thread is gone
- **WHEN** a task's thread is archived and the owner runs the restart command
- **THEN** a new visible thread is opened as the next attempt, and the report names it

#### Scenario: Timer tick finds a dead thread
- **WHEN** a timer tick finds the thread missing
- **THEN** it sends the notice of "Thread table" and opens nothing

#### Scenario: Board full
- **WHEN** `maxParallel` is 1 and the only item "In progress" is the one to restart
- **THEN** the restart is made

### Requirement: Notices to the board thread
When something needs the owner outside a task's thread, code SHALL send the thread named by the board's `boardThread` one notice rendered from `board-notice.md`: for the notices "Thread table", "Pull requests are linked to the issue" and "Pull request upkeep" name; a refused thread start; an item run without a skill, with the settings line to add; a plan item whose Phase is not Close, with the Phase to set; in both cases that the next tick then starts it; an implement model that could not be set; work without a thread; an ambiguous claim; and a merge that left its issue open. A question SHALL NOT be a notice: T3 shows the task's thread as waiting. A notice SHALL name the item and its thread and, where a restart helps, hold the restart command.

`boardThread` SHALL be read fresh for each notice. Each notice SHALL be sent once per item and reason; a reason of "Thread table" is one of its states, so a new state gives a new notice; the reasons sent are recorded in the store entry `project-conductor/notice/<repo>#<n>`, which the tick SHALL delete when the item is neither "In progress" nor Ready, so a start that is refused on every tick is one notice. With no `boardThread`, or a thread that is archived or does not exist, no notice SHALL be sent; the status names a missing `boardThread`. While the board thread waits for the owner's answer to a question, no notice SHALL be sent, since T3 would take it for the answer. A notice that was not sent for one of these reasons is not recorded, so the next tick that finds its reason sends it. A failed send SHALL NOT fail the run or the tick.

#### Scenario: Start refused on every tick
- **WHEN** a Ready task's branch is left in a local worktree and three ticks start it in vain
- **THEN** the board thread gets one notice

#### Scenario: Run line missing on every tick
- **WHEN** a Ready planning item has no run line on three ticks and the settings hold `skill.Planning`
- **THEN** no notice about it is sent

#### Scenario: Skill missing on every tick
- **WHEN** a Ready planning item is on a board without `skill.Planning` on three ticks
- **THEN** the board thread gets one notice, which holds the form of the settings line

#### Scenario: Two ticks over one missing thread
- **WHEN** two ticks find the same thread missing
- **THEN** one notice is sent

#### Scenario: No board thread
- **WHEN** the settings block has no `boardThread`
- **THEN** no notice is sent and the status says so

#### Scenario: Board thread asks the owner
- **WHEN** a task's thread is missing while the board thread waits for the owner's answer
- **THEN** nothing is sent; the first tick after the answer sends the notice

#### Scenario: Thread asks the owner
- **WHEN** a task thread waits for the owner's answer
- **THEN** no notice is sent
