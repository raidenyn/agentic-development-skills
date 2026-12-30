## MODIFIED Requirements

### Requirement: Written wire contract

The repository SHALL state the wire contract of `harness.versions`, `harness.verify_run`, `harness.rule`,
`harness.usage` and the Verify phase report in `contracts/harness-events/contract.json`, written from what the
code on `main` sends: the OTLP envelope, every attribute of each event with its OTLP type, its allowed values or
value rule and its presence rule, the records that are never sent, and the phase file line and `phases` entry
formats.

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

### Requirement: Usage event

The contract SHALL define `harness.usage` with the string attributes `model` and `source` (`transcript` or `events`), the int attributes `responses`, `input_tokens`, `cache_read_tokens`, `cache_write_tokens` and `output_tokens`, all always present, and the optional int attribute `cost_microusd`. It SHALL state the event's time source in the event's own entry, as `record`, and SHALL leave `envelope` and `eventVersion` unchanged.

#### Scenario: The new event is additive

- **WHEN** `check` compares the contract holding `harness.usage` with the contract before it, after `acknowledge`
- **THEN** it exits zero, `eventVersion` is 1 in both and `envelope` is equal in both

#### Scenario: Subagent usage

- **WHEN** the example of a subagent's usage is read
- **THEN** its `agent.id` is the subagent's id and its `session.id` is the root session's

### Requirement: Usage event: how to read it

The contract SHALL state that the four token attributes of `harness.usage` are disjoint and add up to the record's total, that a record holds only the usage since the record before it, so a reader sums records, and that `cost_microusd` is present only when the host logged a cost for every response in the record.

#### Scenario: Host without a cost per response

- **WHEN** the Claude Code example is read
- **THEN** it has `source` `transcript` and no `cost_microusd`
