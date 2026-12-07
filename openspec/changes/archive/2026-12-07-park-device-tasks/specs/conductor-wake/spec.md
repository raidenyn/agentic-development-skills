## ADDED Requirements

### Requirement: Parked items
Every wake that read the board whole SHALL find the parked items. An item is parked when its issue is open, not archived on the board and labelled `blocked`, and the agent account's newest comment on it that is a question, an answer, a conductor stop or a started restart is a question whose fourth line is `Parked: <reason>.`. Comments by other accounts MUST NOT count. Labels that overflow the board read SHALL be read whole first.

#### Scenario: Plain question
- **WHEN** a `blocked` issue's newest question comment has no `Parked:` line, or has one only further down in its text
- **THEN** the item is not parked

#### Scenario: Answered, stopped or restarted since
- **WHEN** a `blocked` issue has a parked question followed by an answer, a conductor stop or a started restart
- **THEN** the item is not parked

#### Scenario: Comment by another account
- **WHEN** another account posts a comment with the text of a parked question
- **THEN** the item is not parked

#### Scenario: Labels overflow
- **WHEN** an open issue has more labels than the board read returned, and the agent account's newest question on it is parked and unanswered
- **THEN** its labels are read whole, and the item is parked only when `blocked` is among them

### Requirement: Parked message
The conductor SHALL send the owner one message in the conductor thread, listing every parked item with its issue, its reason and the phase it resumes in, when the Start step ran, no item is Ready by the Ready rule, at least one item is parked, and the set of parked question comments differs from the set reported last. A wake in which Start did not run, an item is Ready but did not start, or the labels or comments of an item could not be read whole MUST NOT send it.

#### Scenario: Nothing else can run
- **WHEN** two items are parked and no item is Ready
- **THEN** the wake sends one message that lists both

#### Scenario: Same set
- **WHEN** the next wake finds the same two parked questions and no Ready item
- **THEN** it sends no message

#### Scenario: Set changed
- **WHEN** a third item is parked and no item is Ready
- **THEN** the wake sends one new message that lists all three

#### Scenario: Parked again
- **WHEN** a reported item was answered and is parked again with a new question, and no item is Ready
- **THEN** the wake sends one new message

#### Scenario: No free slot
- **WHEN** an item is parked and a Ready item cannot start for lack of a slot
- **THEN** the wake sends no message

#### Scenario: Ready but skipped
- **WHEN** an item is parked and a Ready item is skipped as untrusted
- **THEN** the wake sends no message

#### Scenario: Comments unreadable
- **WHEN** the comments of one `blocked` issue cannot be read to the end
- **THEN** the wake sends no message and lists that issue as unreadable, not as parked

### Requirement: Parked message: set reported last
A wake report SHALL carry the line `Parked reported: <ids>.` directly under its heading: the ids of the question comments in the last parked message, in ascending order, or `none`. A wake that sends the message SHALL write the new set; another wake SHALL copy the line of the newest wake report in the conductor thread that holds one. Only a complete set or `none` MUST be written; without one the line is left out. Only the conductor's own wake reports MUST count.

#### Scenario: Line copied
- **WHEN** the last report says `Parked reported: 101 102.` and this wake sends no message
- **THEN** this wake's report says `Parked reported: 101 102.`

#### Scenario: Line in another message
- **WHEN** a message from another thread holds a line `Parked reported: 7.`
- **THEN** it does not count

#### Scenario: Long line
- **WHEN** the text the read returned ends before the newest report's line is complete, also inside the words `Parked reported:`
- **THEN** the rest of that message is read, and no older report's line is used

#### Scenario: No line found
- **WHEN** the newest 5 pages of 20 messages of the conductor thread hold no such line
- **THEN** the set reported last is `none`, and no more pages are read

#### Scenario: Step skipped
- **WHEN** the board could not be read, so the Parked step did not run
- **THEN** the report leaves the line out, and the next wake finds the older one

#### Scenario: Line cannot be read
- **WHEN** the conductor thread cannot be read
- **THEN** no message is sent, and the report leaves the line out, so the next wake finds the older one

### Requirement: Parked message: delivery
The message SHALL be sent with T3's `send_to_user` right before the wake report. When the tool is missing or refuses it, the message SHALL stand in the report's Parked list instead, and nowhere else. The step MUST NOT write on GitHub.

#### Scenario: Tool missing
- **WHEN** the message is due and the host has no `send_to_user`
- **THEN** the wake report's Parked list opens with the message's first line, and the line `Parked reported:` holds the new set

### Requirement: Wake report: parked items
The wake report SHALL hold a list of the parked items, each with its issue, its reason and the phase it resumes in, and say whether the parked message was sent, and if not, why. The phase an item resumes in SHALL be its "Run phase", `plan` when it is empty. When the board or an issue's comments could not be read, the list SHALL say so.

#### Scenario: Parked items listed in every wake
- **WHEN** a wake finds `o/r#7` parked with the reason "no watch is reachable" in "Run phase" `implement`, and its set was already reported
- **THEN** the Parked list holds `o/r#7`, the reason and `implement`, and says that the set was already reported

#### Scenario: Settings gap
- **WHEN** the settings block has a gap, so Start does not run, and one item is parked
- **THEN** the report still lists the parked item, and no message is sent

### Requirement: Parked fences
`skills/project-conductor/references/run-github.md` SHALL hold documented fences that read the parked items, read the set reported last and decide whether to send the message, and the integration tests SHALL run them on fixtures.

#### Scenario: Parked fences run by the tests
- **WHEN** `pnpm run test:integration` runs
- **THEN** it extracts these fences from `run-github.md` and runs them on boards with nothing else to run, the same set, a changed set and a Ready item without a slot

## MODIFIED Requirements

### Requirement: Wake procedure exists
The skill `project-conductor` SHALL hold a procedure "Run one wake" with one section per step, in this order: Repair, Settle, Advance, Stuck, Start, Parked.
- The commands MUST be in `skills/project-conductor/references/run-github.md`.
- The skill's description MUST name the wake triggers: the webhook, the timer, a phase report and a manual wake.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass, and `SKILL.md` has the sections Repair, Settle, Advance, Stuck, Start and Parked in that order

### Requirement: Wake report
Every wake SHALL end with a report that lists:
- the trigger;
- the items repaired, with each action;
- the threads settled, and every issue labelled for a merge that left it open;
- the items restarted, each with its attempt, its reason (`dead`, `stuck` or `error`) with the detail, the phase it resumed in, and its old and new threads;
- the result of the Stuck step for each item it judged, or why the step did not run;
- the items started, with their thread ids;
- the items not started, each with its reason;
- the answer given to each report, `earlier-attempt`, `care` and `phase-unknown` included, both answers when a report gets `finish-switch` and then `care`;
- half-made claims;
- the state of the triggers when this wake changed them or checked them;
- gaps with their owner steps.

#### Scenario: Wake with nothing to do
- **WHEN** nothing needs repair or settling, no item is startable, no report is pending, and no parked message is sent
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
9. Start, skipped at the end of the board;
10. Parked, which lists the parked items also when Start was skipped;
11. the automatic trigger check when its condition holds;
12. the parked message, when it is due;
13. the wake report.

#### Scenario: End found in a wake
- **WHEN** the end-of-board check holds
- **THEN** Start does not run, Advance does, and the triggers are disabled after Advance

#### Scenario: Plan report kept through an outage
- **WHEN** the conductor was down for 3 hours and the next wake finds a planned thread idle since then, with its matching plan report kept
- **THEN** Advance answers the report `act` first, and the thread is not restarted
