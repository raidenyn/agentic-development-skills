## MODIFIED Requirements

### Requirement: The skill names the events as the contract has them
The skill's event reference SHALL list all five events, `harness.versions`, `harness.verify_run`, `harness.rule`, `harness.usage` and `harness.unknown_call`, and for each every attribute with its type, its presence and its fixed values (or `free` where the contract has no fixed set), the values that are never sent, and every phase name of the Verify phase report, exactly as `contracts/harness-events/contract.json` has them. It SHALL state that `contract.json` is authoritative.

#### Scenario: In step with the contract
- **WHEN** the skill's unit test compares the event reference with `contract.json`
- **THEN** every event name, attribute, type, presence, fixed value, never-sent value and phase name agrees

#### Scenario: A field removed from the skill
- **WHEN** the comparison runs on a copy of the event reference with the `trigger` row removed
- **THEN** it reports `trigger` of `harness.verify_run` as missing and the test fails on such a difference

#### Scenario: A name the contract does not have
- **WHEN** the comparison runs on a copy of the event reference with an extra attribute row or an extra phase name
- **THEN** it reports the extra name

## ADDED Requirements

### Requirement: The skill tells how to read unknown calls
The metrics reference SHALL say that `harness.unknown_call` records are counted one per call, that `reported_by` tells whether the runtime's notice or the host told the agent, that a session that was never resumed sends none, that a call which ended without a result event can be among them, and whether `agent-stats` shows them yet.

#### Scenario: Counting recovered calls
- **WHEN** an agent asks how often a session was resumed with a call of unknown outcome
- **THEN** the reference says to count the records by `session.id`, and that a session never resumed is not among them
