# unattended-run-setup Specification

## Purpose

This repository's readiness for unattended conductor runs: its Superspec copy follows the fork, its specs pass strict validation, and its decision policy holds the conductor rows.

## Requirements

### Requirement: Superspec copy at the fork's main
This repository's `openspec/schemas/superspec/` SHALL be the fork `raidenyn/superspec` at a `main` commit that has the review decisions in the stable entry points (`entrypoints/reviewer-selection.md`, `entrypoints/head-review.md`, `entrypoints/breakdown-review.md`) and the procedures and rules they link when present, else `rules/review.md`, including the rule for a reviewer whose model cannot run, plus the local additions its update report lists. It SHALL change only through `superspec-setup` update mode. Its `.superspec-source.yaml` stamp SHALL name the fork commit of the newest report in `openspec/superspec-updates/`.

#### Scenario: Updated copy has the review step
- **WHEN** `openspec/schemas/superspec/entrypoints/reviewer-selection.md`, `entrypoints/head-review.md`, `entrypoints/breakdown-review.md` and the procedures and rules they link (when present, else `rules/review.md`) and `schema.yaml` are read after the update
- **THEN** the entry points and the procedures and rules they link have the fork's Review rule, `schema.yaml`'s plan and apply instructions link the fork's Review guard, and `schema.yaml`'s finalize step, through the ship resume procedure it links, names the head review

#### Scenario: Updated copy has the unavailable-reviewer rule
- **WHEN** the review entry points and the procedures and rules they link (when present, else `rules/review.md`) are read after the update
- **THEN** the review rule says a failed round is retried once and then the review runs on the session's own model, the writable fix gets the same retry, fallback and stop, and the schema folder contains no "decide by the policy"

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

### Requirement: Lifecycle action in this repository's config
This repository's `openspec/config.yaml` SHALL register the lifecycle action `superspec-apply-completed`, whose
instructions name `openspec/schemas/superspec/entrypoints/apply-completed.md`, on a `change.apply.completed` trigger
with mode `auto`.

#### Scenario: Action listed
- **WHEN** `openspec lifecycle actions --at change.apply.completed --json` runs in this repository
- **THEN** it exits 0 and lists `superspec-apply-completed` with mode `auto`
