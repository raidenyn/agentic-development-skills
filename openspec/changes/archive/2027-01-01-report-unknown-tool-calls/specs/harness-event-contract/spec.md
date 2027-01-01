## MODIFIED Requirements

### Requirement: Written wire contract

The repository SHALL state the wire contract of `harness.versions`, `harness.verify_run`, `harness.rule`,
`harness.usage`, `harness.unknown_call` and the Verify phase report in `contracts/harness-events/contract.json`,
written from what the code on `main` sends: the OTLP envelope, every attribute of each event with its OTLP type,
its allowed values or value rule and its presence rule, the records that are never sent, and the phase file line
and `phases` entry formats.

#### Scenario: Every sent attribute is in the contract

- **WHEN** a contract test posts any example record through `postRecords`
- **THEN** every attribute key in the posted body is listed for that event in `contract.json` with the
  OTLP type it was sent with

#### Scenario: Every contract value has a case

- **WHEN** the contract tests read `contract.json` and `examples/index.json`
- **THEN** every attribute and every fixed-set value in the contract has at least one example case or a
  "never sent" entry, every index row with a file has that field and value in its example body (or lacks
  the field when the row is marked absent), and the tests fail otherwise

#### Scenario: Version in the contract matches the wire

- **WHEN** `eventVersion` in `contract.json` differs from the `event.version` the code posts
- **THEN** the contract tests fail

## ADDED Requirements

### Requirement: Unknown call event

The contract SHALL define `harness.unknown_call`, one record per tool call that started and had no recorded result when its session started again. It SHALL state the event's time source in the event's own entry, as `record`, and SHALL leave `envelope` and `eventVersion` unchanged.

#### Scenario: The new event is additive

- **WHEN** `check` compares the contract holding `harness.unknown_call` with the contract before it, after `acknowledge`
- **THEN** it exits zero, `eventVersion` is 1 in both and `envelope` is equal in both

#### Scenario: No input on the wire

- **WHEN** the record of a shell call is built
- **THEN** no attribute holds the command

### Requirement: Unknown call event: attributes

`harness.unknown_call` SHALL have these attributes, all always present: the strings `agent.host` (`claude-code`, `opencode` or `codex`), `tool` (the host's name of the tool), `kind` (`shell`, `edit` or `other`) and `reported_by` (`runtime` or `host`), and the int `age_ms`, the milliseconds from the call's start to the record. `agent.id` SHALL be the agent that made the call.

#### Scenario: Subagent's call

- **WHEN** the example of a subagent's call is read
- **THEN** its `agent.id` is the subagent's id and its `session.id` is the root session's
