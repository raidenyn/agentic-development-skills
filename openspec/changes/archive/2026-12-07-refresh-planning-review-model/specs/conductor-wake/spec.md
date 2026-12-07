## ADDED Requirements

### Requirement: Refresh the review model of a planning run
After Stuck and before Start, a wake SHALL compare, for each item that Stuck left `ok` with "Run phase" plan, the review cell the run was told last with the board's review cell. The board's review cell is the settings block's `model.review` value as written, or `none` when the block has no such line. The cell the run was told last is the `Review model:` line of the newest message in the "Run thread" that the conductor sent, with the exact line `Launch key: <repo>#<issue> attempt <Attempt>`. When the two differ and the thread is working, the wake SHALL send the refresh message once and read it back. The wake MUST NOT resolve the cell, MUST write nothing on the board or the issue for a refresh, and MUST NOT run this step when Stuck did not run.

#### Scenario: Review model changed during planning
- **WHEN** the start instruction of `o/r#7 attempt 1` said `Review model: a/b#high`, the board now has `model.review: c/d#low`, and the thread has an active run in "Run phase" plan
- **THEN** the wake sends the thread one refresh message with `c/d#low`

#### Scenario: Next wake
- **WHEN** the next wake finds the refresh message with `c/d#low` in the thread and the board still has `c/d#low`
- **THEN** it sends nothing to the thread

#### Scenario: Changed back
- **WHEN** the thread was told `a/b#high` and then `c/d#low`, and the board has `a/b#high` again
- **THEN** the wake sends a refresh message with `a/b#high`

#### Scenario: Review model removed
- **WHEN** the thread was told `a/b#high` and the settings block no longer has a `model.review` line, or holds `model.review: none`
- **THEN** the wake sends a refresh message with `Review model: none` and no reviewer sentence

#### Scenario: Run in implement
- **WHEN** the board's review cell changes while the item is in "Run phase" implement or care
- **THEN** the wake sends no refresh message to its thread

#### Scenario: Blocked item
- **WHEN** the board's review cell changes while the planning item is labelled `blocked`
- **THEN** the wake sends no refresh message, and a later wake that finds the label gone and the thread working sends it

### Requirement: Refresh only a working thread
A refresh message SHALL be sent only to a thread that has an active run or background work, has no pending request, is not archived and is titled with the launch key. When the newest conductor message with the launch key is an apply instruction, or no conductor message with the launch key and a `Review model:` line is found, the wake MUST send nothing and report why. A failed read, send or read-back SHALL end the step for that item only, with the error in the report.

#### Scenario: Plan reported, thread idle
- **WHEN** the board's review cell changed and the planning thread is idle with no background work
- **THEN** no refresh message is sent, and the apply instruction carries the new cell

#### Scenario: Reviewer in the background
- **WHEN** the thread has no active run but waits for a background reviewer, and the board's review cell changed
- **THEN** the refresh message is sent

#### Scenario: Apply message already sent
- **WHEN** an earlier wake sent the apply instruction and "Run phase" is still plan
- **THEN** no refresh message is sent

### Requirement: Refresh message
The refresh message SHALL be sent with `t3_thread_send` in mode `auto` without a fresh context. Its first line SHALL say that the board's review model changed while the run is in planning and name `task-run`'s section Review refresh, and SHALL end, after one space, with `Use <cell> for review.` when the board has a review cell. Its body SHALL hold the lines `Launch key: <launch key>`, `Phase: plan` and `Review model: <cell, or none>`. It MUST NOT start with a command, and MUST NOT hold a `Head:` line, a `Phase: implement` line or the text `phase-done`.

#### Scenario: Message with a cell
- **WHEN** the board's review cell is `c/d#low` and the launch key is `o/r#7 attempt 1`
- **THEN** the first line ends with `Use c/d#low for review.`, and the body holds `Launch key: o/r#7 attempt 1`, `Phase: plan` and `Review model: c/d#low`

#### Scenario: Not taken for the apply message
- **WHEN** a thread holds a refresh message and then its plan report is judged
- **THEN** the half-done switch check does not match the refresh message

### Requirement: Refresh fence
`skills/project-conductor/references/run-github.md` SHALL hold a documented fence that decides a refresh from the saved thread read and settings, and the integration tests SHALL run it on fixtures.

#### Scenario: Refresh fence run by the tests
- **WHEN** `pnpm run test:integration` runs
- **THEN** it extracts the fence from `run-github.md` and runs it on threads with the same cell, a changed cell, a removed cell, an idle thread, an apply message and no instruction

## MODIFIED Requirements

### Requirement: Wake order
A wake SHALL run in this order:
1. preflight;
2. the identity check;
3. Repair, with the restarts of dead threads;
4. Settle;
5. the board read again;
6. the end-of-board check;
7. Advance;
8. Stuck, with the restarts of stuck threads, skipped when Advance did not run;
9. Refresh, skipped when Stuck did not run;
10. Start, skipped at the end of the board;
11. Parked, which lists the parked items also when Start was skipped;
12. the automatic trigger check when its condition holds;
13. the parked message, when it is due;
14. the wake report.

#### Scenario: End found in a wake
- **WHEN** the end-of-board check holds
- **THEN** Start does not run, Advance does, and the triggers are disabled after Advance

#### Scenario: Plan report kept through an outage
- **WHEN** the conductor was down for 3 hours and the next wake finds a planned thread idle since then, with its matching plan report kept
- **THEN** Advance answers the report `act` first, and the thread is not restarted

### Requirement: Wake report
Every wake SHALL end with a report that lists:
- the trigger;
- the items repaired, with each action;
- the threads settled, and every issue labelled for a merge that left it open;
- the items restarted, each with its attempt, its reason (`dead`, `stuck` or `error`) with the detail, the phase it resumed in, and its old and new threads;
- the result of the Stuck step for each item it judged, or why the step did not run;
- the result of the Refresh step for each item it looked at, or why the step did not run;
- the items started, with their thread ids;
- the items not started, each with its reason;
- the answer given to each report, `earlier-attempt`, `care` and `phase-unknown` included, both answers when a report gets `finish-switch` and then `care`;
- half-made claims;
- the state of the triggers when this wake changed them or checked them;
- gaps with their owner steps.

#### Scenario: Wake with nothing to do
- **WHEN** nothing needs repair or settling, no item is startable, no report is pending, and no refresh message and no parked message is sent
- **THEN** the report says so and lists every skipped item with its reason

#### Scenario: Earlier-attempt answer listed
- **WHEN** a wake answers a report `earlier-attempt`
- **THEN** the Report answers list holds the issue, the message id, the sender and `earlier-attempt`

#### Scenario: Care answer listed
- **WHEN** a wake answers a report `care`
- **THEN** the Report answers list holds the issue, the message id, the sender, `care` and the thread id

#### Scenario: Restart listed
- **WHEN** a wake restarted `o/r#7` as attempt 2 because its thread was missing
- **THEN** the Restarted list holds `o/r#7`, attempt 2, `dead`, "Run thread <id> is missing", the phase, the old thread and the new thread

#### Scenario: Refresh listed
- **WHEN** a wake sent the new review cell `c/d#low` to the planning run of `o/r#7`, which was told `a/b#high` last
- **THEN** the Review model refreshed list holds `o/r#7`, `sent`, both cells and the thread id
