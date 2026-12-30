## MODIFIED Requirements

### Requirement: The skill names the events as the contract has them
The skill's event reference SHALL list all four events, `harness.versions`, `harness.verify_run`, `harness.rule` and `harness.usage`, and for each every attribute with its type, its presence and its fixed values (or `free` where the contract has no fixed set), the values that are never sent, and every phase name of the Verify phase report, exactly as `contracts/harness-events/contract.json` has them. It SHALL state that `contract.json` is authoritative.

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

### Requirement: The skill tells how to read usage
The metrics reference SHALL say how to read `harness.usage`: sum the records, the four token attributes add up to the total, the subagent share is the records whose `agent.id` is not `main`, and a run is the sum over its sessions. It SHALL say which host reports from which source and which one gives a cost per response, that the conductor prints a roll-up when it settles a task, what is not counted, and whether `agent-stats` shows usage yet.

#### Scenario: Reading the subagent share
- **WHEN** an agent asks how much of a session its subagents used
- **THEN** the reference says to divide the tokens of the records whose `agent.id` is not `main` by those of all records of that `session.id`

#### Scenario: Missing cost
- **WHEN** an agent asks why a Claude Code record has no cost
- **THEN** the reference says that Claude Code logs its cost per session and not per response, and that the conductor's roll-up reads it
