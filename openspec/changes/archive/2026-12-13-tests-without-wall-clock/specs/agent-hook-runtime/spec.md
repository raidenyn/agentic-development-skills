## ADDED Requirements

### Requirement: Test send budget
The hook runtime SHALL read `AGENT_HARNESS_SEND_BUDGET_MS`, a positive integer of milliseconds, when it records a handler report and when it starts the `harness.versions` send, from the environment the entry got (the `env` option of the Claude Code `main()`, else `process.env`). When it is set, it SHALL replace the 1 second report budget and the session-start send timeout; a report SHALL stay capped by its handler's deadline. Any other value SHALL be ignored. The variable exists so that integration tests on a loaded machine still receive their records; with it unset, every send window is unchanged.

#### Scenario: Variable unset
- **WHEN** a hook runs without `AGENT_HARNESS_SEND_BUDGET_MS`
- **THEN** handler reports keep the 1 second budget and the `harness.versions` send keeps its timeout

#### Scenario: Variable set
- **WHEN** a Claude Code Stop hook runs with `AGENT_HARNESS_SEND_BUDGET_MS=20000` and its handler reports
- **THEN** the detached sender may post the report until 20 seconds after the report, capped by the handler's deadline

#### Scenario: An invalid value
- **WHEN** the variable is `0`, negative or not a number
- **THEN** the runtime uses the default windows

#### Scenario: Read per send
- **WHEN** an in-process OpenCode test sets the variable in `process.env` after the plugin loaded
- **THEN** the next report and the next session-start send use the new value

## MODIFIED Requirements

### Requirement: Reporting never fails or blocks a hook
A send SHALL wait at most 1 second, or the test send budget when one is set (Requirement: Test send budget), and SHALL ignore every failure. It SHALL NOT change a hook's result, add a notice or context, or write to the hook's output. On Claude Code the `harness.versions` send SHALL run beside the handlers, and handler reports SHALL be sent after the output was written (Requirement: Handler reports sent after delivery). On OpenCode no hook SHALL wait for a send. A dropped event SHALL NOT be retried or stored.

#### Scenario: Silent receiver
- **WHEN** the receiver accepts the connection and never answers
- **THEN** with no test send budget set, the hook returns its normal result within 1 second of the `harness.versions` send starting, and without waiting for a handler report's send, with no notice

#### Scenario: Refused connection
- **WHEN** nothing listens at the address
- **THEN** the hook returns its normal result with no notice

#### Scenario: Error status
- **WHEN** the receiver answers 500
- **THEN** the hook returns its normal result and no second request is made

### Requirement: Handler reports sent after delivery
Every `handle` call SHALL receive `report(records)`, which hands harness event records to the runtime while the call is open; records reported after the call ended, or by a replaced worker, SHALL be dropped. The runtime SHALL send the reports of one dispatch to the telemetry settings' receiver only after the dispatch's result exists, and no later than 1 second after the report, or the test send budget after it when one is set (Requirement: Test send budget). A proof check SHALL NOT report.

#### Scenario: Late report
- **WHEN** a handler reports after its deadline passed
- **THEN** nothing is sent

#### Scenario: Proof
- **WHEN** a proof check calls `report`
- **THEN** nothing is added to the requesting event's reports
