## MODIFIED Requirements

### Requirement: The verify gate runs related tests: scripts and build inputs
A changed script SHALL also select the named integration test of each script that imports it, because a test that spawns a script does not import what the script imports. A build input is a path under `modules/*/src/`, `modules/*/api/` or `modules/*/rules/`, a `module.json`, a path under `dist/`, or `scripts/build.mts`. A changed build input or `.agents/harness/**` path SHALL select `tests/integrations/build/no-tests-shipped.test.mts`. A changed path under `modules/*/rules/` SHALL also select `tests/unit/shipped-rules.test.mts` and the tests that load the plug-in tool the rule is built into, and a changed path under `contracts/board-tasks/` SHALL select `tests/unit/board-tasks.test.mts`, as SHALL a changed path under `modules/execution/skills/task-run/`, `modules/execution/skills/project-conductor/templates/` or the folders of `rfc-breakdown`, `milestone-breakdown` and `task-publishing`, and the conductor source that test imports.

#### Scenario: Script name map
- **WHEN** the changed list contains `scripts/build.mts`
- **THEN** the plan includes `tests/integrations/scripts/build.test.mts` and the tests under `tests/integrations/build/`

#### Scenario: A changed script imported by another script
- **WHEN** the changed list contains `scripts/affected.mts`, which `scripts/verify.mts` imports
- **THEN** the plan includes `tests/integrations/scripts/verify.test.mts`

#### Scenario: A build input or an installed harness file
- **WHEN** the changed list contains `modules/verify-gate/src/verify-gate/lib/run.mts` or `.agents/harness/verify-gate/lib/run.mjs`
- **THEN** the plan includes `tests/integrations/build/no-tests-shipped.test.mts`

#### Scenario: A shipped rule
- **WHEN** the changed list contains `modules/execution/rules/conductor-run.md`
- **THEN** the plan includes `node scripts/build.mts`, `tests/unit/shipped-rules.test.mts` and the integration tests that load the built `conductor-guards`

#### Scenario: The board task contract
- **WHEN** the changed list contains `contracts/board-tasks/contract.json` or a template of a planning skill
- **THEN** the plan includes `tests/unit/board-tasks.test.mts`

### Requirement: The verify gate runs related tests: module loads at run time
A runtime module load the static scanner cannot see SHALL be listed as an explicit edge: `modules/hook-runtime/src/hook-runtime/lib/supervisor.mts` to `modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts`, `modules/hook-runtime/src/hook-runtime/lib/send-start.mts` to `modules/hook-runtime/src/hook-runtime/send.mts`, `tests/support/source-tool.mts` to `modules/rule-engine/src/rule-engine/handler.mts` and `modules/verify-gate/src/verify-gate/handler.mts`, and both `scripts/skills/commit-msg.mts` and `tests/integrations/scripts/skills.test.mts` to the built `cli.mjs` of the `commits` tool (`dist/skills/<skill>/assets/commits/cli.mjs`, `<skill>` from the tool's manifest entry), the built asset whose copy in `.agents/harness/commits/` they load or run. Every module path built at run time (`new URL`, `pathToFileURL`, `new Worker(path)`, or a path written into a spawned script) SHALL be added to that list.

#### Scenario: A worker loaded at run time
- **WHEN** the changed list contains `modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts`, which `supervisor.mts` loads through `new URL`
- **THEN** the plan includes `modules/hook-runtime/src/hook-runtime/lib/supervisor.test.mts`

#### Scenario: A handler loaded by the source-tool helper
- **WHEN** the changed list contains `modules/rule-engine/src/rule-engine/handler.mts`, which `tests/support/source-tool.mts` copies at run time
- **THEN** the plan includes `tests/support/source-tool.test.mts`

#### Scenario: The copied commit validator
- **WHEN** the changed list contains `modules/commits/src/commits/lib/lint.mts`
- **THEN** the plan includes `scripts/skills/commit-msg.test.mts`, `scripts/skills.test.mts` and `tests/integrations/scripts/skills.test.mts`

### Requirement: The verify gate runs the boundary check
On every trigger, `scripts/verify.mts` SHALL select the boundary check (`node scripts/modules.mts check`) when its paths hold a file under `modules/` (every `module.json`, `modules/repo.json` and `modules/crossings.json` included) or any path under `openspec/specs/` or under `openspec/changes/<change>/specs/` outside `openspec/changes/archive/`, whether the path was added, removed, renamed or changed. Because the selection depends on paths alone, the pass-record rule (Requirement: The verify gate skips checks that already passed) reruns the check whenever such a path differs from the recorded snapshot. The pass record of the boundary check SHALL also hold the base commit the check compared against (Requirement: Crossings and misplaced entries only shrink, in `module-boundary-checks`), and a recorded pass SHALL count only when the base resolves to the same commit. A base change alone SHALL NOT select the boundary check: it only voids the record, so the check runs again the next time it is selected or a full run is made. Capability `module-boundary-checks` owns what the check checks.

#### Scenario: A changed file in a module
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and the changed list contains `modules/rule-engine/src/rule-engine/handler.mts`
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: A changed manifest or crossings list
- **WHEN** the changed list contains only `modules/planning/module.json`, `modules/repo.json` or `modules/crossings.json`
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: A new spec folder
- **WHEN** the changed list contains `openspec/specs/new-capability/spec.md`
- **THEN** the plan contains `node scripts/modules.mts check` and no test

#### Scenario: An edited spec
- **WHEN** the changed list contains only `openspec/specs/code-quality-checks/spec.md`
- **THEN** the plan contains `node scripts/modules.mts check` and no test

#### Scenario: A change edits its delta spec
- **WHEN** the changed list contains only `openspec/changes/some-change/specs/new-capability/spec.md`, added, edited or deleted
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: An archived change
- **WHEN** the changed list contains only `openspec/changes/archive/2026-12-01-old/specs/x/spec.md`
- **THEN** the plan contains no check

#### Scenario: A change document outside its specs
- **WHEN** the changed list contains only `openspec/changes/some-change/design.md`
- **THEN** the plan contains no check

#### Scenario: A hand-edited or deleted module map
- **WHEN** the changed list contains only `modules/commits/AGENTS.md`, edited or deleted
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: A pending capability is reverted
- **WHEN** a change added `openspec/changes/some-change/specs/new-capability/spec.md` and a manifest claim, the boundary check passed and was recorded, and the spec file is then deleted while the claim stays
- **THEN** the next run selects and runs the boundary check, because the deleted path differs from the recorded snapshot, and the check fails on the claim

#### Scenario: The base moves
- **WHEN** the boundary check passed and was recorded, the next run resolves a different base commit, and its paths still select the boundary check
- **THEN** that run runs the boundary check again instead of skipping it

#### Scenario: The base moves with nothing selected
- **WHEN** the base resolves to a different commit and the changed list is empty or selects no boundary check
- **THEN** the run does not run the boundary check, and its old record no longer counts

#### Scenario: An edit in a module
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=modules/planning/skills/feature-rfc/SKILL.md`
- **THEN** it runs `node scripts/modules.mts check`
