## MODIFIED Requirements

### Requirement: The verify gate runs related tests: module loads at run time
A runtime module load the static scanner cannot see SHALL be listed as an explicit edge: `src/hook-runtime/lib/supervisor.mts` to `src/hook-runtime/lib/worker-entry.mts`, `src/hook-runtime/lib/send-start.mts` to `src/hook-runtime/send.mts`, `tests/support/source-tool.mts` to `src/hooked-rules/handler.mts` and `src/verify-gate/handler.mts`, and both `scripts/skills/commit-msg.mts` and `tests/integrations/scripts/skills.test.mts` to `skills/agent-harness-commits/assets/commits/cli.mjs`, the built asset whose copy in `.agents/harness/commits/` they load or run. Every module path built at run time (`new URL`, `pathToFileURL`, `new Worker(path)`, or a path written into a spawned script) SHALL be added to that list.

#### Scenario: A worker loaded at run time
- **WHEN** the changed list contains `src/hook-runtime/lib/worker-entry.mts`, which `supervisor.mts` loads through `new URL`
- **THEN** the plan includes `src/hook-runtime/lib/supervisor.test.mts`

#### Scenario: A handler loaded by the source-tool helper
- **WHEN** the changed list contains `src/hooked-rules/handler.mts`, which `tests/support/source-tool.mts` copies at run time
- **THEN** the plan includes `tests/support/source-tool.test.mts`

#### Scenario: The copied commit validator
- **WHEN** the changed list contains `src/commits/lib/lint.mts`
- **THEN** the plan includes `scripts/skills/commit-msg.test.mts`, `scripts/skills.test.mts` and `tests/integrations/scripts/skills.test.mts`
