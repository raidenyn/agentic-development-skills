## MODIFIED Requirements

### Requirement: Decision policy with the conductor part
This repository's `openspec/decision-policy.md` SHALL hold every line of the `superspec-setup` skill's `references/decision-policy.md`, and the conductor preamble and every row of the `project-conductor` skill's `references/decision-policy-rows.md`, worded as there. "No row fits" SHALL stay the last row.

#### Scenario: Conductor rows present
- **WHEN** the policy is compared with the template and the conductor's rows
- **THEN** every line of both is in the policy, and the only extra lines are rows of this repository's own

#### Scenario: Earlier rows kept
- **WHEN** the policy is compared with its version before this change
- **THEN** no earlier row is removed, and only the rows on a breakdown's owner points and on an unasked publish are reworded

### Requirement: Decision policy with the unavailable reviewer row
This repository's `openspec/decision-policy.md` SHALL hold the unavailable-reviewer row of
the `superspec-setup` skill's `references/decision-policy.md`, worded as there: right after the
procedural-question row and before the first "In a conductor run" row. "No row fits" SHALL stay the last row.

#### Scenario: Row present and placed
- **WHEN** the policy is compared with the `superspec-setup` template
- **THEN** the unavailable-reviewer row is in both, worded the same, between the procedural-question row and the first "In a conductor run" row
