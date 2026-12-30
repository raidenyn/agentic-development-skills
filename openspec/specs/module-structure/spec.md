# module-structure Specification

## Purpose

How the repository is split into modules: each a folder under `modules/` with a `module.json` manifest that declares its layer, uses, offers, specs, tools and misplaced parts, an `AGENTS.md` with a generated block, the repo group that stays at the top level, and the assignment of what exists to modules.

## Requirements

### Requirement: Modules are folders under modules/
Every skill, tool, module-owned test and module-owned test helper of this repository SHALL sit in exactly one module folder `modules/<name>/`. The twelve modules SHALL be `telemetry`, `hook-runtime`, `verify-gate`, `rule-engine`, `hooked-rules`, `commits`, `instruction-files`, `superspec-guards`, `planning`, `execution`, `onboarding` and `skill-authoring`. A module folder SHALL hold `module.json`, `AGENTS.md` and a `CLAUDE.md` that imports it (`@AGENTS.md`), as the repository's instruction-file settings require, and each module SHALL be listed in the root `AGENTS.md` node map. It MAY hold `api/`, `src/`, `skills/<skill>/`, `rules/`, `tests/unit/`, `tests/integration/` and `tests/support/`, with these meanings: `api/` code other modules may import, `src/<tool>/` the module's tool source and private code, `skills/<skill>/` the hand-written files of its published skills, to which the build adds each skill's tools, `rules/` the hook-delivered rules it ships in its own plug-in tool (`rule-plugin-contract`), `tests/unit/` unit tests that belong to no source file, `tests/integration/` integration tests of this module alone, `tests/support/` helpers only this module's tests use. No top-level `skills/`, `src/`, `template/` or `docs/` folder SHALL remain, and no built tool file SHALL be tracked under a module (`harness-source-build`, Requirement: Built skills are complete and not tracked).

#### Scenario: A skill lives in its module
- **WHEN** the change is applied
- **THEN** `modules/commits/skills/agent-harness-commits/SKILL.md` exists and `skills/agent-harness-commits/` does not

#### Scenario: A tool's source lives in its module
- **WHEN** the change is applied
- **THEN** the conductor's source is under `modules/execution/src/conductor/` and `src/conductor/` does not exist

#### Scenario: A module without code
- **WHEN** a module has no tool and offers no code, such as `planning`
- **THEN** it has no `api/` and no `src/` folder, and its `module.json` and `AGENTS.md` still exist

#### Scenario: A module that ships a rule
- **WHEN** the `execution` module ships the conductor-run rule
- **THEN** the rule is `modules/execution/rules/conductor-run.md`

#### Scenario: No template or docs folder
- **WHEN** the top level of the repository is listed
- **THEN** neither `template/` nor `docs/` exists

### Requirement: The repo group stays at the top level
The repository's own machinery SHALL stay outside `modules/` as the repo group, which is not a module: `openspec/`, `.agents/`, `scripts/`, `contracts/`, `tests/support/` for helpers that tests of more than one module use, `tests/unit/` and `tests/integrations/` for cross-module tests and for the `scripts`, `build` and `bench` suites. A test belongs to module M when everything it imports or loads is M's own code, a file another module lists in `offers.api` that M uses, top-level `tests/support/`, or the built assets of M or of a module M uses; it is a cross-module test otherwise, for example when it imports private code of another module or exercises a module M does not use. `modules/repo.json` SHALL list the specs the repo group owns. Repo-group code MAY import any module's code, private code included. No module SHALL import from `scripts/`; any module's tests MAY import from top-level `tests/support/`.

#### Scenario: A cross-module test stays at the top level
- **WHEN** a test file imports private code of two modules, such as the harness contract test that reads `verify-gate` and `hook-runtime` code
- **THEN** it sits under top-level `tests/unit/` or `tests/integrations/`, not in either module

#### Scenario: The repo group's specs
- **WHEN** `modules/repo.json` is read
- **THEN** it lists `code-quality-checks`, `harness-source-build`, `node-package-management`, `node-test-suites`, `repo-script-tooling`, `skill-distribution-catalogs`, `skill-release-pipeline`, `commit-message-convention`, `board-ready-sync`, `unattended-run-setup`, `superspec-ship-proof`, `superspec-migration-proof`, `module-structure`, `module-boundary-checks`, `harness-release-pin`, `board-task-contract` and `gate-inventory`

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
  "uses": ["rule-engine", "hook-runtime"],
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
- **THEN** it names `commits`, layer `checks`, uses `["rule-engine", "hook-runtime"]`, owns the spec `commit-validation`, and has a `tools.commits` entry whose `skill` is `harness-setup`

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

### Requirement: Misplaced parts are recorded
Code and text that sits in one module but belongs to another SHALL be recorded in the holding module's `misplaced`. No manifest SHALL have an entry: every part sits in the module that owns it, and the shrink-only rule (`module-boundary-checks`, "Crossings and misplaced entries only shrink") keeps the lists empty.

#### Scenario: Nothing is misplaced
- **WHEN** the manifests are read
- **THEN** every `misplaced` is `[]`

#### Scenario: A marked part of a shared file
- **WHEN** a branch adds an entry with a marker for a part of a shared file
- **THEN** `node scripts/modules.mts check` fails and names the entry

#### Scenario: A skill section
- **WHEN** the planning skills are searched for "In a conductor run" and the `superspec-setup` template for "conductor run"
- **THEN** nothing is found

### Requirement: Module instructions file
Each module's `AGENTS.md` SHALL hold a short hand-written scope and a generated block between `<!-- modules:generated -->` and `<!-- /modules:generated -->` that lists the module's uses, external dependencies, offers, tools and specs from its manifest. `node scripts/modules.mts map` SHALL write the block, and `node scripts/modules.mts map --check` SHALL fail, naming the file, when a block differs from what the manifest gives. `map` SHALL write no other file. The boundary check SHALL run the same comparison for every module's block, so `pnpm run check` and the verify command catch a stale block. The root `AGENTS.md` SHALL list the modules in this order: `telemetry`, `hook-runtime`, `verify-gate`, `rule-engine`, `hooked-rules`, `commits`, `instruction-files`, `superspec-guards`, `planning`, `execution`, `onboarding`, and a module added later after them by name.

#### Scenario: A manifest changes
- **WHEN** a module's `uses` gains an entry and `node scripts/modules.mts map --check` runs before `map`
- **THEN** it fails and names that module's `AGENTS.md`

#### Scenario: Hand-written text is kept
- **WHEN** `node scripts/modules.mts map` runs
- **THEN** the text outside the generated block is unchanged

#### Scenario: No generated document
- **WHEN** `node scripts/modules.mts map` runs
- **THEN** it changes only `modules/*/AGENTS.md` files, and `docs/modules.md` does not exist
