# unattended-run-setup Specification

## Purpose

This repository's readiness for unattended conductor runs: its Superspec copy follows the fork, its specs pass strict validation, and its decision policy holds the conductor rows.

## Requirements

### Requirement: Superspec copy at the fork's main
This repository's `openspec/schemas/superspec/` SHALL be the fork `raidenyn/superspec` at a `main` commit that has the review step, plus the local additions its update report lists. It SHALL change only through `superspec-setup` update mode. Its `.superspec-source.yaml` stamp SHALL name the fork commit of the newest report in `openspec/superspec-updates/`.

#### Scenario: Updated copy has the review step
- **WHEN** `openspec/schemas/superspec/schema.yaml` is read after the update
- **THEN** it has the fork's "Separate review:" instructions and its head review in finalize

#### Scenario: Stamp names the installed commit
- **WHEN** `openspec/schemas/superspec/.superspec-source.yaml` is read after the update
- **THEN** its `commit` is the fork commit that the newest report in `openspec/superspec-updates/` names

### Requirement: Specs pass strict validation
Every spec in `openspec/specs/` and every active change SHALL pass `openspec validate --all --strict`. A requirement split to meet the length limit SHALL keep every SHALL statement and its scenarios and change no behaviour. Every spec SHALL have a real Purpose.

#### Scenario: Strict run passes
- **WHEN** `openspec validate --all --strict` runs
- **THEN** it reports no failed item

#### Scenario: Split keeps meaning
- **WHEN** a split requirement's parts are read together
- **THEN** they hold every normative sentence and scenario of the original, and any new scenario only restates one of their own SHALL sentences

### Requirement: Decision policy with the conductor part
This repository's `openspec/decision-policy.md` SHALL hold the conductor preamble and every "In a conductor run" row of `skills/superspec-setup/references/decision-policy.md`, worded as there, and every row it held before. "No row fits" SHALL stay the last row.

#### Scenario: Conductor rows present
- **WHEN** the policy is compared with the `superspec-setup` template
- **THEN** every template line is in the policy, and the only extra lines are rows of this repository's own

#### Scenario: Earlier rows kept
- **WHEN** the policy is compared with its version before this change
- **THEN** no earlier row is removed or reworded
