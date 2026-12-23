# rule-outcome-events Specification

## Purpose

Which outcomes of hook-delivered rules the rule engine reports as `harness.rule` records, with which fields, and what those records never carry.

## Requirements

### Requirement: One record per rule that acted
For each hook event, the rule engine SHALL report one `harness.rule` record for each rule that acted on it, and none for a rule that did not. A rule acts when its text is delivered at a skill or after a command, when its gate denies a command, when a retry confirms its deny-once gate, when the proofs its gate requires hold for a matching command, when it denies an edit of a protected path, or when a turn end is blocked with its text.

#### Scenario: Two rules delivered by one event
- **WHEN** a skill call delivers the texts of two rules
- **THEN** two records are reported, one per rule

#### Scenario: Nothing matched
- **WHEN** a shell command matches no rule
- **THEN** no record is reported

#### Scenario: Already delivered
- **WHEN** a command matches the deny-once gate of a rule already delivered in this context
- **THEN** no record is reported for that rule

#### Scenario: Left out by the cap
- **WHEN** a rule's text does not fit the 9000-byte cap and is left out of a delivery
- **THEN** no record is reported for that rule

#### Scenario: Left out of a stop block
- **WHEN** a turn end is blocked and the cap leaves out the text of one of the rules that list the stop
- **THEN** a record is reported for each rule whose text is in the block, and none for the one left out

### Requirement: Moment and outcome
Each record SHALL carry `rule`, the rule file's name without `.md`, and a `moment` and an `outcome` from these pairs: `skill` or `command` with `delivered`; `gate` (a gate without `requires`) with `denied` or `passed`; `proof` (a gate with `requires`) with `denied` or `passed`; `protect` with `denied`; `stop` with `blocked`. When one event matched a rule by a skill and by a command, `moment` SHALL be `skill`.

#### Scenario: Deny-once gate and its retry
- **WHEN** a gated command is denied once and its retry passes
- **THEN** the first event reports `gate` with `denied` and the second `gate` with `passed`

#### Scenario: Proof fails, then holds
- **WHEN** a command whose rule requires a proof is run twice while the proof fails and once after it holds
- **THEN** the events report `proof` with `denied`, `denied` and `passed`

#### Scenario: Protected path
- **WHEN** an edit call touches a path two rules protect
- **THEN** one record per rule reports `protect` with `denied`

#### Scenario: Turn end blocked by two stops of one rule
- **WHEN** two stop predicates that one rule lists block the same turn end
- **THEN** one record reports `stop` with `blocked` for that rule

#### Scenario: Slash prompt
- **WHEN** a `/<skill>` prompt delivers a rule
- **THEN** the record reports `skill` with `delivered`

### Requirement: Proof denial under a lost lock is reported
When a proof fails and the ledger lock cannot be won, the denial SHALL be reported as `proof` with `denied`, once.

#### Scenario: Lock held elsewhere
- **WHEN** another dispatch holds the ledger lock past the wait and a push whose proof fails is about to run
- **THEN** the push is denied and exactly one record is reported for the rule

### Requirement: Identity and time of a record
A record SHALL carry the session id, agent id and host of the hook call. Its time SHALL be the host's event time when that is finite and positive, else the receipt time when that is, else the time the record is built.

#### Scenario: Subagent
- **WHEN** a rule denies a subagent's command
- **THEN** the record's `agent.id` is the subagent's id

### Requirement: Nothing about the work is sent
A record SHALL NOT hold the command, a file path, the rule's text, a pattern, a proof's name or a proof's failure text.

#### Scenario: Denied edit
- **WHEN** an edit of a protected file is denied
- **THEN** the record's own fields are exactly `rule`, `moment` and `outcome`

### Requirement: Reporting never changes the engine's answer
The engine SHALL hand its records to the runtime once per event, after the answer is decided. A missing or failing report function SHALL change neither the answer nor what the engine records. An event that expired or whose handling failed SHALL report nothing for an answer it did not give.

#### Scenario: Report throws
- **WHEN** the runtime's report function throws while a gate denies
- **THEN** the command is denied with the same text as without reporting

#### Scenario: Aborted event
- **WHEN** a gated command's event is aborted before the decision is recorded
- **THEN** no record is reported for the deny-once rule
