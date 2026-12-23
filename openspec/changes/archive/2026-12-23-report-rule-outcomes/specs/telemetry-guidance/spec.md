## ADDED Requirements

### Requirement: The skill defines the rule metrics
The skill's metrics reference SHALL define, apart from the seven metrics, what the `harness.rule` records show: attempts caught (`denied` at `protect` and `proof`, with `denied / (denied + passed)` as the rate for `proof`), repeated denials of one rule in one session and agent, and reach (`delivered`, and `denied` at `gate`). It SHALL say how to read them per pull request (the session's latest branch) and per harness version.

#### Scenario: Reading a pull request
- **WHEN** an agent asks which rules stepped in while a pull request was made
- **THEN** the reference says to take the records of the sessions whose latest branch is the pull request's

### Requirement: The skill states the limits of the rule metrics
The metrics reference SHALL say that a `gate` denial is no sign of a broken rule, that a delivery does not show the rule was followed, that a proof that timed out or is not registered also counts as denied, and that omissions and writes the engine does not see are not counted. It SHALL say whether `agent-stats` shows the metrics yet.

#### Scenario: Reading a gate denial
- **WHEN** an agent asks whether 20 `denied` records of a commit rule mean 20 broken commits
- **THEN** the reference says that a `gate` denial comes at the first match whatever the command holds, so they do not

#### Scenario: Receiver without the event
- **WHEN** the reference is read before `agent-stats` stores `harness.rule`
- **THEN** it says no `agent-stats` section shows these metrics yet and names the issue that adds it

### Requirement: The skill states when no record is sent
The event reference SHALL state every case in which no record is sent: each `notSent` rule of `contract.json` (among them no usable endpoint, a subagent or post-compaction session start, the send budget used up, a skipped, contended or untimed run, an aborted run, a report deadline already passed, a rule that did not act), and a run started by hand.

#### Scenario: A rule that did not act
- **WHEN** an agent asks why a command that matches no rule left no `harness.rule` record
- **THEN** the reference says a rule that did not act sends nothing

## MODIFIED Requirements

### Requirement: The skill names the events as the contract has them
The skill's event reference SHALL list all three events, `harness.versions`, `harness.verify_run` and `harness.rule`, and for each every attribute with its type, its presence and its fixed values (or `free` where the contract has no fixed set), the values that are never sent, and every phase name of the Verify phase report, exactly as `contracts/harness-events/contract.json` has them. It SHALL state that `contract.json` is authoritative.

#### Scenario: In step with the contract
- **WHEN** the skill's unit test compares the event reference with `contract.json`
- **THEN** every event name, attribute, type, presence, fixed value, never-sent value and phase name agrees

#### Scenario: A field removed from the skill
- **WHEN** the comparison runs on a copy of the event reference with the `trigger` row removed
- **THEN** it reports `trigger` of `harness.verify_run` as missing and the test fails on such a difference

#### Scenario: A name the contract does not have
- **WHEN** the comparison runs on a copy of the event reference with an extra attribute row or an extra phase name
- **THEN** it reports the extra name
