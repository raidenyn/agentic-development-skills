## MODIFIED Requirements

### Requirement: Function complexity and length item: steps to add
Its `Add` SHALL produce one implementation task with the steps that are missing, out of three: research and choose the check for each module; enable it as an error with a baseline and confirm the verify command fails on it; create the notice from `references/function-size-rule.md` of the `agent-harness-rule-engine` skill, with the pointer block regenerated only when the hooked-rule form is chosen.

#### Scenario: Only the missing steps
- **WHEN** an audit finds a complexity rule in every module's linter, no length rule, and a notice
- **THEN** C15 is marked `Partial` and the TODO has steps 1 and 2 for the length rule and omits step 3

#### Scenario: Nothing present
- **WHEN** an audit of a three-language repository finds no complexity or length rule, no baseline and no notice
- **THEN** C15 is marked `Missing` and its TODO has the three steps in order, with the first step asking for the options per language to be researched and chosen with the user

### Requirement: Review covers the merged head item: steps to add
Its `Add` SHALL produce one task with the missing steps out of three: the agent-side gate (the `head-review` proof of the `agent-harness-conductor-guards` skill where that tool is installed, else a hook with the same check); a CI job that runs the check from the base commit; making that job a required status check. It SHALL name no concrete tool.

#### Scenario: Gate present, CI missing
- **WHEN** an audit finds the agent-side gate and no CI job for it
- **THEN** C16 is marked `Partial` and the TODO has steps 2 and 3 only

#### Scenario: Nothing present
- **WHEN** an audit of a repository where agents merge reviewed PRs finds none of the three
- **THEN** C16 is marked `Missing` and its TODO has the three steps in order

### Requirement: Setup map
The skill SHALL ship `references/setup-modules.md`, linked from the setup step, with one row per setup target, the skill that sets it up, the checklist item IDs it covers and, per item, the part it covers. The targets SHALL be `hook-runtime`, `verify-gate`, `rule-engine`, `hooked-rules`, `conductor-guards`, `superspec-guards`, `commits`, `instruction-files` and `telemetry`, set up by `harness-setup`, and Superspec, set up by `superspec-setup`. An item SHALL be listed for a target only when that target covers at least one part of the item's `What` or `Add`, and the row SHALL name that part. Only `commits` MAY have no item; the step SHALL say that `harness-setup` also sets it up on request.

#### Scenario: The map is in step with the repository
- **WHEN** the map's unit test runs
- **THEN** every item is listed by its own ID with a named part, every `harness-setup` row but `telemetry` names a tool that `harness-setup` ships, every row's skill exists under `modules/onboarding/skills/`, every item ID exists in `SKILL.md` or `references/state-evaluation-automation.md`, and no row but `commits` is without an item
