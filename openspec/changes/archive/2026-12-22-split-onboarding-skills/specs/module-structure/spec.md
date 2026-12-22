## MODIFIED Requirements

### Requirement: Module manifest
Each `modules/<name>/module.json` SHALL be a JSON object with exactly these fields:
- `name` (string): the folder name.
- `description` (string): one sentence that states the module's scope.
- `layer` (string): one of `foundation`, `checks`, `workflow`, `onboarding`. The value is validated; the direction of `uses` between layers is not checked.
- `uses` (array of module names): the modules this one may use.
- `external` (array of strings): outside dependencies, such as `superspec`; not checked.
- `offers` (object with exactly `api`, `contracts` and `extensionPoints`): `api` is an array of paths relative to the module's `api/` folder and is the complete list of the module's files other modules may import; `contracts` is an array of paths relative to the repository root, each under `contracts/`; `extensionPoints` is an array of objects with exactly `name` (string) and `description` (string).
- `specs` (array of spec names): the folders of `openspec/specs/` the module owns.
- `tools` (object): keyed by tool folder name under the module's `src/`, each value an object with exactly `skill` (the skill that ships the tool: one of this module or of a module that lists this one in `uses`) and `copy` (an array of paths relative to `modules/`, each `<module>/api/<path>`); `{}` for a module without a tool.
- `misplaced` (array): entries with `path` (relative to the repository root), `target` (a module name), `reason` (string) and an optional `marker` (a text the file contains, when only part of the file is meant).

Arrays MAY be empty. `modules/repo.json` SHALL be a JSON object with exactly one field, `specs`, the array of spec names the repo group owns. A skill SHALL NOT be listed in a manifest: it belongs to the module whose `skills/` folder holds it.

A manifest has this form:

```json
{
  "name": "commits",
  "description": "Checks commit messages and pull request titles against Conventional Commits.",
  "layer": "checks",
  "uses": ["hooked-rules", "hook-runtime"],
  "external": [],
  "offers": { "api": [], "contracts": [], "extensionPoints": [] },
  "specs": ["commit-validation"],
  "tools": {
    "commits": {
      "skill": "harness-setup",
      "copy": ["hook-runtime/api/lib/config.mts", "hook-runtime/api/lib/state.mts", "hook-runtime/api/lib/install.mts", "telemetry/api/lib/telemetry.mts"]
    }
  },
  "misplaced": []
}
```

#### Scenario: A complete manifest
- **WHEN** `modules/commits/module.json` is read
- **THEN** it names `commits`, layer `checks`, uses `["hooked-rules", "hook-runtime"]`, owns the spec `commit-validation`, and has a `tools.commits` entry whose `skill` is `harness-setup`

#### Scenario: An unknown field
- **WHEN** a manifest has a field not in the list
- **THEN** the boundary check reports the manifest as invalid and names the field

#### Scenario: The public entry of hook-runtime
- **WHEN** `modules/hook-runtime/module.json` is read
- **THEN** its `offers.api` lists every file under `modules/hook-runtime/api/` that another module imports, such as `lib/install.mts` and `lib/handler.types.mts`

### Requirement: Assignment of what exists
The modules SHALL own the skills, tool source and specs below, and declare these uses:

| Module | Uses | Skills | Tool source and `api/` | Specs |
| --- | --- | --- | --- | --- |
| `telemetry` | none | `agent-harness-telemetry` | the telemetry files of today's shared code as `api/`; owns `contracts/harness-events/` | `harness-event-contract`, `telemetry-guidance` |
| `hook-runtime` | `telemetry` | `agent-harness-hook-runtime` | `hook-runtime`; the rest of today's shared code as `api/` | `agent-hook-runtime`, `harness-tool-install` |
| `verify-gate` | `hook-runtime`, `telemetry` | `agent-harness-verify-gate` | `verify-gate` | `verify-gate-triggers`, `verify-run-events` |
| `hooked-rules` | `hook-runtime` | `agent-harness-hooked-rules` | `hooked-rules` | `hooked-rules-delivery` |
| `commits` | `hooked-rules`, `hook-runtime` | `agent-harness-commits` | `commits` | `commit-validation` |
| `instruction-files` | `hook-runtime` | `agent-harness-instruction-files` | `instruction-files` | `instruction-file-check` |
| `superspec-guards` | `hooked-rules`, `hook-runtime` | none | none | `openspec-stop-reminder`, `writable-child-guard` |
| `planning` | none | `feature-rfc`, `rfc-breakdown`, `milestone-breakdown`, `task-publishing` | none | `milestone-task-sizing` |
| `execution` | `superspec-guards`, `hooked-rules`, `hook-runtime` | `project-conductor`, `task-run` | `conductor` | `conductor-workflow`, `conductor-rules`, `conductor-tick`, `conductor-phase-stop`, `board-onboarding`, `task-run-thread`, `head-review-coverage` |
| `onboarding` | every other module | `harness-audit`, `harness-setup`, `superspec-setup` | none | `harness-audit-checklist`, `harness-setup-skill`, `superspec-onboarding`, `superspec-migration` |
| `skill-authoring` | none | `skill-authoring` | `skill-authoring` | `skill-authoring` |

The tools `hook-runtime`, `verify-gate`, `hooked-rules`, `commits` and `instruction-files` SHALL name `harness-setup` as the skill that ships them; `conductor` and `skill-authoring` SHALL name the skill of their own module. `execution` SHALL list `superspec` in `external`; `planning` MAY list it.

#### Scenario: Every skill has one module
- **WHEN** the change is applied
- **THEN** each of the sixteen skills is in exactly one module's `skills/` folder, as the table gives

#### Scenario: A module with no code yet
- **WHEN** `modules/superspec-guards/module.json` is read
- **THEN** it owns `openspec-stop-reminder` and `writable-child-guard`, has empty `tools`, and other modules' `misplaced` entries name it as their target
