## MODIFIED Requirements

### Requirement: Stop rules in this repository
This repository's `.agents/harness.json` SHALL switch on `superspec-finalize-pending` and `conductor-phase-open`. The rules at the finalize stop SHALL be `repo-superspec-finalize.md`, which only points to `openspec instructions apply` and, for when every task is ticked and the CLI omits the block, to the top-level `apply:` instruction in `openspec/schemas/superspec/schema.yaml`, and `superspec-reminder.md`, installed by `superspec-setup`. The rule at the conductor stop SHALL be `repo-conductor-run.md`. No rule file SHALL restate a Superspec step.

#### Scenario: Stop in this repository
- **WHEN** an agent in this repository invoked `openspec-apply-change`, ran `openspec status --change <name>`, wrote that change's `apply.md` and ends its turn with no `finalize.md`
- **THEN** the turn end is blocked once with the stop line, then the texts of `repo-superspec-finalize.md` and `superspec-reminder.md` in name order

#### Scenario: Conductor run in this repository
- **WHEN** an agent's checkout of this repository has a run mark with `phase` `implement` and `handoff` `null`, no change needs finalize, and the main agent ends its turn with no background work
- **THEN** the turn end is blocked once with the conductor line, a blank line and the text of `repo-conductor-run.md`

#### Scenario: Hand session in this repository
- **WHEN** an agent in a checkout of this repository with no `<git dir>/agent-harness/conductor-run.json` ends its turn and no change needs finalize
- **THEN** the turn end is not blocked and no run stop record is written
