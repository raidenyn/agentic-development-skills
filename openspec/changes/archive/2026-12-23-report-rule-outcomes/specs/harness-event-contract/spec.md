## ADDED Requirements

### Requirement: Time source of the rule event

The contract SHALL state the time source of `harness.rule` in that event's own entry, as `record`, and SHALL
leave `envelope`, which declares the time sources of the other two events, unchanged.

#### Scenario: The new event leaves the envelope alone

- **WHEN** `check` compares the contract holding `harness.rule` with the contract before it, both with
  `eventVersion` 1, after `acknowledge`
- **THEN** it exits zero, and `envelope` is equal in both

## MODIFIED Requirements

### Requirement: Written wire contract

The repository SHALL state the wire contract of `harness.versions`, `harness.verify_run`, `harness.rule` and the
Verify phase report in `contracts/harness-events/contract.json`, written from what the code on `main` sends: the
OTLP envelope, every attribute of each event with its OTLP type, its allowed values or value rule and its
presence rule, the records that are never sent, and the phase file line and `phases` entry formats.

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

### Requirement: Contract proved through the real sending code

For every field and every allowed value, a test SHALL assert the raw JSON body that the real record
builders and `postRecords` post, never an object built by hand. This includes `exit_kind` `signal`,
`spawn-error` and `timeout`; `time_source` `host`, `receipt` and `receipt-late` as literals; the `task`
trigger; a subagent `agent.id`; `build.config`; the phase names `build`, `test`, `lint`, `typecheck` and
`other`; `cached` `0` and `1`; and every `moment` and `outcome` of `harness.rule`.

#### Scenario: A body differs from its example

- **WHEN** the record built for an example case, posted through `postRecords`, differs in any byte of its
  parsed JSON from the example file
- **THEN** the unit contract test for that case fails

#### Scenario: Values that need a real run

- **WHEN** the built hook entries run a verify command that kills itself with a signal, one that cannot be
  started, one that outlives its timeout, a ticked task, a subagent edit, and a command writing phase lines
  with `build`, `typecheck`, an unknown name and `cached` `false`
- **THEN** the recording receiver gets records whose attributes equal `{stringValue: "signal"}`,
  `{stringValue: "spawn-error"}`, `{stringValue: "timeout"}`, `{stringValue: "task"}`, a non-`main`
  `agent.id`, and a `phases` value naming `build`, `typecheck` and `other` with a `:0` cached flag

#### Scenario: Aborted runs send nothing

- **WHEN** a verify run is cut off at the hook deadline
- **THEN** the receiver gets no `harness.verify_run` record for it

#### Scenario: A rule's denial through the built hook

- **WHEN** the built Claude Code hook gets a gated command that a rule denies
- **THEN** the recording receiver gets one `harness.rule` record naming the rule, `gate` and `denied`
