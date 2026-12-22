## ADDED Requirements

### Requirement: Setup offer after the report
The `harness-audit` skill's Procedure SHALL end with a step after the report that offers setup. The step SHALL list the setup targets that cover at least one TODO of the report, each with the IDs of those TODOs, and SHALL ask the user which to set up. It SHALL hand the picked targets to the skill that sets each one up: `harness-setup` first, in that skill's install order, then `superspec-setup`. The audit itself SHALL install nothing and change no file. A picked target SHALL neither change nor replace the variants a TODO offers. The step SHALL offer nothing before the user has the report.

#### Scenario: A covered TODO
- **WHEN** the report has a TODO for C1 and one for B1
- **THEN** the step offers `verify-gate`, naming C1, and Superspec, naming B1, and asks which to set up

#### Scenario: The user picks both
- **WHEN** the user picks `verify-gate` and Superspec
- **THEN** the agent goes on with `harness-setup` for `verify-gate`, its prerequisite `hook-runtime` first, and with `superspec-setup` after it

#### Scenario: The user picks nothing
- **WHEN** the user picks no target
- **THEN** the audit ends with its report and nothing is installed

### Requirement: Setup map
The skill SHALL ship `references/setup-modules.md`, linked from the setup step, with one row per setup target, the skill that sets it up and the checklist item IDs it covers. The targets SHALL be `hook-runtime`, `verify-gate`, `hooked-rules`, `commits`, `instruction-files` and `telemetry`, set up by `harness-setup`, and Superspec, set up by `superspec-setup`. An item SHALL be listed for a target only when that target does what the item's `Add` asks. Only `commits` MAY have no item; the step SHALL say that `harness-setup` also sets it up on request.

#### Scenario: The map is in step with the repository
- **WHEN** the map's unit test runs
- **THEN** every `harness-setup` row names a folder under `modules/`, every row's skill exists under `modules/onboarding/skills/`, every item ID exists in `SKILL.md` or `references/state-evaluation-automation.md`, and no row but `commits` is without an item
