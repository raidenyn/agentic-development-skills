## ADDED Requirements

### Requirement: Usage recorded at turn end
At every turn end of a root agent or a subagent, the runtime SHALL record the usage of the model responses the host itself recorded since that agent's last recording, whether or not a handler is installed or a telemetry receiver is set. The runtime SHALL estimate no count and no cost.

#### Scenario: Root turn
- **WHEN** a root turn with two model responses ends
- **THEN** the ledger holds two entries with the agent `main` and the counts the host recorded

#### Scenario: Subagent
- **WHEN** a subagent of session `S` ends its turn
- **THEN** its entries name the session `S` and the subagent's id

#### Scenario: Nothing new
- **WHEN** a turn end finds no response that is not in the ledger
- **THEN** nothing is written and no `harness.usage` record is sent

### Requirement: Usage recorded at turn end: entry
Each recorded response SHALL carry its id, time, model, root session, agent, and four disjoint counts: fresh input, cache read, cache write, and output with thinking included. A response whose input or output count is missing or is no integer of at least 0 SHALL be left out.

#### Scenario: Response without an output count
- **WHEN** the host's record of a response has no output count
- **THEN** no entry is recorded for it, and the other responses of the turn are recorded

#### Scenario: Response without cache counts
- **WHEN** the host's record of a response has an input and an output count and no cache count
- **THEN** its entry has 0 for cache read and cache write

### Requirement: Usage recorded at turn end: Claude Code
On Claude Code the runtime SHALL read the transcripts that the hook payload names: at `SubagentStop` the subagent's, at `Stop` the root's and those of the session's subagents that are not running. It SHALL count each `message.id` once, and SHALL leave out copied lines (`forkedFrom`) and synthetic messages. It SHALL read them only after the hook's output was written.

#### Scenario: One response on several lines
- **WHEN** a transcript holds three lines with the same `message.id`
- **THEN** one entry is recorded

#### Scenario: Forked session
- **WHEN** a session's transcript starts with responses copied from another session, marked `forkedFrom`
- **THEN** only the session's own responses are recorded

#### Scenario: Subagent stopped without a turn end
- **WHEN** a subagent was stopped, no `SubagentStop` ran for it, and the root's turn ends
- **THEN** the subagent's responses are recorded under its own id

#### Scenario: Missing transcript
- **WHEN** the payload names a transcript that cannot be read
- **THEN** nothing is recorded for it and the hook's result is unchanged

### Requirement: Usage recorded at turn end: OpenCode
On OpenCode the runtime SHALL take the usage from the step events the host streams to the plugin, with the model of the step's start, and from its usage events for titles, compaction and generated text, with the model `unknown`. It SHALL add reasoning tokens to the output and SHALL record the cost the host gives. It SHALL record nothing for a session that is not this instance's own.

#### Scenario: Title usage
- **WHEN** a new session's running total holds usage that no step explains, as a title's does
- **THEN** that difference is an entry with the model `unknown` and the event's id

#### Scenario: A resumed session
- **WHEN** the plugin first sees a session after it began, and its running total holds earlier responses
- **THEN** the first total is the base and no entry repeats that history

#### Scenario: Step with reasoning
- **WHEN** a step ends with `output` 58 and `reasoning` 66
- **THEN** its entry has the output 124

#### Scenario: Child session
- **WHEN** a child session's turn ends
- **THEN** its entries name the root session, and the child session's id as the agent

#### Scenario: Session of another folder
- **WHEN** step events arrive for a session of another folder
- **THEN** nothing is recorded for it

### Requirement: Usage recorded at turn end: OpenCode, other moments
On OpenCode the runtime SHALL also record a session's usage when its execution failed or was interrupted, and when a usage event arrives while no execution of the session runs.

#### Scenario: Title after the last turn
- **WHEN** a session's title usage arrives after its only turn ended
- **THEN** it is recorded without another turn end

#### Scenario: Interrupted execution
- **WHEN** a session is interrupted after one finished step
- **THEN** that step is recorded

### Requirement: Usage ledger
The runtime SHALL keep the recorded responses in `<git common dir>/agent-harness/usage/<host>-<root session>/<agent>.jsonl`, one JSON line per response. The ledger SHALL hold no text of the session.

#### Scenario: Subagent file
- **WHEN** the subagent `a1` of the Claude Code session `S` ends its turn
- **THEN** its responses are in `claude-code-S/a1.jsonl`

### Requirement: Usage ledger: owner of a session
The runtime SHALL write `session.json` in the session's ledger folder once, at the first recording of its root agent, with the host, the session, the real path of its worktree's top level and, on Claude Code, the root transcript's path. It SHALL never change the content of an existing one.

#### Scenario: Session enters another worktree
- **WHEN** a session ended its first turn in worktree A and a later one in worktree B
- **THEN** its responses are recorded once, and `session.json` still names A

### Requirement: Usage ledger: old sessions
At a root session start that does not follow a compaction, the runtime SHALL delete the session folders of the ledger whose newest file is older than 90 days, except the folder of the session that starts. That folder SHALL count as used from then on.

#### Scenario: Old session folder
- **WHEN** a root session starts and the newest file of a session folder is 91 days old
- **THEN** that folder is deleted, and one whose newest file is 89 days old stays

#### Scenario: Old session resumed
- **WHEN** a root session starts whose own folder's newest file is 91 days old
- **THEN** its folder stays, its next turn end records only new responses, and another session that starts before that turn end does not delete it either

### Requirement: Usage event sent
The runtime SHALL send one `harness.usage` record per model for the responses it just added to the ledger, and only for those, with the time of the newest of them. The sending SHALL follow "Telemetry settings decide sending" and "Reporting never fails or blocks a hook". When the ledger cannot be written, no record SHALL be sent.

#### Scenario: Two models in one turn
- **WHEN** a turn end adds responses of two models and a receiver is set
- **THEN** the receiver gets two records whose `responses` and token counts are the sums per model

#### Scenario: No receiver
- **WHEN** the settings file has no `endpoint`
- **THEN** the ledger is written and no request is made

#### Scenario: Read-only git folder
- **WHEN** the ledger folder cannot be written
- **THEN** no record is sent, and the hook's result and output are unchanged

## MODIFIED Requirements

### Requirement: Test send budget
The hook runtime SHALL read `AGENT_HARNESS_SEND_BUDGET_MS`, a positive integer of milliseconds, when it records a handler report, when it starts the `harness.versions` send and when it builds a `harness.usage` report, from the environment the entry got (the `env` option of the Claude Code `main()`, else `process.env`). When it is set, it SHALL replace the 1 second report budget, the session-start send timeout and the usage report's timeout; a report SHALL stay capped by its handler's deadline. Any other value SHALL be ignored.

#### Scenario: Variable unset
- **WHEN** a hook runs without `AGENT_HARNESS_SEND_BUDGET_MS`
- **THEN** every send window is unchanged: handler reports keep the 1 second budget, and the `harness.versions` send and the usage report keep their timeout

#### Scenario: Variable set
- **WHEN** a Claude Code Stop hook runs with `AGENT_HARNESS_SEND_BUDGET_MS=20000` and its handler reports
- **THEN** the detached sender may post the report until 20 seconds after the report, capped by the handler's deadline

#### Scenario: An invalid value
- **WHEN** the variable is `0`, negative or not a number
- **THEN** the runtime uses the default windows

#### Scenario: Read per send
- **WHEN** an in-process OpenCode test sets the variable in `process.env` after the plugin loaded
- **THEN** the next report and the next session-start send use the new value

#### Scenario: Usage report
- **WHEN** a Claude Code Stop hook runs with `AGENT_HARNESS_SEND_BUDGET_MS=20000` and records new usage
- **THEN** the detached sender may post the usage records until 20 seconds after the report was built
