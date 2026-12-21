## MODIFIED Requirements

### Requirement: Decision policy with the conductor part
This repository's `openspec/decision-policy.md` SHALL hold the conductor preamble and every "In a conductor run" row of the `superspec-setup` skill's `references/decision-policy.md`, worded as there, and every row it held before. "No row fits" SHALL stay the last row.

#### Scenario: Conductor rows present
- **WHEN** the policy is compared with the `superspec-setup` template
- **THEN** every template line is in the policy, and the only extra lines are rows of this repository's own

#### Scenario: Earlier rows kept
- **WHEN** the policy is compared with its version before this change
- **THEN** no earlier row is removed or reworded

### Requirement: Decision policy with the unavailable reviewer row
This repository's `openspec/decision-policy.md` SHALL hold the unavailable-reviewer row of
the `superspec-setup` skill's `references/decision-policy.md`, worded as there and in the same place: after the
procedural-question row and before the first "In a conductor run" row. "No row fits" SHALL stay the last row.

#### Scenario: Row present and placed
- **WHEN** the policy is compared with the `superspec-setup` template
- **THEN** the unavailable-reviewer row is in both, worded the same, between the procedural-question row and the first "In a conductor run" row

