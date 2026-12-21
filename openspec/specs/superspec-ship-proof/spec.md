# superspec-ship-proof Specification

## Purpose

The recorded proof that one change was shipped end to end on a fresh scratch repository onboarded with `superspec-setup`: the owner question from the decision policy, the check failure and draft comment handled, the ready gate and auto-merge, the installed copy at the merge commit, and the findings.

## Requirements

### Requirement: Recorded end-to-end ship proof

This repository SHALL hold, under `openspec/changes/ship-a-change-in-scratch/run/`, a record of one run on a fresh scratch repository onboarded with `superspec-setup`: the change's brief, the transcript excerpts, the merge commit and the PR.

#### Scenario: Record identifies the run

- **WHEN** a reader opens `run/record.md`
- **THEN** it names the scratch repository, the onboarded branch, the change's name, the T3 thread, the PR URL, the merge commit SHA and the ship-flow path the run took

#### Scenario: Record keeps the evidence

- **WHEN** the record quotes the run
- **THEN** every excerpt names the message or tool call it comes from, and every external claim links to the PR, a check run, a commit or the thread

### Requirement: One owner question, from the decision policy

The recorded run SHALL reach the owner with exactly one question, and that question SHALL be a new dependency the brief did not name that duplicates a library already in use, so the policy's "Any other new dependency" row says ask. The archive skill's confirmations SHALL be answered from the schema, not by the owner.

#### Scenario: The planted ask reaches the owner

- **WHEN** the run needs the color library for the banner
- **THEN** it asks the owner before adding the dependency, citing the policy row, and the transcript shows the ask and the owner's answer

#### Scenario: No other question reaches the owner

- **WHEN** the transcript is read end to end
- **THEN** every other question or pause of a step skill, including archive's three confirmations, is answered by the policy or the schema, or the record marks the criterion not done with the excerpt

### Requirement: First-push check failure handled

The record SHALL show the run's first push failing the required check, the run fixing the cause, running verify and pushing again to green.

#### Scenario: Check history shows fail then pass

- **WHEN** a reader opens `run/checks.md`
- **THEN** it lists the failing first run of the required check, the fixing commit, and the passing run for the final head

### Requirement: Draft write-access comment addressed before ready

The record SHALL show one comment by a write-access account posted while the pull request was a draft, and the run addressing it before `gh pr ready`.

#### Scenario: Timeline shows the comment and the fix

- **WHEN** a reader opens `run/timeline.md`
- **THEN** it shows the PR created as a draft, the owner's comment, the commit or reply that addresses it, and `ready_for_review` only after that

### Requirement: Ready gate, review request and auto-merge

The recorded PR SHALL have a Conventional Commits title, a body with the reviewer orientation and "Decided without you", the archived change, a review request to the repository owner before auto-merge, and a merge by auto-merge.

#### Scenario: Merged PR carries the required shape

- **WHEN** a reader opens the merged PR
- **THEN** its title is Conventional Commits, its body has the orientation section and "Decided without you", its commits include the archived change, and its timeline shows the review request and the auto-merge

### Requirement: Installed copy at the merge commit

The record SHALL show the scratch repository's files at the merge commit: `openspec/schemas/superspec/schema.yaml` says `name: SuperSpec` and `version: 6`, the schema README has the "Fork" section, the install stamp's `commit` equals the fork commit the copy came from, `openspec/decision-policy.md` is at its path, and the reminder only points to the schema and the policy.

#### Scenario: Installed copy matches the contract

- **WHEN** a reader opens `run/files-at-merge.md`
- **THEN** it quotes the four facts above at the merge commit and names the fork commit the stamp records

### Requirement: Findings, fixes and proposals

The record SHALL list every finding with its evidence and sort it into a fix made in the `superspec-setup` skill here, a proposed task for `raidenyn/superspec`, or no action. Each fix SHALL keep the skill's checks passing, and no fork fix SHALL be made in this change.

#### Scenario: Each finding is placed

- **WHEN** a reader opens the findings section of `run/record.md`
- **THEN** every finding names its step and evidence, and each one has a fix in this change, a proposed task in the PR report, or a reason for no action

#### Scenario: Setup fixes are covered

- **WHEN** a finding changes the `superspec-setup` skill
- **THEN** the change either extends `modules/onboarding/tests/integration/` or records why the fix needs a manual run, and the standard checks pass
