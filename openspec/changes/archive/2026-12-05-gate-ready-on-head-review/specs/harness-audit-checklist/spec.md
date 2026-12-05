## ADDED Requirements

### Requirement: Review covers the merged head item
The checklist SHALL have an item `C16. Review covers the merged head` in section C, after C15 and before D1. Its `What` SHALL be that a review records the commit it covered and nothing merges a later commit without a new review, except commits that touch only OpenSpec change folders and clean merges of the base branch, enforced when an agent marks a PR ready or arms auto-merge, and in CI. It SHALL apply where agents open and merge PRs after a review step, at priority P1.

#### Scenario: Walk order
- **WHEN** the Procedure's instruction to walk every item from A1 to I7 is followed
- **THEN** C16 is visited after C15 and before D1

#### Scenario: IDs unchanged
- **WHEN** the item headings before and after this change are compared
- **THEN** every earlier ID, title and base priority is present and unchanged

### Requirement: Review covers the merged head item: detection
Its `Detect` SHALL check for an agent-side hook that denies ready and merge commands while the review record does not cover the PR head, a CI job doing the same check, and whether the forge requires that job.

#### Scenario: Required job missing
- **WHEN** an audit finds the gate and the CI job, and the forge does not require the job
- **THEN** C16 is marked `Partial` and the TODO is step 3 only

### Requirement: Review covers the merged head item: steps to add
Its `Add` SHALL produce one task with the missing steps out of three: the agent-side gate (the `head-review` proof of the `agent-harness-hooked-rules` skill where that handler is installed, else a hook with the same check); a CI job that runs the check from the base commit; making that job a required status check. It SHALL name no concrete tool.

#### Scenario: Gate present, CI missing
- **WHEN** an audit finds the agent-side gate and no CI job for it
- **THEN** C16 is marked `Partial` and the TODO has steps 2 and 3 only

#### Scenario: Nothing present
- **WHEN** an audit of a repository where agents merge reviewed PRs finds none of the three
- **THEN** C16 is marked `Missing` and its TODO has the three steps in order
