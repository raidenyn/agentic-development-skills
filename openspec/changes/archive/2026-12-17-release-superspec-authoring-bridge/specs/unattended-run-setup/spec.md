## ADDED Requirements

### Requirement: Lifecycle action in this repository's config
This repository's `openspec/config.yaml` SHALL register the lifecycle action `superspec-apply-completed`, whose
instructions name `openspec/schemas/superspec/entrypoints/apply-completed.md`, on a `change.apply.completed` trigger
with mode `auto`.

#### Scenario: Action listed
- **WHEN** `openspec lifecycle actions --at change.apply.completed --json` runs in this repository
- **THEN** it exits 0 and lists `superspec-apply-completed` with mode `auto`

## MODIFIED Requirements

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
