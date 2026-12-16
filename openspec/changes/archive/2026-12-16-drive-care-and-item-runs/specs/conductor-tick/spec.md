## ADDED Requirements

### Requirement: Planning items and plan items
The tick SHALL apply conductor-wake's "Planning items are started as item runs" and "Plan items are started as close runs" to Start, by the same admission rule, slot count and start order as for a task. In place of the messages named there, the task run sends its own instructions (conductor-workflow, "Item run"). An Outline SHALL NOT be started. Repair, "Ended and paused runs", "Stuck threads" and "Restart" SHALL judge a claimed planning item or plan item as they judge a task, with conductor-wake's "Restart an item run": it resumes only in Run phase `plan`, and an empty Run phase counts as `plan`. Any other Run phase SHALL refuse the restart, automatic or by the owner's command, before any write, with "an item run resumes only in plan, not <phase>".

#### Scenario: Ready plan item
- **WHEN** a trusted plan item is Ready and a slot is free
- **THEN** a run is started for it, on the same terms as a task

#### Scenario: Ready planning item with one slot
- **WHEN** `maxParallel` is 1 and a planning item and a task are Ready
- **THEN** one of them is started, by the start order, and the other waits

#### Scenario: Ready outline
- **WHEN** an item with Phase Outline is Ready
- **THEN** no run is started for it

#### Scenario: Dead item run
- **WHEN** a planning item's thread is dead in Run phase `plan` and the gate passes
- **THEN** it is restarted with `resume: plan`

#### Scenario: Item run in implement
- **WHEN** a plan item's Run phase is `implement` and the owner runs `restart`
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

### Requirement: Models and branch types a start needs
A Ready task whose Phase has no branch type SHALL NOT be started and SHALL be reported with that reason, by the same admission rule the task run's look uses. Starting an item needs `model.plan` and `model.implement`, not `model.switch`; a gap in `model.plan` or `model.implement` is a whole-board preflight gap, while `model.switch` is needed only by later steps.

#### Scenario: Phase without a branch type
- **WHEN** a Ready task's Phase has no branch type
- **THEN** no run is started and the status names the reason

### Requirement: Care signal
On every tick, timer and webhook ones alike, Reconcile SHALL signal the channel `<run id>/care` of every unfinished run of the board whose record shows the wait `care`, which is `running` or `waiting` and not queued for a pool, and that the owner table does not cancel. A paused run SHALL get no signal. The signal SHALL be sent in its own step, after a fresh read that the board names this server, the run is still in one of these states and its record still shows that wait. The tick SHALL NOT read the pull request for it. A failed signal SHALL be reported and not fail the tick.

#### Scenario: Comment found on a tick
- **WHEN** the owner comments on the pull request of a run that waits in care and the next timer tick runs
- **THEN** the run is signalled, reads the comment and gives a care turn

#### Scenario: Run in a turn
- **WHEN** a run's record shows no `care` wait
- **THEN** it gets no signal

#### Scenario: Paused run gets no care signal
- **WHEN** a run is paused by the engine after its care read failed, and its record still shows the wait `care`
- **THEN** no tick signals it

#### Scenario: Board renamed before the signal
- **WHEN** the board stops naming this server between the board read and the signal
- **THEN** no signal is sent

### Requirement: Refresh the review model of a planning run
After Stuck and before Start, the tick SHALL compare the board's review cell, `model.review` as written or `none`, with the cell the run was told last, read from its run record, for each item that is open, claimed, in Run phase `plan`, without a `blocked` other than its restart's own label, with an unfinished run of its current attempt, and not judged dead by Stuck. The thread SHALL be the one "Run thread" names or, while that is empty, the one live thread Repair's exact launch-key search finds; several matches or a failed search send nothing. When the cells differ and the thread is titled with the launch key, is not archived, has no pending request and has an active run or background work, the tick SHALL queue `refresh.md` to the thread once and record the new cell as told. It SHALL record that the refresh is being sent before it sends, and that it was sent after the send succeeded. The mark "being sent" and the new told cell SHALL be written only while the record still holds a told cell; the mark "sent" whenever the record holds "being sent". A send that failed SHALL remove the mark "being sent", leave the told cell and let the next tick send again. A successful send SHALL be recorded as sent and SHALL NOT be sent again while its new cell is recorded as told; a plan that ends in between waits at most its 30 looks. The message SHALL hold the lines `Run:`, `Launch key:`, `Phase: plan` and `Review model:`. The cell SHALL NOT be resolved, and nothing SHALL be written on the board or the issue. A failed read or send SHALL end the refresh for that item only. When Stuck did not run, the refresh SHALL NOT run.

#### Scenario: Review model changed during planning
- **WHEN** the run was told `a/b#high`, the board now has `c/d#low` and the thread works in Run phase `plan`
- **THEN** the thread gets one refresh message with `c/d#low`, and the next tick sends none

#### Scenario: First planning turn
- **WHEN** the review cell changes during the first planning turn, while "Run thread" is still empty and one live thread has the launch key as its title
- **THEN** that thread gets the refresh message

#### Scenario: Restarted first planning turn
- **WHEN** the review cell changes during the first planning turn of attempt 2, while the restart's own `blocked` is still set
- **THEN** the thread gets the refresh message

#### Scenario: Review model removed
- **WHEN** the run was told `a/b#high` and the board has no `model.review` line
- **THEN** the message holds `Review model: none`

#### Scenario: Run in implement
- **WHEN** the review cell changes while the run is in Run phase `implement` or `care`
- **THEN** no refresh is sent

#### Scenario: Thread idle or asking
- **WHEN** the planning thread is idle with no background work, or has a pending request, or the issue carries a `blocked` of the owner or of a question
- **THEN** no refresh is sent

#### Scenario: Plan ended between the read and the send
- **WHEN** the run accepted the plan `done` and removed the told cell before the tick recorded the refresh
- **THEN** nothing is sent

#### Scenario: Planning item
- **WHEN** the review cell changes while a planning item's thread works
- **THEN** it gets the refresh message like a task

## MODIFIED Requirements

### Requirement: Board lock and tick order
Everything a tick does for one board SHALL run inside the pool `project-conductor/board/<canonical board URL>` with limit 1, so ticks of one board never overlap. The canonical URL SHALL be built from the parsed board: `https://github.com/users/<login>/projects/<number>` or `https://github.com/orgs/<login>/projects/<number>`, the login lowercased and the number a plain whole number, so a view suffix, a trailing slash, another letter case or leading zeroes give the same pool and tag. Inside the lock the order SHALL be: preflight; Repair; Settle; the board read again; the end-of-board check; reconcile, with the care signals; Stuck with restarts; Refresh; Start; Parked; and, on timer ticks only and only on a missed event, the automatic trigger check. A run's `onEnd` SHALL never enter a board's pool. A paused run leaves its pool, so every step of the tick inside the lock SHALL return a failure as a value: the tick then ends that board's part, reports the failure in the status, and does not pause.

#### Scenario: Two ticks of one board
- **WHEN** a webhook tick and a timer tick of one board run at once
- **THEN** the second waits until the first has left the lock, and no task is started twice

#### Scenario: A step of the tick fails inside the lock
- **WHEN** a GitHub read of the tick fails inside a board's lock
- **THEN** the tick ends that board's part with the failure in the status, the run is not paused, and the next tick starts the board from fresh reads

#### Scenario: Two forms of one board URL
- **WHEN** one tick is started with `…/projects/6/views/1/` and another with `…/Projects/006` of the same owner
- **THEN** both use the same pool

#### Scenario: Tick waits for a cancelled run
- **WHEN** the tick cancels a run inside the lock and waits for it to end
- **THEN** the run's `onEnd` finishes without waiting for the lock

### Requirement: Owner table
The table SHALL apply only to a task run whose attempt is the item's current Attempt and whose claim is established: its run record says the claim is complete, or it is a restart run. A run before its first claim write is left to "Slots and Start" and "Ended and paused runs"; a run between its claim writes is left to its own guard; a run of an earlier attempt is ignored. For each such run, the tick SHALL read the item inside the lock and apply the first matching row:

| # | Board | Run open | Run ended |
|---|---|---|---|
| 1 | The issue is closed | Cancel with purpose `settled`, then Settle after it ended; no cancel when a trusted merge of the run's own pull request closed it and the run is in a checks wait, which that merge ends, or its record shows the wait `care` and the run is `running` or `waiting` and not queued for a pool, which "Care signal" wakes; a restart run whose proof was stored and that is queued for a pool counts as being in the wait its record shows, because it proves itself again on the way to that wait's end; no cancel either for an item run in an agent turn, which closes its own issue: its status is `running`, or `waiting` with a detail that starts with `agent `, or with `queue ` when it is a restart run whose proof was stored | Settle |
| 2 | Open issue, Status not "In progress" or the agent unassigned | Cancel with purpose `released` | Repair's release rules, never a restart |
| 3 | Open issue, `blocked` set, not the run's own question and not its restart's label | Nothing: the run holds and keeps its slot | "Ended and paused runs" |
| 4 | Open issue, no `blocked`, and the run waits on its hold channel | Signal the run's channel `<run id>/hold` | "Ended and paused runs" |

Before every cancel, the tick SHALL write `{ purpose, nonce }` to the store entry `project-conductor/cancel/<run id>`, read it back, and pass `project-conductor <purpose> <nonce>` as the cancel's reason. When the cancel call fails, the tick SHALL delete the entry in the same step. After a cancelled run has ended, the tick SHALL read the issue again. The tick SHALL delete a cancel entry whose run has ended. A stop that Repair or the restart gate writes for an item whose run is still open SHALL first cancel that run with purpose `stopped`, guarded, and then write the stop.

#### Scenario: Owner moves the task to Backlog
- **WHEN** an open run's item is moved to Backlog
- **THEN** the tick records `released` and cancels the run

#### Scenario: Merge wait and a trusted merge
- **WHEN** the run's own pull request merged and the board set Status Done while the run's record shows the wait `care`
- **THEN** the run is signalled and not cancelled, and it ends completed

#### Scenario: Second tick before the claim
- **WHEN** a tick finds a run started by the last tick whose item is still Ready and unassigned
- **THEN** the run is not cancelled

#### Scenario: Merged while the run waits on a question
- **WHEN** the run's pull request merged and closed the issue while the run waits on an owner question
- **THEN** the tick cancels the run with `settled` and settles the item after it ended

#### Scenario: Old attempt beside its replacement
- **WHEN** the ended run of attempt 1 and the open run of attempt 2 are both listed
- **THEN** only the run of attempt 2 is judged

#### Scenario: Attempts used up with an open run
- **WHEN** the gate stops an item whose run is in an agent turn because its attempts are used up
- **THEN** the run is cancelled with `stopped`, the claim is kept and the stop is written

#### Scenario: Cancel call fails
- **WHEN** the cancel call fails after the entry was written
- **THEN** the entry is deleted, so a later cancel by the owner is read as the owner's

#### Scenario: Blocked on a task moved off In progress
- **WHEN** the owner adds `blocked` and moves the task to Backlog
- **THEN** row 2 applies

#### Scenario: Label removed
- **WHEN** a run waits on its hold channel and its item has no `blocked`
- **THEN** the tick signals `<run id>/hold`, on this tick and again on a later one if the run still waits

#### Scenario: Merged while the run is paused in care
- **WHEN** the run's pull request merged and closed the issue while the engine has paused the run in care
- **THEN** the tick cancels the run with `settled` and settles the item after it ended

#### Scenario: Restarted item run proves itself again
- **WHEN** a restarted item run closed its issue in its first turn and is queued for its repeated proof when a tick reads it
- **THEN** it is not cancelled

#### Scenario: Merge while a restarted run proves itself again
- **WHEN** the pull request of a restarted run in care merges and closes the issue while the run is queued for its repeated proof
- **THEN** the run is neither cancelled nor signalled, and it ends completed

#### Scenario: Item run closes its own issue
- **WHEN** a tick runs after an item run's thread closed its issue and before the turn returned `done`
- **THEN** the run is not cancelled and ends completed

#### Scenario: Item run waits when its issue is closed
- **WHEN** the owner closes a plan item while its close run waits for an answer
- **THEN** the tick cancels the run with `settled` and settles the item after it ended

#### Scenario: Issue closed in care without a merge
- **WHEN** the owner closes the issue as not planned while the run waits in care
- **THEN** the tick cancels the run with `settled`

### Requirement: Board thread notices
When a run needs the owner, code SHALL send the thread named by the board's `boardThread` one notice rendered from `board-notice.md`: for a question, a wait timeout, a care case that is still open after its care turn, an answer to a close question that did not count, a paused run, a stop, attempts used up, a restart and a failed restart. `boardThread` SHALL be read fresh for each notice. Each notice SHALL be sent once: its key `<run id>/<reason>`, the reason numbered per case of the run (`question-2` for its second question), is recorded in the store entry `project-conductor/notice/<run id>`. The tick SHALL delete a run's notice entry only when its item no longer holds that run's attempt as a claim, so an old stop that is still judged is never announced twice. With no `boardThread`, or a thread that does not exist, no notice SHALL be sent and the status names the gap. A failed send SHALL NOT fail the run or the tick. The tick's notices SHALL be sent only after a fresh read that the board names this server and that the run's state is still the reported one.

#### Scenario: Two ticks over one paused run
- **WHEN** two ticks see the same paused run
- **THEN** one notice is sent

#### Scenario: Stop older than a week
- **WHEN** a stopped run's claim is still on the board 8 days later
- **THEN** no second notice is sent

#### Scenario: No board thread
- **WHEN** the settings block has no `boardThread`
- **THEN** no notice is sent and the status says so

#### Scenario: Case still open
- **WHEN** a conflict is still there after its care turn and three more rounds read it
- **THEN** one notice is sent for it

### Requirement: Status and controls
The command line SHALL provide `status --board <url>`, `tick --board <url>`, `start --board <url> --issue <ref>`, `restart`, `answer <run id>`, `cancel <run id>` and `resume <run id>`. `status` SHALL print, per board: the open runs with their states, the parked tasks with reason and resume phase ("Parked items"), the preflight gaps, the trigger diagnosis and refused deliveries, and whether the board names this server. An open run of a planning item or a plan item SHALL be listed like a task's. A task whose current attempt holds a takeover record or an owner mark in its run record SHALL be listed as taken over, never as parked. A status made from the board alone SHALL show only what the board and the issues show, and say that the run records could not be read. When the server cannot be reached or Workflows are switched off, it SHALL say so and report from the board alone. `start` and `tick` SHALL start a tick and print its result. `answer` SHALL signal to a run's open question an answer, or with `--choice <name>` one of the choices that question offers (such as `take over`, `go on waiting`, `go on` or `stop`), `--take-over` being short for `--choice "take over"`; a choice the open question does not offer SHALL be refused. For a close question, `answer` with an answer SHALL be refused with a pointer to the Workflows page, since only an answer there counts; `--take-over` stays allowed. It SHALL write no cancel entry. `cancel` SHALL cancel a run and record no purpose. `resume` SHALL resume a paused run. Before it acts, each of `answer`, `cancel` and `resume` SHALL check that the run is an unfinished run of `project-conductor-task` and that its board, read fresh, names this server; otherwise it SHALL refuse and change nothing. The hook URL SHALL be redacted in every output but `register-hook`'s.

#### Scenario: Workflows switched off
- **WHEN** `status` runs while the run list cannot be read
- **THEN** it says the server gave no run list and still lists the board's parked tasks

#### Scenario: Parked run cancelled by the owner
- **WHEN** the owner cancelled a run that waited on a parked question, and its question comment and `blocked` are still on the issue
- **THEN** the status lists the task as taken over, not as parked

#### Scenario: Take over through the control
- **WHEN** `answer <run id> --take-over` runs for a run with an open question
- **THEN** the run gets the choice "take over", no cancel entry is written, and the run records the takeover itself

#### Scenario: Go on waiting through the control
- **WHEN** a run asks whether to go on waiting and `answer <run id> --choice "go on waiting"` runs
- **THEN** the run renews its wait

#### Scenario: Choice not offered
- **WHEN** `answer <run id> --choice stop` names a run whose open question offers only an answer and "take over"
- **THEN** it refuses and signals nothing

#### Scenario: Control on a board that moved
- **WHEN** `cancel` names a run whose board now names another server
- **THEN** it refuses and the run is untouched

#### Scenario: Answer with no open question
- **WHEN** `answer` names a run that asks nothing
- **THEN** it fails with a message and signals nothing

#### Scenario: Answer to a close question
- **WHEN** `answer <run id>` gives "yes" to an open close question
- **THEN** it refuses, signals nothing and points to the Workflows page

### Requirement: Answers to a parked question
A parked question SHALL follow conductor-wake's "Parked items" and task-run-thread's "Park a criterion that needs a device or account" and "Parked question", with one change by the owner's decision of 2026-12-14: any answer the engine delivers resumes the task, whoever gave it; the run SHALL NOT check `answeredBy` or `answeredBySession`. A close question is no parked question and follows conductor-workflow's "The owner's yes for a close". What the engine records was measured on T3 0.1.15: an answer on the Workflows page records the client's name in `answeredBy` and a session id in `answeredBySession`; `t3 workflow signal` records the title of the thread named by `T3CODE_THREAD_ID` (any id a caller sets, so any thread can pose as the board thread) or the text `t3 workflow signal`; a workflow step's signal records nothing; values a caller supplies, `answeredBySession` included, are dropped. The run SHALL keep both values in its journal, and the pull request SHALL record the measurement.

#### Scenario: Board thread relays the owner's answer
- **WHEN** a parked question is answered with `t3 workflow signal` from the board thread
- **THEN** the task is resumed

#### Scenario: Answer without a label
- **WHEN** a parked question's answer has no `answeredBy`
- **THEN** the task is resumed and the journal shows the answer without a label

### Requirement: Tick writes are guarded
This is the one list of the tick's writes; each has a test of the write after its check and one of the refusal after a competing change: Repair's record of a discovered thread, its release and its stop; the release of a leftover claim; Settle's writes; the creation of the label `blocked`; a hook write of `register-hook`; the trigger check's reinstall; restart steps 1 to 10, and the tick's "Run thread" write, completion comment and label decision of a restart it finishes; the start of a task run or a restart run; a hold signal; a care signal; a refresh message with its two marks and the told cell in the run record; notices; cancel entries and cancels. Each SHALL be made in its own code step, after a fresh read that the board names this server and that the preconditions of its rule still hold. A changed fact SHALL count as unknown and write nothing.

#### Scenario: Board renamed between read and write
- **WHEN** the board stops naming this server after Repair decided to release and before the write
- **THEN** nothing is written

#### Scenario: Board renamed before a start
- **WHEN** the board stops naming this server after preflight and before a task run is started
- **THEN** no run is started

#### Scenario: Competing edit before a restart write
- **WHEN** the owner unassigns the agent after the restart gate passed and before step 1
- **THEN** no restart write is made

#### Scenario: Review cell changed back before the send
- **WHEN** the board's review cell is the told cell again on the fresh read before a refresh
- **THEN** no refresh is sent

## REMOVED Requirements

### Requirement: Items the tick cannot run yet

**Reason**: Planning items and plan items are started now.

**Migration**: "Planning items and plan items" and "Models and branch types a start needs" replace it. The rules about a Phase with no branch type and about `model.switch` are kept in the second.
