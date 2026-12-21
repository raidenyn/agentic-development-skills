# module-structure Specification

## Purpose

How the repository is split into modules: each a folder under `modules/` with a `module.json` manifest that declares its layer, uses, offers, specs, tools and misplaced parts, an `AGENTS.md` with a generated block, the repo group that stays at the top level, the assignment of what exists to modules, and the generated module map and the feature inventory grouped by module.

## Requirements

### Requirement: Modules are folders under modules/
Every skill, tool, module-owned test and module-owned test helper of this repository SHALL sit in exactly one module folder `modules/<name>/`. The ten modules SHALL be `telemetry`, `hook-runtime`, `verify-gate`, `hooked-rules`, `commits`, `instruction-files`, `superspec-guards`, `planning`, `execution` and `onboarding`. A module folder SHALL hold `module.json`, `AGENTS.md` and a `CLAUDE.md` that imports it (`@AGENTS.md`), as the repository's instruction-file settings require, and each module SHALL be listed in the root `AGENTS.md` node map. It MAY hold `api/`, `src/`, `skills/<skill>/`, `tests/unit/`, `tests/integration/` and `tests/support/`, with these meanings: `api/` code other modules may import, `src/<tool>/` the module's tool source and private code, `skills/<skill>/` its published skills with their assets, `tests/unit/` unit tests that belong to no source file, `tests/integration/` integration tests of this module alone, `tests/support/` helpers only this module's tests use. No top-level `skills/` or `src/` folder SHALL remain.

#### Scenario: A skill lives in its module
- **WHEN** the change is applied
- **THEN** `modules/commits/skills/agent-harness-commits/SKILL.md` exists and `skills/agent-harness-commits/` does not

#### Scenario: A tool's source lives in its module
- **WHEN** the change is applied
- **THEN** the conductor's source is under `modules/execution/src/conductor/` and `src/conductor/` does not exist

#### Scenario: A module without code
- **WHEN** a module has no tool and offers no code, such as `superspec-guards` or `planning`
- **THEN** it has no `api/` and no `src/` folder, and its `module.json` and `AGENTS.md` still exist

### Requirement: The repo group stays at the top level
The repository's own machinery SHALL stay outside `modules/` as the repo group, which is not a module: `openspec/`, `template/`, `.agents/`, `scripts/`, `contracts/`, `tests/support/` for helpers that tests of more than one module use, `tests/unit/` and `tests/integrations/` for cross-module tests and for the `scripts`, `build` and `bench` suites. A test belongs to module M when everything it imports or loads is M's own code, a file another module lists in `offers.api` that M uses, top-level `tests/support/`, or the built assets of M or of a module M uses; it is a cross-module test otherwise, for example when it imports private code of another module or exercises a module M does not use. `modules/repo.json` SHALL list the specs the repo group owns. Repo-group code MAY import any module's code, private code included. No module SHALL import from `scripts/`; any module's tests MAY import from top-level `tests/support/`.

#### Scenario: A cross-module test stays at the top level
- **WHEN** a test file imports private code of two modules, such as the harness contract test that reads `verify-gate` and `hook-runtime` code
- **THEN** it sits under top-level `tests/unit/` or `tests/integrations/`, not in either module

#### Scenario: The repo group's specs
- **WHEN** `modules/repo.json` is read
- **THEN** it lists `code-quality-checks`, `harness-source-build`, `node-package-management`, `node-test-suites`, `repo-script-tooling`, `skill-distribution-catalogs`, `skill-release-pipeline`, `commit-message-convention`, `board-ready-sync`, `unattended-run-setup`, `superspec-ship-proof`, `superspec-migration-proof`, `module-structure` and `module-boundary-checks`

### Requirement: Module manifest
Each `modules/<name>/module.json` SHALL be a JSON object with exactly these fields:
- `name` (string): the folder name.
- `description` (string): one sentence that states the module's scope.
- `layer` (string): one of `foundation`, `checks`, `workflow`, `onboarding`. The value is validated; the direction of `uses` between layers is not checked.
- `uses` (array of module names): the modules this one may use.
- `external` (array of strings): outside dependencies, such as `superspec`; not checked.
- `offers` (object with exactly `api`, `contracts` and `extensionPoints`): `api` is an array of paths relative to the module's `api/` folder and is the complete list of the module's files other modules may import; `contracts` is an array of paths relative to the repository root, each under `contracts/`; `extensionPoints` is an array of objects with exactly `name` (string) and `description` (string).
- `specs` (array of spec names): the folders of `openspec/specs/` the module owns.
- `tools` (object): keyed by tool folder name under the module's `src/`, each value an object with exactly `skill` (the module's skill that ships the tool) and `copy` (an array of paths relative to `modules/`, each `<module>/api/<path>`); `{}` for a module without a tool.
- `misplaced` (array): entries with `path` (relative to the repository root), `target` (a module name), `reason` (string) and an optional `marker` (a text the file contains, when only part of the file is meant).

Arrays MAY be empty. `modules/repo.json` SHALL be a JSON object with exactly one field, `specs`, the array of spec names the repo group owns. A skill SHALL NOT be listed in a manifest: it belongs to the module whose `skills/` folder holds it.

A manifest has this form:

```json
{
  "name": "commits",
  "description": "Checks commit messages and pull request titles against Conventional Commits.",
  "layer": "checks",
  "uses": ["hook-runtime"],
  "external": [],
  "offers": { "api": [], "contracts": [], "extensionPoints": [] },
  "specs": ["commit-validation"],
  "tools": {
    "commits": {
      "skill": "agent-harness-commits",
      "copy": ["hook-runtime/api/lib/config.mts", "hook-runtime/api/lib/state.mts", "hook-runtime/api/lib/install.mts", "telemetry/api/lib/telemetry.mts"]
    }
  },
  "misplaced": []
}
```

#### Scenario: A complete manifest
- **WHEN** `modules/commits/module.json` is read
- **THEN** it names `commits`, layer `checks`, uses `["hook-runtime"]`, owns the spec `commit-validation`, and has a `tools.commits` entry whose `skill` is `agent-harness-commits`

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
| `commits` | `hook-runtime` | `agent-harness-commits` | `commits` | `commit-validation` |
| `instruction-files` | `hook-runtime` | `agent-harness-instruction-files` | `instruction-files` | `instruction-file-check` |
| `superspec-guards` | `hooked-rules`, `hook-runtime` | none | none | `openspec-stop-reminder`, `writable-child-guard` |
| `planning` | none | `feature-rfc`, `rfc-breakdown`, `milestone-breakdown`, `task-publishing` | none | `milestone-task-sizing` |
| `execution` | `superspec-guards`, `hooked-rules`, `hook-runtime` | `project-conductor`, `task-run` | `conductor` | `conductor-workflow`, `conductor-rules`, `conductor-tick`, `conductor-phase-stop`, `board-onboarding`, `task-run-thread`, `head-review-coverage` |
| `onboarding` | every other module | `harness-audit`, `superspec-setup` | none | `harness-audit-checklist`, `superspec-onboarding`, `superspec-migration` |

`execution` SHALL list `superspec` in `external`; `planning` MAY list it.

#### Scenario: Every skill has one module
- **WHEN** the change is applied
- **THEN** each of the fourteen skills is in exactly one module's `skills/` folder, as the table gives

#### Scenario: A module with no code yet
- **WHEN** `modules/superspec-guards/module.json` is read
- **THEN** it owns `openspec-stop-reminder` and `writable-child-guard`, has empty `tools`, and other modules' `misplaced` entries name it as their target

### Requirement: Misplaced parts are recorded
Code and text that sits in one module but belongs to another SHALL be recorded in the holding module's `misplaced`. At least these SHALL be recorded: in `hooked-rules`, the files that implement `conductor-phase-stop` and `head-review-coverage` (target `execution`) and those that implement `writable-child-guard` (target `superspec-guards`), and the stop code inside files shared with the framework, each by a marker of its own; in `planning`, each of the three skills' "In a conductor run" sections, with that heading as marker (target `execution`); in `onboarding`, the `superspec-setup` skill's `references/decision-policy.md`, with "In a conductor run" as marker (target `execution`).

#### Scenario: A marked part of a shared file
- **WHEN** `hooked-rules`'s manifest is read
- **THEN** an entry names the stop configuration file, target `execution`, and a marker that is the conductor stop's predicate literal as the file holds it

#### Scenario: A skill section
- **WHEN** `planning`'s manifest is read
- **THEN** it has one entry per planning skill that holds an "In a conductor run" section, each with that heading as marker and target `execution`

### Requirement: Module instructions file
Each module's `AGENTS.md` SHALL hold a short hand-written scope and a generated block between `<!-- modules:generated -->` and `<!-- /modules:generated -->` that lists the module's uses, external dependencies, offers, tools and specs from its manifest. `node scripts/modules.mts map` SHALL write the block, and `node scripts/modules.mts map --check` SHALL fail, naming the file, when a block differs from what the manifest gives.

#### Scenario: A manifest changes
- **WHEN** a module's `uses` gains an entry and `node scripts/modules.mts map --check` runs before `map`
- **THEN** it fails and names that module's `AGENTS.md`

#### Scenario: Hand-written text is kept
- **WHEN** `node scripts/modules.mts map` runs
- **THEN** the text outside the generated block is unchanged

### Requirement: Generated module map
`node scripts/modules.mts map` SHALL write `docs/modules.md`, which lists every module in this fixed order: `telemetry`, `hook-runtime`, `verify-gate`, `hooked-rules`, `commits`, `instruction-files`, `superspec-guards`, `planning`, `execution`, `onboarding`, and a module added later after them by name, with its description, uses, external dependencies, offers, skills, tools, specs, misplaced entries and the number of its known crossings, then the repo group with its specs, and a link to `docs/features.md`. `node scripts/modules.mts map --check` SHALL fail when the file differs from what the manifests give. The file SHALL NOT be edited by hand. The boundary check SHALL run the same comparison for `docs/modules.md` and every module's generated `AGENTS.md` block, so `pnpm run check` and the verify command catch a stale map.

#### Scenario: A skill is added
- **WHEN** a skill is added to a module and `map --check` runs before `map`
- **THEN** it fails and names `docs/modules.md`

#### Scenario: Crossing count
- **WHEN** `modules/crossings.json` has two entries from `execution`
- **THEN** the map shows two known crossings for `execution`

### Requirement: Feature inventory grouped by module
`docs/features.md` SHALL have one section per module in the module map's order, then one for the repo group, and every feature it lists SHALL sit under the module that owns it. A feature implemented by a misplaced part SHALL sit under the module that holds the code and name the module it belongs to. Paths in the file SHALL name the new locations.

#### Scenario: A misplaced feature
- **WHEN** `docs/features.md` lists the conductor phase stop
- **THEN** the row sits under `hooked-rules` and says it belongs to `execution`

#### Scenario: No old paths
- **WHEN** `docs/features.md` is searched for `skills/` or `src/` at the start of a path
- **THEN** no match is found outside `modules/`
