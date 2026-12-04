## ADDED Requirements

### Requirement: Decision policy with the unavailable reviewer row
This repository's `openspec/decision-policy.md` SHALL hold the unavailable-reviewer row of
`skills/superspec-setup/references/decision-policy.md`, worded as there and in the same place: after the
procedural-question row and before the first "In a conductor run" row. "No row fits" SHALL stay the last row.

#### Scenario: Row present and placed
- **WHEN** the policy is compared with the `superspec-setup` template
- **THEN** the unavailable-reviewer row is in both, worded the same, between the procedural-question row and the first "In a conductor run" row

## MODIFIED Requirements

### Requirement: Superspec copy at the fork's main
This repository's `openspec/schemas/superspec/` SHALL be the fork `raidenyn/superspec` at a `main` commit that has the Review rule in `rules/review.md` and the rule for a reviewer whose model cannot run, plus the local additions its update report lists. It SHALL change only through `superspec-setup` update mode. Its `.superspec-source.yaml` stamp SHALL name the fork commit of the newest report in `openspec/superspec-updates/`.

#### Scenario: Updated copy has the review step
- **WHEN** `openspec/schemas/superspec/rules/review.md` and `schema.yaml` are read after the update
- **THEN** `rules/review.md` has the fork's Review rule and Review guard, and `schema.yaml`'s finalize step names the head review

#### Scenario: Updated copy has the unavailable-reviewer rule
- **WHEN** `openspec/schemas/superspec/rules/review.md` is read after the update
- **THEN** its Review rule says a failed round is retried once and then the review runs on the session's own model, the writable fix gets the same retry, fallback and stop, and the schema folder contains no "decide by the policy"

#### Scenario: Stamp names the installed commit
- **WHEN** `openspec/schemas/superspec/.superspec-source.yaml` is read after the update
- **THEN** its `commit` is the fork commit that the newest report in `openspec/superspec-updates/` names
