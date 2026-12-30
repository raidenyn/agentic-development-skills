## Why

A test can change until it contradicts the OpenSpec scenario it was written for, and nothing asks about the scenario. arXiv 2612.40537 measured this in 257 OpenSpec repositories: in Python and TypeScript a later test edit contradicts the scenario in about 10% of the linked pairs, and 70% of those scenarios stayed unchanged. In this repository 28 of the 214 linked tests changed in the last 60 test commits left their scenario as it was. The specs are the source of truth only while they move with the tests.

## What Changes

- `superspec-guards` gets an opt-in reminder. When a test that names an OpenSpec scenario changes and the scenario does not, a notice after the edit names both, and one turn end is blocked for each such scenario. The agent updates the scenario, asks the owner which one holds, or says why the scenario still holds.
- `superspec-guards` ships the rule `superspec-scenario` and offers the stop `superspec-scenario-unchanged`. The block is counted by the existing `harness.rule` event.
- `node .agents/harness/superspec-guards/cli.mjs scenarios [--base REF]` lists such scenarios for the whole branch.
- `task-run` checks the scenarios of changed tests before the pull request and before a push that changes a test; a scenario that stays is listed with the reason.

Non-breaking: without the rule and the stop in the settings, no hook behaves differently.

## Capabilities

### New Capabilities

- `scenario-update-reminder`: how a test names a scenario, what counts as a changed test and an updated scenario, the notice, the stop, the rule and the list command.

### Modified Capabilities

- `openspec-stop-reminder`: the tool ships two rules, not one.
- `hooked-rules-delivery`: what the shipped rule `superspec-scenario` needs.
- `task-run-thread`: the scenarios of changed tests are settled before the pull request.

## Impact

- Code: `modules/superspec-guards/` (tool, rule, manifest, skill and a new reference), `modules/execution/skills/task-run/SKILL.md`.
- Docs: `harness-setup`'s superspec-guards reference, `harness-audit`'s module table, `README.md`.
- Tests: the shipped-rules test, the migration test of the old single tool.
- Contracts, dependencies, the rule engine: none changed.
