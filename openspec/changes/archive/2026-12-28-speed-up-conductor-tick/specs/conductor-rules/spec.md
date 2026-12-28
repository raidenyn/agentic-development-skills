## ADDED Requirements

### Requirement: Finished items
An item is finished when the board read shows its issue closed and the listing of its repository's T3 project shows the thread its "Run thread" names settled and not titled with the launch key of another item or attempt. For a finished item the tick SHALL read no thread, pull request or issue. An item whose thread the listing does not hold or shows not settled, or whose listing failed, MUST NOT count as finished.

#### Scenario: Finished item
- **WHEN** an issue was closed two days ago and the listing shows its "Run thread" settled
- **THEN** the tick reads neither its thread, its pull request nor its issue, and reports nothing for it

#### Scenario: Settled thread of an earlier attempt
- **WHEN** the issue is closed, "Attempt" is 2 and "Run thread" names a settled thread titled for attempt 1
- **THEN** the item is not finished, and Settle searches the thread of attempt 2

#### Scenario: Listing fails
- **WHEN** the threads of the repository's T3 project cannot be listed
- **THEN** Settle covers its closed items as if none were finished

## MODIFIED Requirements

### Requirement: Settle merged work
Settle SHALL run after Repair, under the same check that the board names this server, even when the settings block has a gap. It covers each board item of any run kind that was closed in the last 7 days, or that is open, "In progress" and assigned to the agent, and that has a "Run thread" or an "Attempt". It does not cover a finished item ("Finished items"). The item's thread is the one `conductor-tick`'s "Settle step" finds, which searches the current launch key when "Run thread" is empty, gone or of an earlier attempt.
1. The branch MUST be the thread's `branch` as T3 reports it. A thread with no branch MUST be skipped and reported.

#### Scenario: Closed before the thread was recorded
- **WHEN** the owner closed the issue after the start run opened its thread and before "Run thread" was written
- **THEN** the thread is found by its launch key and settled

#### Scenario: Thread without a branch
- **WHEN** the thread of an item that Settle covers has no branch
- **THEN** Settle skips the item and reports it

### Requirement: Settle merged work: issue read again
3. With such a pull request, the issue MUST be read again:
   - **Closed:** settle the thread.
   - **Open, merged less than 5 minutes ago:** leave the item to the next tick.
   - **Open, merged earlier:** send one notice with the reason "merged without closing its issue", and settle the thread. The label and the comments of the issue MUST NOT be touched.
4. An already settled thread MUST NOT be settled again, but step 3 MUST still run for every item Settle covers: a tick that broke off after it settled the thread of an open issue may not have sent the notice. A finished item needs neither.

#### Scenario: Normal merge
- **WHEN** a task's pull request merges with `Closes`, and its issue is closed
- **THEN** the next tick settles the task thread

#### Scenario: Merge that leaves the issue open
- **WHEN** a test pull request from the claimed branch merges without closing its issue, and 5 minutes have passed
- **THEN** the board thread gets one notice that names the issue and the pull request, and the thread is settled

#### Scenario: Open issue with a settled thread
- **WHEN** the pull request merged 10 minutes ago, the issue is still open and the thread is already settled
- **THEN** the issue is read again, the board thread gets the notice, and the thread is not settled again

### Requirement: Settle a closed issue without a merge
When Settle finds no merged pull request for an item it covers, it SHALL read the issue again: a closed issue, for any close reason, MUST settle the item's thread (or count as already settled), with the close reason in the detail; an open issue SHALL stay `none`. This holds for every run kind: a task, a planning item, an outline item and a plan item. A failed read MUST be unknown. Settle MUST NOT delete the branch or close a pull request.

#### Scenario: Item closed as completed
- **WHEN** a later tick finds the planning item closed as completed, its thread not settled, and no pull request for its branch
- **THEN** Settle settles the thread and reports "closed without a merged pull request (COMPLETED)"

#### Scenario: Outline closed as not planned
- **WHEN** a later tick finds an outline item closed as not planned, its thread not settled, and no pull request for its branch
- **THEN** Settle settles the thread and reports "closed without a merged pull request (NOT_PLANNED)"

#### Scenario: Task closed by the owner
- **WHEN** a Phase Feature item is closed, its thread not settled, and no merged pull request is found
- **THEN** Settle settles the thread and reports it as cancelled

#### Scenario: Issue read fails
- **WHEN** Settle's re-read of a closed item fails
- **THEN** the item is unknown and nothing is settled
