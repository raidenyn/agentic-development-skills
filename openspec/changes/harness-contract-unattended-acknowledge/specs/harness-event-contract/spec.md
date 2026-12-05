## MODIFIED Requirements

### Requirement: The guard runs in the standard checks

The check SHALL run in `pnpm run check`, in PR CI, and in every full run of `node scripts/verify.mts`
(turn end or ticked task, and so before a push, which needs a passing verify run) whose changed paths
select it. An edit run of `node scripts/verify.mts` SHALL NOT run the check; an edit of a file under
`contracts/harness-events/` SHALL still run `src/shared/lib/harness-contract.test.mts`.

#### Scenario: Contract file edited

- **WHEN** the verify command runs for an edit of `contracts/harness-events/contract.json`
- **THEN** its planned checks include `src/shared/lib/harness-contract.test.mts` and do not include
  `node scripts/harness-contract.mts check`

#### Scenario: Guard or contract test edited

- **WHEN** the verify command runs for an edit of `scripts/harness-contract.mts` or
  `tests/integrations/verify-gate/contract.test.mts`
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
- **THEN** the hooked-rules gate denies that call with the rule's text, and a retry runs

## ADDED Requirements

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
