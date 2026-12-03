## MODIFIED Requirements

### Requirement: Wake message
A wake SHALL be a message to the conductor thread that ends with the sentence "Run one wake of the project-conductor skill for this board." The message MAY start with one of:
- one `Trigger: webhook.` or `Trigger: timer.` line;
- one phase report line.

The board MUST come from the conductor thread's launch line, the first line of its first message, `<c>project-conductor <board URL>` where `<c>` is the host's command character (as in board-onboarding), never from the wake message.

#### Scenario: Manual wake
- **WHEN** the owner sends only the wake sentence to the conductor thread
- **THEN** the conductor runs one wake and ends with its report

### Requirement: The wake checks its own identity
Every wake SHALL write nothing, and SHALL report the fix, when either of these fails:
- the first line of its own first message is a launch line, `<c>project-conductor <board URL>`, where `<c>` is any one non-space character, such as `/` or `$`;
- the settings block's `conductor` equals its own thread id.

In that case Repair and Settle MUST NOT run either.

A title other than `<board title> Conductor` SHALL be reported as a gap with the rename as the owner step, and the wake SHALL go on.

#### Scenario: Thread renamed by hand
- **WHEN** the conductor thread's title is changed to "my conductor"
- **THEN** the next wake runs as usual, and its report lists the gap "Rename this thread to `<board title> Conductor`"

#### Scenario: Thread without a launch line
- **WHEN** a thread whose first message is "please conduct my board" holds the wake sentence and is named in the block's `conductor`
- **THEN** the wake writes nothing, and the report asks to archive this thread, delete its two triggers and onboard the board in a new thread that starts with `/project-conductor <board URL>` (or the host's command character, such as `$project-conductor` in OpenCode), then register every webhook again

#### Scenario: OpenCode conductor
- **WHEN** the conductor thread's first message is `$project-conductor <board URL>` and the block's `conductor` is this thread
- **THEN** the identity check passes and the wake goes on

#### Scenario: Block names another thread
- **WHEN** the settings block's `conductor` holds another thread's id
- **THEN** the wake writes nothing and names that thread
