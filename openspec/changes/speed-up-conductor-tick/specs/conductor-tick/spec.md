## ADDED Requirements

### Requirement: Reads of a tick are bounded
A tick SHALL tell the finished items of a repository (`conductor-rules`, "Finished items") from one listing of its T3 project's threads for each read of the claims, and SHALL read with `t3 thread show` only the threads of the other claims. Reading the claims' threads and the candidate boards SHALL each have at most four calls running at once. One check of an item's thread SHALL list the threads of its T3 project once. A thread that cannot be read SHALL make only its own item unknown.

#### Scenario: Board with only finished closed items
- **WHEN** a tick conducts a board whose claims are fifty finished items of one repository
- **THEN** no `t3 thread show` runs for them, and Settle takes no step for them

#### Scenario: Many unsettled claims
- **WHEN** a board has twelve claims whose threads are not settled
- **THEN** never more than four `t3 thread show` calls run at once, and every claim gets its own thread

#### Scenario: One board query fails during discovery
- **WHEN** the query of one repository's boards fails while others run
- **THEN** the listing fails, no further repository, organization or owner is asked, and the tick ends with a status line and no write

## MODIFIED Requirements

### Requirement: Settle step
The tick SHALL apply conductor-rules' "Settle merged work", "Settle merged work: merged pull request", "Settle merged work: issue read again", "Settle a closed issue without a merge" and "Board read again after Repair and Settle" as written there, with their writes and no other: Settle settles the thread and makes no Status write of its own. The item's thread SHALL be the one "Run thread" names, unless "Run thread" is empty or that thread is missing, archived or titled with the launch key of an earlier attempt, which a restart that broke off leaves. Then it SHALL be the one live thread an exact search finds for the launch key of the board's current Attempt, in the T3 project of the item's repository and on the item's claimed branch ("Owner's restart: branch"; with no such branch, the branch of the thread "Run thread" names). A live thread "Run thread" names that is not the item's own for another reason (`conductor-workflow`, "Switch run: the switch", step 1) SHALL be reported and nothing settled, unless the item is finished (conductor-rules, "Finished items"), which Settle does not cover. With no match, the thread "Run thread" names still gives the branch, and without one the item is settled without a thread. Several matches, a match in another project or on another branch, or a failed or full-page search, SHALL settle nothing for the item and be reported. The branch SHALL come from the item's thread.

"Settle the thread" SHALL be done by the helper turn of "Threads are settled by a helper turn", and read back with `t3 thread show --json`. With no verified keeper folder or no helper model, Settle SHALL report `thread not settled` and settle nothing. Its report SHALL name the outcome: `done` after a trusted merge, `cancelled` for an ordinary task whose issue is closed with no trusted merge, whose thread is settled the same way. An item Settle handled SHALL NOT be judged by "Thread table" in the same tick, nor later while its pull request is merged.

A thread SHALL NOT be settled while it is running, has a pending request or has background work; a later tick settles it.

#### Scenario: Trusted merge
- **WHEN** the pull request of a task merged and its issue is closed
- **THEN** the tick settles the thread, reports `done`, and writes no Status

#### Scenario: Merged, issue still open
- **WHEN** the pull request merged and the issue is still open
- **THEN** Settle follows "Settle merged work: issue read again" as written

#### Scenario: Closed without a merge
- **WHEN** an ordinary task's issue was closed as not planned
- **THEN** the thread is settled and the report says `cancelled`

#### Scenario: Owner still talks in the thread
- **WHEN** the issue is closed and its thread runs a turn
- **THEN** the thread is not settled on this tick

#### Scenario: Issue closed during a restart
- **WHEN** "Attempt" is 2, "Run thread" names the archived thread of attempt 1, a live thread titled for attempt 2 is on the claimed branch, and the issue is closed
- **THEN** the thread of attempt 2 is settled

#### Scenario: Run thread names a foreign thread at Settle
- **WHEN** the issue is closed and "Run thread" names the live thread of another task
- **THEN** that thread is not settled, and the item is reported

#### Scenario: Two threads with the launch key at Settle
- **WHEN** "Run thread" is empty and two live threads have the launch key as title
- **THEN** nothing is settled and the item is reported
