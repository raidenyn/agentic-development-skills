## MODIFIED Requirements

### Requirement: Agents are told the duty
A hooked rule SHALL tell an agent that changing the contract, its examples or its tests requires telling
the user what it may break for stored data and agent-stats before acknowledging (in a conductor run,
writing it as the Unattended acknowledgement requirement says), and that a non-additive change needs a
raised `event.version`.

#### Scenario: Rule delivered before acknowledge

- **WHEN** an agent in a session where the rule was not yet delivered first tries to run `node scripts/harness-contract.mts acknowledge`
- **THEN** the rule engine's gate denies that call with the rule's text, and a retry runs
