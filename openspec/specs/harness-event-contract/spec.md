# harness-event-contract Specification

## Purpose

The wire contract of `harness.versions`, `harness.verify_run` and the Verify phase report, written
down from the code: every attribute, its OTLP type, its allowed values and presence, the records
that are never sent, and the phase file and `phases` entry formats. The same folder holds the shared
example bodies, the producer contract tests and the guard that makes a change to them loud.

## Requirements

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

The check SHALL run in `pnpm run check`, in PR CI, and in every full run of `node scripts/verify.mts`
(turn end or ticked task, and so before a push, which needs a passing verify run) whose changed paths
select it. An edit run of `node scripts/verify.mts` SHALL NOT run the check; an edit of a file under
`contracts/harness-events/` SHALL still run `tests/unit/harness-contract.test.mts`.

#### Scenario: Contract file edited

- **WHEN** the verify command runs for an edit of `contracts/harness-events/contract.json`
- **THEN** its planned checks include `tests/unit/harness-contract.test.mts` and do not include
  `node scripts/harness-contract.mts check`

#### Scenario: Guard or contract test edited

- **WHEN** the verify command runs for an edit of `scripts/harness-contract.mts` or
  `modules/verify-gate/tests/integration/contract.test.mts`
- **THEN** its planned checks do not include `node scripts/harness-contract.mts check`

#### Scenario: Full run after a guard change

- **WHEN** the verify command plans a full run (turn end or ticked task) with a changed list naming
  `scripts/harness-contract.mts`
- **THEN** its planned checks include `node scripts/harness-contract.mts check`

#### Scenario: Full run after a contract folder change

- **WHEN** the verify command runs a full run with a changed list naming a file under
  `contracts/harness-events/`
- **THEN** the planner selects every check, and the run executes `node scripts/harness-contract.mts check`

### Requirement: Agents are told the duty
A hooked rule SHALL tell an agent that changing the contract, its examples or its tests requires telling
the user what it may break for stored data and agent-stats before acknowledging (in a conductor run,
writing it as the Unattended acknowledgement requirement says), and that a non-additive change needs a
raised `event.version`.

#### Scenario: Rule delivered before acknowledge

- **WHEN** an agent in a session where the rule was not yet delivered first tries to run `node scripts/harness-contract.mts acknowledge`
- **THEN** the rule engine's gate denies that call with the rule's text, and a retry runs

### Requirement: Unattended acknowledgement

In a conductor run the hooked rule SHALL send the note to "Decided without you" in the change's
`brainstorm.md` (and the PR body once it exists), with the same text as `--note`, and SHALL tell the agent
to acknowledge when a full verify run blocks, not after each edit. It SHALL say where the check runs.

#### Scenario: Conductor run has a place to tell the owner

- **WHEN** an agent reads the delivered rule in a conductor run
- **THEN** the rule names "Decided without you" in the change's `brainstorm.md` as where the note goes,
  says the `--note` holds the same text, and says a raised `eventVersion` stops by the decision policy

#### Scenario: Rule names where the check runs

- **WHEN** an agent reads the delivered rule
- **THEN** it names the full verify run (turn end and ticked tasks, so before a push), `pnpm run check`
  and PR CI, and says edits do not run the check

#### Scenario: Repeated acknowledgement

- **WHEN** the contract changes again after an acknowledgement in a conductor run
- **THEN** the rule says to acknowledge again and replace the earlier "Decided without you" entry, and
  says a change needing a raised `eventVersion` stops by the decision policy

### Requirement: Time source of the rule event

The contract SHALL state the time source of `harness.rule` in that event's own entry, as `record`, and SHALL
leave `envelope`, which declares the time sources of the other two events, unchanged.

#### Scenario: The new event leaves the envelope alone

- **WHEN** `check` compares the contract holding `harness.rule` with the contract before it, both with
  `eventVersion` 1, after `acknowledge`
- **THEN** it exits zero, and `envelope` is equal in both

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
