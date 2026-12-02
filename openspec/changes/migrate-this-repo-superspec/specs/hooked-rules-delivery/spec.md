## MODIFIED Requirements

### Requirement: This repository delivers hooked rules
This repository SHALL have hooked-rules installed with at least one rule delivered at a skill, one after a command, one before a gated command, one at a stop, and `repo-push-verified.md`, which gates the `git push` subcommand, anchored per command segment, with `requires: ["verify-pass"]` and exempts the `--dry-run` and `-n` options as whole words after `push`. The rules at the stop SHALL be `repo-superspec-finalize.md`, which only points to `openspec instructions apply`, and the Superspec reminder `superspec-reminder.md`, installed by `superspec-setup`; no rule file SHALL restate a Superspec step. Its `.agents/harness.json` SHALL switch on `superspec-finalize-pending`. It SHALL have a generated pointer block in `AGENTS.md`. CI and `scripts/verify.mts` SHALL run `check` and `pointers --check`.

#### Scenario: Gate in this repository
- **WHEN** an agent in this repository runs `git commit` in a context where `repo-commit-types.md` was not delivered
- **THEN** the commit is denied once with that rule's text, on Claude Code and on OpenCode

#### Scenario: Stop in this repository
- **WHEN** an agent in this repository invoked `openspec-apply-change`, ran `openspec status --change <name>`, wrote that change's `apply.md` and ends its turn with no `finalize.md`
- **THEN** the turn end is blocked once with the stop line, then the texts of `repo-superspec-finalize.md` and `superspec-reminder.md` in name order

#### Scenario: Push before a passing verify
- **WHEN** an agent in this repository edits a file after the last full verify pass and runs `git push`
- **THEN** the push is denied with the rule's text and the `verify-pass` failure text, on Claude Code and on OpenCode, until a full verify run passes

#### Scenario: Push mentioned but not run
- **WHEN** an agent runs `git commit -m "gate push"` or `git stash push -m x` on a tree that changed since the last pass
- **THEN** the push rule does not apply and its proof is not resolved

#### Scenario: Dry-run flag only after push
- **WHEN** an agent runs `nice -n 10 git push` on a tree that changed since the last pass
- **THEN** the push is denied, because `-n` before `git` is not the dry-run flag
