# harness-event-contract Specification

## Purpose

The wire contract of `harness.versions`, `harness.verify_run` and the Verify phase report, written
down from the code: every attribute, its OTLP type, its allowed values and presence, the records
that are never sent, and the phase file and `phases` entry formats. The same folder holds the shared
example bodies, the producer contract tests and the guard that makes a change to them loud.

## Requirements

### Requirement: Written wire contract

The repository SHALL state the wire contract of `harness.versions`, `harness.verify_run` and the Verify
phase report in `contracts/harness-events/contract.json`, written from what the code on `main` sends: the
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
`other`; and `cached` `0` and `1`.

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

### Requirement: Shared example records

The repository SHALL keep one example body per event and value under
`contracts/harness-events/examples/<event.name>/<case>.json`, each the exact JSON body `postRecords` posts
for one record built from fixed inputs, and an `examples/index.json` naming the field and value each case
proves.

#### Scenario: Examples are what the code sends

- **WHEN** the unit contract tests run
- **THEN** each example file equals the body the real code posts for its case

### Requirement: No silent contract change

`node scripts/harness-contract.mts check` SHALL fail when `contract.json`, an example, a contract test
file, a fixture those tests read or `scripts/harness-contract.mts` changed since the fingerprint in `contracts/harness-events/acknowledged.json`, and SHALL print that
the change may break comparison with stored harness events and the agent-stats parser, that the agent
must tell the user before going on, and the `acknowledge` command.

#### Scenario: Unacknowledged edit

- **WHEN** a contract test file changes and `acknowledge` was not run
- **THEN** `check` exits non-zero and prints the warning and the `acknowledge` command

#### Scenario: Acknowledge needs a note

- **WHEN** `acknowledge` runs without a non-empty `--note`
- **THEN** it exits non-zero and leaves `acknowledged.json` unchanged

### Requirement: Non-additive change raises the event version

`check` SHALL fail when, compared with a base, the contract removes an event, attribute or value, changes
a type, or makes an always-present attribute optional, unless `eventVersion` was raised. The base SHALL
default to the merge base with `origin/main` and SHALL be overridable with `--base <ref>`; when the base
cannot be read the comparison SHALL be skipped with a note on stderr.

#### Scenario: Renamed field

- **WHEN** an attribute is renamed in `contract.json` and its example, without raising `eventVersion`, and
  `check --base <ref>` names a commit holding the previous contract
- **THEN** `check` exits non-zero, naming the changed files, the warning to tell the user, and the removed
  attribute

#### Scenario: Additive change acknowledged

- **WHEN** an attribute is added to the contract and an example, and `acknowledge --note "<text>"` was run
- **THEN** `check` exits zero

### Requirement: The guard runs in the standard checks

The check SHALL run in `pnpm run check`, among the full units of `node scripts/verify.mts`, and in
`node scripts/verify.mts` whenever a contract file, a contract test or the guard script changes.

#### Scenario: Contract file edited

- **WHEN** the verify command runs for an edit of `contracts/harness-events/contract.json`
- **THEN** its planned checks include `node scripts/harness-contract.mts check` and
  `src/shared/lib/harness-contract.test.mts`

### Requirement: Agents are told the duty

A hooked rule SHALL tell an agent that changing the contract, its examples or its tests requires telling
the user what it may break for stored data and agent-stats before acknowledging, and that a non-additive
change needs a raised `event.version`.

#### Scenario: Rule delivered before acknowledge

- **WHEN** an agent in a session where the rule was not yet delivered first tries to run `node scripts/harness-contract.mts acknowledge`
- **THEN** the hooked-rules gate denies that call with the rule's text, and a retry runs
