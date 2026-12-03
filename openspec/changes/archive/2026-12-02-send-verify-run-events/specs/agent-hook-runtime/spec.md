## ADDED Requirements

### Requirement: Trigger time in the handler context
Every `handle` call SHALL receive `receivedAt`, the epoch milliseconds at which the runtime received the triggering host event, and `hostCreatedAt` when the host gave the event's creation time, in process and in a worker alike. On Claude Code `receivedAt` SHALL be the runtime's receipt time of the hook input. On OpenCode a queued turn end SHALL keep the `receivedAt` and `hostCreatedAt` recorded when its completion arrived, however late its dispatch runs, and a tool hook SHALL receive the time its hook was entered. `hostCreatedAt` SHALL be given only as a finite positive integer of milliseconds.

#### Scenario: Queued OpenCode turn end
- **WHEN** an OpenCode completion with `created` = T is queued behind a running turn end
- **THEN** the handler of the queued turn end receives `hostCreatedAt` = T and the `receivedAt` recorded at its arrival

#### Scenario: Worker handler
- **WHEN** a handler runs in a worker on Claude Code
- **THEN** its context has `receivedAt` equal to the runtime's receipt time and no `hostCreatedAt`

### Requirement: Handler reports sent after delivery
Every `handle` call SHALL receive `report(records)`, which hands harness event records to the runtime while the call is open; records reported after the call ended, or by a replaced worker, SHALL be dropped. The runtime SHALL send the reports of one dispatch to the telemetry settings' receiver only after the dispatch's result exists, and no later than 1 second after the report. On Claude Code it SHALL send only after the hook output was written: the hook process SHALL start one detached sender after writing its output, only when the settings give a receiver address, and SHALL NOT wait for it; the address SHALL NOT appear on the sender's command line. On OpenCode the plugin SHALL send from its own process without starting one, after the dispatch result exists and without waiting for the host effect that result causes (a turn end's synthetic message, a queued context); the send SHALL never delay the hook result. A proof check SHALL NOT report.

#### Scenario: Claude Code report
- **WHEN** a handler reports one record and a receiver is configured
- **THEN** the hook writes its output and exits, and the receiver then gets the record

#### Scenario: Late report
- **WHEN** a handler reports after its deadline passed
- **THEN** nothing is sent

#### Scenario: No receiver
- **WHEN** a handler reports and the settings file has no `endpoint`
- **THEN** no process is started, no request is made and the hook result is unchanged

#### Scenario: Delegated to another worktree
- **WHEN** a Claude Code hook is delegated to the copy of another worktree and that copy's handler reports
- **THEN** the delegating entry starts the sender after writing the delegate's output

#### Scenario: Proof
- **WHEN** a proof check calls `report`
- **THEN** nothing is added to the requesting event's reports

## MODIFIED Requirements

### Requirement: Harness versions event at session start
When a root session starts and the settings give an address, the runtime SHALL post exactly one OTLP/HTTP JSON log record to `<endpoint>/v1/logs`, whether or not any handler is installed. A session start that follows a compaction, and the start of a subagent or child session, SHALL send nothing.

#### Scenario: Claude Code session
- **WHEN** `SessionStart` with source `startup` arrives for session `s1` in a repository with `hook-runtime` 0.5.0 locked
- **THEN** the receiver gets one record with `session.id` `s1`, `agent.host` `claude-code` and `harness.tools` `hook-runtime@0.5.0`

#### Scenario: OpenCode session
- **WHEN** the OpenCode plugin serves the first event of a root session
- **THEN** the receiver gets one `harness.versions` record with that session's id and `agent.host` `opencode`, and later events of the session send no `harness.versions` record

#### Scenario: After a compaction
- **WHEN** `session.start` is dispatched with `afterCompact: true`
- **THEN** no request is made

#### Scenario: Child session
- **WHEN** the first event of an OpenCode child session is served
- **THEN** no request is made for the child

#### Scenario: Another worktree
- **WHEN** a Claude Code session start is delegated to the copy of another worktree
- **THEN** one record is sent, built from that worktree

### Requirement: Reporting never fails or blocks a hook
A send SHALL wait at most 1 second and SHALL ignore every failure. It SHALL NOT change a hook's result, add a notice or context, or write to the hook's output. On Claude Code the `harness.versions` send SHALL run beside the handlers, and handler reports SHALL be sent after the output was written (Requirement: Handler reports sent after delivery). On OpenCode no hook SHALL wait for a send. A dropped event SHALL NOT be retried or stored.

#### Scenario: Silent receiver
- **WHEN** the receiver accepts the connection and never answers
- **THEN** the hook returns its normal result within 1 second of the `harness.versions` send starting, and without waiting for a handler report's send, with no notice

#### Scenario: Refused connection
- **WHEN** nothing listens at the address
- **THEN** the hook returns its normal result with no notice

#### Scenario: Error status
- **WHEN** the receiver answers 500
- **THEN** the hook returns its normal result and no second request is made
