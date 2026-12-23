## MODIFIED Requirements

### Requirement: Assignment of what exists
The modules SHALL own the skills, tool source and specs below, and declare these uses:

| Module | Uses | Skills | Tool source and `api/` | Specs |
| --- | --- | --- | --- | --- |
| `telemetry` | none | `agent-harness-telemetry` | the telemetry files of today's shared code as `api/`; owns `contracts/harness-events/` | `harness-event-contract`, `telemetry-guidance` |
| `hook-runtime` | `telemetry` | `agent-harness-hook-runtime` | `hook-runtime`; the rest of today's shared code as `api/` | `agent-hook-runtime`, `harness-tool-install` |
| `verify-gate` | `hook-runtime`, `telemetry` | `agent-harness-verify-gate` | `verify-gate` | `verify-gate-triggers`, `verify-run-events` |
| `rule-engine` | `hook-runtime`, `telemetry` | `agent-harness-rule-engine` | `rule-engine`; the plug-in types and shared helpers as `api/`; offers the extension point `plugins` | `hooked-rules-delivery`, `rule-plugin-contract`, `rule-outcome-events` |
| `hooked-rules` | `rule-engine`, `hook-runtime` | `agent-harness-hooked-rules` | `hooked-rules` | `generic-rule-set` |
| `commits` | `rule-engine`, `hook-runtime` | `agent-harness-commits` | `commits` | `commit-validation` |
| `instruction-files` | `hook-runtime` | `agent-harness-instruction-files` | `instruction-files` | `instruction-file-check` |
| `superspec-guards` | `rule-engine`, `hook-runtime` | `agent-harness-superspec-guards` | `superspec-guards`; `lib/child-tool.mts` as `api/` | `openspec-stop-reminder`, `writable-child-guard` |
| `planning` | none | `feature-rfc`, `rfc-breakdown`, `milestone-breakdown`, `task-publishing` | none; offers `contracts/board-tasks/` | `milestone-task-sizing`, `unattended-breakdown-runs` |
| `execution` | `superspec-guards`, `rule-engine`, `hook-runtime` | `project-conductor`, `task-run`, `agent-harness-conductor-guards` | `conductor`, `conductor-guards`; offers `contracts/board-tasks/` | `conductor-workflow`, `conductor-rules`, `conductor-tick`, `conductor-phase-stop`, `board-onboarding`, `task-run-thread`, `head-review-coverage` |
| `onboarding` | every other module | `harness-audit`, `harness-setup`, `superspec-setup` | none | `harness-audit-checklist`, `harness-setup-skill`, `superspec-onboarding`, `superspec-migration` |
| `skill-authoring` | none | `skill-authoring` | `skill-authoring` | `skill-authoring` |

The tools `hook-runtime`, `verify-gate`, `rule-engine`, `hooked-rules`, `superspec-guards`, `conductor-guards`, `commits` and `instruction-files` SHALL name `harness-setup` as the skill that ships them; `conductor` and `skill-authoring` SHALL name the skill of their own module. `execution` SHALL list `superspec` in `external`; `planning` MAY list it.

#### Scenario: Every skill has one module
- **WHEN** the change is applied
- **THEN** each of the nineteen skills is in exactly one module's `skills/` folder, as the table gives

#### Scenario: A module with no code yet
- **WHEN** `modules/planning/module.json` is read
- **THEN** it has empty `tools` and an empty `offers.api`, and offers the contract `contracts/board-tasks/`

#### Scenario: The guards sit with their owners
- **WHEN** `modules/superspec-guards/module.json` is read
- **THEN** it owns `openspec-stop-reminder` and `writable-child-guard`, and has the tool `superspec-guards` that implements them

#### Scenario: The engine names no user
- **WHEN** `modules/rule-engine/` is searched for `superspec-finalize-pending`, `conductor-phase-open`, `head-review` and `conductor-run.json`
- **THEN** only the skill's guide, where it gives an example or names a tool to install, has a match
