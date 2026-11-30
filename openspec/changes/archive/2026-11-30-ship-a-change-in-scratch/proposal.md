## Why

The RFC's M1 promises that a repository onboarded with `superspec-setup` carries one change from
brainstorm's end to a merged pull request with no owner question except the one the decision policy
says to ask. The riskiest assumption, Instruction reach, is only checked by a real run: the schema's
instructions must beat the step skills' own questions, through archive's confirmations and the ship
flow. Until a fresh session does that on a fresh repository, the milestone has no proof and the
installer has never been used end to end.

## What Changes

- **A recorded end-to-end run.** A new public scratch repository under `raidenyn-shadow`
  (`superspec-ship-proof`) is created and configured: auto-merge allowed, one required check,
  `raidenyn` invited with write access, and the agent harness with the hook runtime and hooked rules.
  `superspec-setup` onboards it from this repository's `main` checkout.
- **The ship flow proved.** A separate, fresh T3 thread, in its own worktree of the scratch repository
  and knowing only the change's brief, runs a `banner` change from brainstorm's end: one planted
  dependency "ask" reaches the owner, the first push fails the required check and is fixed, a draft PR
  gets the owner's write-access comment and addresses it, finalize answers archive's confirmations from
  the schema, requests review, arms auto-merge and merges.
- **The record.** This change commits the run's links, transcript excerpts, check history, PR timeline
  and the installed files at the merge commit, with the findings.
- **Fixes the run shows.** Corrections to `skills/superspec-setup/` that the run shows are needed,
  each tied to evidence in the record. A fix in the fork's schema is reported as a proposed task for
  `raidenyn/superspec` instead, because a merge there ships at once.

## Capabilities

### New Capabilities
- `superspec-ship-proof`: the recorded proof that an onboarded repository ships one change through the
  v6 ship flow, and the committed record that lets the run be reviewed and repeated.

### Modified Capabilities
- `superspec-onboarding`: corrections to the onboard procedure that the recorded run shows are needed
  (if any change its specified behavior).

## Impact

- This repository: `openspec/changes/ship-a-change-in-scratch/` gains the run record; `skills/superspec-setup/`
  gains only the fixes the run proves; `openspec/specs/` gains the new capability and, if a fix changes
  behavior, a delta for `superspec-onboarding`.
- GitHub: one new public repository under `raidenyn-shadow`, kept as evidence, with one PR merged by
  auto-merge.
- No shipped tool, dependency or machine-wide config changes in this repository. No owner repository is
  migrated. The scratch repository is not a template and nothing depends on it.

## Design constraints

- **RFC:** [Own the Superspec schema in a fork](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md) · **Milestone:** M1 Onboard and ship
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/88
- **Decisions this task implements:** Ship flow; Question boundary; One schema, every session; Single source ([Decisions to approve](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md#decisions-to-approve))
- **Contracts:** Schema source (frozen), Ship flow (provisional), Single source (provisional): consumed, complete shape checked
- **Conditions:** none
- **Rule:** Follow the frozen contracts and agreed decisions as written. If one turns out wrong, stop and propose a follow-up RFC. Do not diverge in this change's own design.
