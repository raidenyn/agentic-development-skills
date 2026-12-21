## MODIFIED Requirements

### Requirement: Findings, fixes and proposals

The record SHALL list every finding with its evidence and sort it into a fix made in the `superspec-setup` skill here, a proposed task for `raidenyn/superspec`, or no action. Each fix SHALL keep the skill's checks passing, and no fork fix SHALL be made in this change.

#### Scenario: Each finding is placed

- **WHEN** a reader opens the findings section of `run/record.md`
- **THEN** every finding names its step and evidence, and each one has a fix in this change, a proposed task in the PR report, or a reason for no action

#### Scenario: Setup fixes are covered

- **WHEN** a finding changes the `superspec-setup` skill
- **THEN** the change either extends `modules/onboarding/tests/integration/` or records why the fix needs a manual run, and the standard checks pass

