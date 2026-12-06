## MODIFIED Requirements

### Requirement: Answer order
Advance SHALL answer each judged report with the first that applies, in this order: finish a half-done switch; stop for a foreign sender or a later attempt; already handled; act; care; not idle yet; stop for another mismatch; report only. Before this order applies, a report of an item whose `finish-switch` write of implement or `care` write failed earlier in the wake (Act's write excluded) is answered `phase-unknown`, and otherwise a report from an earlier attempt is answered `earlier-attempt`; `phase-unknown` wins when both apply.

#### Scenario: Half-done switch
- **WHEN** the recorded thread's report for the current attempt is judged, the thread holds the apply message for this launch key and head (for an implement report: this launch key and a `Phase: implement` line, with any head), and "Run phase" is plan
- **THEN** "Run phase" is set to implement, and nothing is sent or switched

#### Scenario: Care before report only
- **WHEN** the recorded thread's implement report for the current attempt matches on an item in "Run phase" implement
- **THEN** it is answered `care`, not `report-only`

### Requirement: Already handled
A report from the recorded thread for the current attempt whose phase is earlier than "Run phase" SHALL be acknowledged as a line in the wake's report. Nothing MUST be written or sent to the task thread.

#### Scenario: Repeated report
- **WHEN** R1's plan report arrives again from its recorded thread after "Run phase" became implement
- **THEN** the wake's report acknowledges it, and nothing is written or sent

#### Scenario: Repeated care report
- **WHEN** R1's implement report arrives again from its recorded thread after "Run phase" became care
- **THEN** it is answered `handled`, and nothing is written or sent

### Requirement: Other mismatches and report only
A report from the recorded thread for the current attempt whose `seq` or head does not match, or whose phase is later than "Run phase", SHALL stop the task as above. A malformed report, a report for an issue that is not a task on this board or whose claim is incomplete, and a matching report for a phase after implement SHALL be reported only, as not handled in M1.

#### Scenario: Head moved
- **WHEN** the recorded thread's newest plan report names a head that is not the remote head of the claimed branch (the linked branch, or the head branch of the issue's own closing pull request)
- **THEN** the task is stopped and reported

#### Scenario: Implement report with a wrong seq
- **WHEN** the recorded thread sends `phase=implement seq=3` for the current attempt on an item in "Run phase" implement
- **THEN** the task is stopped with the reason "seq=3, but phase implement expects seq=2"

#### Scenario: Implement report with a moved head
- **WHEN** the recorded thread's implement report names a head that is not the remote head of the claimed branch
- **THEN** the task is stopped with the head reason, and "Run phase" stays implement

### Requirement: Wake report
Every wake SHALL end with a report that lists:
- the trigger;
- the items repaired, with each action;
- the threads settled, and every issue labelled for a merge that left it open;
- the items started, with their thread ids;
- the items not started, each with its reason;
- the answer given to each report, `earlier-attempt`, `care` and `phase-unknown` included, both answers when a report gets `finish-switch` and then `care`;
- half-made claims;
- the state of the triggers when this wake changed them or checked them;
- gaps with their owner steps.

#### Scenario: Wake with nothing to do
- **WHEN** nothing needs repair or settling, no item is startable, and no report is pending
- **THEN** the report says so and lists every skipped item with its reason

#### Scenario: Earlier-attempt answer listed
- **WHEN** a wake answers a report `earlier-attempt`
- **THEN** the Report answers list holds the issue, the message id, the sender and `earlier-attempt`

#### Scenario: Care answer listed
- **WHEN** a wake answers a report `care`
- **THEN** the Report answers list holds the issue, the message id, the sender, `care` and the thread id

### Requirement: Apply instruction: leading command
The apply instruction's first line SHALL be `<c>openspec-apply-change <change> within <c>task-run`, with `<change>` the name of the change folder found at the reported head, followed by `. Use <cell> for review.` when the board has a review cell as "Instruction reviewer sentence" defines it, and by nothing when it has none. Its `Launch key:`, `Phase:` and `Head:` lines MUST keep the exact form that Switch looks up: `Launch key:` and `Head:` for a plan report, `Launch key:` and `Phase: implement` for an implement report.

#### Scenario: Apply instruction's first line
- **WHEN** the change folder at the reported head is `openspec/changes/add-widget/`, the implement model's instance is `opencode`, and the settings block has no `model.review` line or it is `none`
- **THEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run`, and Switch's half-done check still finds it by its `Launch key:` and `Head:` lines

#### Scenario: Apply instruction names the reviewer
- **WHEN** the change folder at the reported head is `openspec/changes/add-widget/`, the implement model's instance is `opencode`, and the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium`
- **THEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run. Use opencode/openai/gpt-6.2-sol#medium for review.`, and Switch's half-done check still finds it by its `Launch key:` and `Head:` lines

#### Scenario: Apply instruction found for an implement report
- **WHEN** a care report arrives while "Run phase" reads plan after a failed write, and the thread holds the apply message
- **THEN** Switch's half-done check finds it by its `Launch key:` and `Phase: implement` lines, with any `Head:`

## ADDED Requirements

### Requirement: Care on a matching implement report
When a report has phase implement, "Run phase" is implement, the sender is "Run thread", the attempt is "Attempt", `seq` is 2 and `head` equals the remote head of the claimed branch (the linked branch, or the head branch of the issue's own closing pull request), the conductor SHALL write "Run phase" `care` and read it back, and answer `care`. It MUST NOT wait for the thread to be idle, switch its model or send it anything. A failed write or read-back SHALL be reported and the report judged again at the next wake.

#### Scenario: Matching care report
- **WHEN** R1 is in "Run phase" implement and its recorded thread sends `phase=implement seq=2` for the current attempt with the claimed branch's remote head
- **THEN** "Run phase" reads care, the wake's report lists R1 as `care`, and the thread receives no message and no model switch

### Requirement: Switch decision fence
`skills/project-conductor/references/run-github.md` SHALL hold one documented `jq` decision fence for Switch steps 2 and 3, run twice in the existing order. Without a remote head it prints `stop` with the Stop reason for a later phase or a `seq` mismatch, else `read-head`; the remote head SHALL NOT be read before that. After a successful head read, with the head and the remote head, it prints `stop` for a head mismatch, `wait` for a plan report, `care` for an implement report, else `report-only` "not handled in M1". The integration tests SHALL run that fence. The half-done check's fence (with its `<phase>` argument), the `phase-unknown.txt` check and the Care write fence SHALL also be documented fences that the tests run.

#### Scenario: Fence routes an implement report
- **WHEN** the fence runs with phase implement, "Run phase" implement, `seq` 2 and a head equal to the remote head
- **THEN** it prints `care`

#### Scenario: Wrong seq stops before the head read
- **WHEN** the fence runs without a remote head for phase implement, "Run phase" implement and `seq` 3
- **THEN** it prints the `seq` stop, and no head is read

### Requirement: Half-done switch found for an implement report
When "Run phase" is plan and the "Run thread"'s report for the current "Attempt" has phase implement, Switch's half-done check SHALL match the apply message by its `Launch key:` and `Phase: implement` lines, with any `Head:`; for a plan report it SHALL match both the `Launch key:` and `Head:` lines. On a match the conductor SHALL answer `finish-switch` and write "Run phase" implement and read it back; for an implement report only, it SHALL then judge the same report in the same wake against "Run phase" implement, a stop there recording "Resume in phase: implement". Every stop written later in the same wake for that item SHALL record the "Run phase" last read back for it in the wake, not the board read's value; when a "Run phase" write of the wake for the item (the `finish-switch` write of implement or the `care` write) or its read-back fails, the item SHALL get no continuation and no later stop in that wake, whatever the later report's route (foreign sender and later attempt included), each such report being answered `phase-unknown`. A plan report's `finish-switch` SHALL end there, as today.

#### Scenario: Finish-switch read-back fails
- **WHEN** the half-done check matches an implement report, the write of "Run phase" implement succeeds but its read-back fails, and a later report in the same wake would stop the same item
- **THEN** the report is not judged again in that wake, the later report is answered `phase-unknown` and no stop is written for the item; the next wake judges its reports again

#### Scenario: Care report after a lost implement write
- **WHEN** the apply instruction was sent for head A, the "Run phase" write failed, and the thread's care report names head B, the remote head
- **THEN** the wake answers `finish-switch`, writes "Run phase" implement, then answers the report `care` and writes "Run phase" care

#### Scenario: Start message alone
- **WHEN** "Run phase" is plan, an implement report arrives, and the thread holds only the start instruction for the launch key
- **THEN** the half-done check does not match

#### Scenario: Plan report keeps the head match
- **WHEN** "Run phase" is plan and the thread holds an apply message for another head than the plan report's
- **THEN** the half-done check does not match

#### Scenario: Care write fails
- **WHEN** a matching care report gets `care` and the "Run phase" write or its read-back fails
- **THEN** the wake reports the answer `care` with the failed write, writes nothing more for the item, and the next wake judges the report again

#### Scenario: Later report after a failed care write
- **WHEN** the `care` read-back of an item fails and a later report of that item from a foreign sender is judged in the same wake
- **THEN** it is answered `phase-unknown`, no stop comment is written, and the Wake report lists `phase-unknown` for it
