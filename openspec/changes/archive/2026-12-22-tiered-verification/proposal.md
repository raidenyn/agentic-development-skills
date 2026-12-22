## Why

The shared gate hands a repository the branch diff again when only B changed after A passed.
This repository avoids some repeated work with its own scripts. Every adopting repository should
get incremental verification, a predictable fast check and a stronger pre-PR check.

## What Changes

- Add opt-in `gates` alongside support for existing single-command configurations. Run independent
  checks concurrently and honor explicit dependencies.
- Provide one CLI with a fast default for logical steps and cumulative task-end for PRs.
- Supply both branch and per-command pending lists. Retain independent successes and require
  current local evidence for PR creation. Keep language-specific test selection in the repository.
- Teach onboarding to configure both levels, measure budgets and verify the PR head.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `verify-gate-triggers`: scope single-command behavior and specify tiered scheduling, triggers, command records, proofs and retry accounting.
- `verify-run-events`: define aggregate reporting and discarded attempts in tiered mode using existing fields.
- `harness-setup-skill`: document the wrapper, related-test selection, timing and local PR checks.

## Impact

Changes verify-gate source, CLI, handler, tests and daily guidance, plus onboarding references and
tests. Adds no dependencies or wire fields. No automatic migration, CI replacement, installed
harness edits or changes to this repository's current verification command.
