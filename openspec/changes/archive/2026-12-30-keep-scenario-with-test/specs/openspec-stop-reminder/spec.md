## MODIFIED Requirements

### Requirement: Finalize rule
The plug-in `superspec-guards` SHALL ship the rule `superspec-finalize`, written in `modules/superspec-guards/rules/`. The `agent-harness-superspec-guards` skill SHALL say that it needs Superspec and the stop `superspec-finalize-pending`, and SHALL describe the stop, the writable-child guard and their notices.

#### Scenario: The rule is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/superspec-guards/rules/` holds exactly `superspec-finalize.md` and `superspec-scenario.md`

#### Scenario: Plug-in not installed
- **WHEN** a repository has the engine without `superspec-guards`
- **THEN** no turn end is blocked for a pending finalize, and no child start is recorded or denied
