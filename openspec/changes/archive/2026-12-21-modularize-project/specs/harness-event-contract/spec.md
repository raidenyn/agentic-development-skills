## MODIFIED Requirements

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

