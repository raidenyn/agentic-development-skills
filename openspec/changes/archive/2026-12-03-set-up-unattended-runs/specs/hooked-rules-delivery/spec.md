## REMOVED Requirements

### Requirement: This repository delivers hooked rules
**Reason**: Its text was over the 500-character strict limit, and it now covers the conductor stop too. It is split into four requirements that each state one behaviour.
**Migration**: Every statement and scenario moves to "Hooked rules installed in this repository", "Push rule in this repository", "Stop rules in this repository" and "Conductor rule text".

## ADDED Requirements

### Requirement: Hooked rules installed in this repository
This repository SHALL have hooked-rules installed with at least one rule delivered at a skill, one after a command, one before a gated command and one at a stop. It SHALL have a generated pointer block in `AGENTS.md`. CI and `scripts/verify.mts` SHALL run `check` and `pointers --check`.

#### Scenario: Gate in this repository
- **WHEN** an agent in this repository runs `git commit` in a context where `repo-commit-types.md` was not delivered
- **THEN** the commit is denied once with that rule's text, on Claude Code and on OpenCode

#### Scenario: Install check
- **WHEN** `node .agents/harness/hooked-rules/cli.mjs check` and `pointers --check` run in this repository
- **THEN** both pass


### Requirement: Push rule in this repository
This repository SHALL install `repo-push-verified.md`. It SHALL gate the `git push` subcommand, anchored per command segment, with `requires: ["verify-pass"]`, and SHALL exempt the `--dry-run` and `-n` options as whole words after `push`.

#### Scenario: Push before a passing verify
- **WHEN** an agent in this repository edits a file after the last full verify pass and runs `git push`
- **THEN** the push is denied with the rule's text and the `verify-pass` failure text, on Claude Code and on OpenCode, until a full verify run passes

#### Scenario: Push mentioned but not run
- **WHEN** an agent runs `git commit -m "gate push"` or `git stash push -m x` on a tree that changed since the last pass
- **THEN** the push rule does not apply and its proof is not resolved

#### Scenario: Dry-run flag only after push
- **WHEN** an agent runs `nice -n 10 git push` on a tree that changed since the last pass
- **THEN** the push is denied, because `-n` before `git` is not the dry-run flag

### Requirement: Stop rules in this repository
This repository's `.agents/harness.json` SHALL switch on `superspec-finalize-pending` and `conductor-phase-open`. The rules at the finalize stop SHALL be `repo-superspec-finalize.md`, which only points to `openspec instructions apply`, and `superspec-reminder.md`, installed by `superspec-setup`. The rule at the conductor stop SHALL be `repo-conductor-run.md`. No rule file SHALL restate a Superspec step.

#### Scenario: Stop in this repository
- **WHEN** an agent in this repository invoked `openspec-apply-change`, ran `openspec status --change <name>`, wrote that change's `apply.md` and ends its turn with no `finalize.md`
- **THEN** the turn end is blocked once with the stop line, then the texts of `repo-superspec-finalize.md` and `superspec-reminder.md` in name order

#### Scenario: Conductor run in this repository
- **WHEN** an agent's checkout of this repository has a run mark with `phase` `implement` and `handoff` `null`, no change needs finalize, and the main agent ends its turn with no background work
- **THEN** the turn end is blocked once with the conductor line, a blank line and the text of `repo-conductor-run.md`

#### Scenario: Hand session in this repository
- **WHEN** an agent in a checkout of this repository with no `<git dir>/agent-harness/conductor-run.json` ends its turn and no change needs finalize
- **THEN** the turn end is not blocked and no run stop record is written

### Requirement: Conductor rule text
`repo-conductor-run.md` SHALL list only `stops: ["conductor-phase-open"]`, with no `skills` or other trigger. Its text SHALL tell the agent to finish the phase by the schema or to record the hand-off in the run mark as `task-run` says, and SHALL restate no Superspec step.

#### Scenario: Stop-only delivery
- **WHEN** an agent in this repository invokes any skill or runs any command
- **THEN** `repo-conductor-run.md` is not delivered; it arrives only in a conductor stop block
