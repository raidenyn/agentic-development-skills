## ADDED Requirements

### Requirement: Rule files are collected into the module's plug-in tool
A tool whose `tool.json` has a `plugin` key is a plug-in tool. The build SHALL copy every `modules/<module>/rules/<name>.md` byte for byte to `rules/<name>.md` inside the plug-in tool of that module (`dist/skills/<skill>/assets/<tool>/rules/`). It SHALL fail, naming the file, when the module has no plug-in tool or more than one, when the module does not reach `rule-engine` through `uses`, when two modules hold a rule with the same name, when `<name>` is not lowercase `a-z`, `0-9` and single hyphens, and when a `rules/` folder holds anything other than regular `.md` files. It SHALL fail, naming the tool, on a `tool.json` whose `plugin` is not a positive integer or that has both `plugin` and `"handler": true`. The `rule-engine` module SHALL list an extension point named `plugins` in `offers.extensionPoints`.

#### Scenario: A rule of the execution module
- **WHEN** `modules/execution/rules/conductor-run.md` exists and `conductor-guards` is the plug-in tool of `execution`
- **THEN** the build writes `dist/skills/harness-setup/assets/conductor-guards/rules/conductor-run.md` with identical bytes, and no other tool holds the file

#### Scenario: No tool to ship the rules
- **WHEN** a module holds `rules/a.md` and none of its tools has a `plugin` key
- **THEN** the build exits non-zero and names the rule file

#### Scenario: A module that does not reach the engine
- **WHEN** a module with a plug-in tool and `rules/x.md` does not reach `rule-engine` through `uses`
- **THEN** the build exits non-zero and names the rule file

#### Scenario: Two rules with one name
- **WHEN** `modules/commits/rules/a.md` and `modules/execution/rules/a.md` both exist
- **THEN** the build exits non-zero and names both files

#### Scenario: Handler and plug-in at once
- **WHEN** a `tool.json` has `"handler": true` and `"plugin": 1`
- **THEN** the build exits non-zero and names the tool

## MODIFIED Requirements

### Requirement: Shared files have one source
A file listed in a tool's `copy` array in its module's `module.json` (`<module>/api/<rel>`, relative to `modules/`) SHALL be read from `modules/<module>/api/<rel>` and emitted to `<rel>` (with `.mjs`) inside every tool that lists it. Source under `modules/<module>/src/<tool>/` SHALL import a copied file by its real relative path, and the build SHALL rewrite that specifier to the emitted file inside the same tool. An import between two copied files of different modules SHALL be rewritten to the same-folder form. The build SHALL fail when a tool's emitted code, after type-only imports are removed, imports an `api/` file the tool does not list; a type-only import of an unlisted `api/` file is checked by the type check and the boundary check, not by the copy list. The build SHALL also fail when a copied file and a tool's own file map to the same output path, and when two copied files map to the same output path.

#### Scenario: One source, two outputs
- **WHEN** both `hook-runtime` and `verify-gate` list `hook-runtime/api/lib/config.mts` in `copy`
- **THEN** both `assets/hook-runtime/lib/config.mjs` and `assets/verify-gate/lib/config.mjs` are written and are byte-identical

#### Scenario: A shared import is rewritten
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/supervisor.mts` contains `import { writeJsonAtomic } from '../../../api/lib/state.mts';`
- **THEN** the emitted `assets/hook-runtime/lib/supervisor.mjs` contains `import { writeJsonAtomic } from './state.mjs';`

#### Scenario: An import between copied files of two modules
- **WHEN** `modules/hook-runtime/api/lib/install.mts` imports `../../../telemetry/api/lib/telemetry.mts` and a tool lists both files in `copy`
- **THEN** the emitted `assets/<tool>/lib/install.mjs` imports `./telemetry.mjs`

#### Scenario: An unlisted shared file
- **WHEN** a file under `modules/verify-gate/src/verify-gate/` imports `../../../hook-runtime/api/lib/other.mts` and `verify-gate` does not list `hook-runtime/api/lib/other.mts`
- **THEN** the build exits non-zero and names the importing file and the specifier `../../../hook-runtime/api/lib/other.mts`, even when `modules/verify-gate/src/verify-gate/lib/other.mts` also exists

#### Scenario: Path collision
- **WHEN** `modules/verify-gate/src/verify-gate/lib/config.mts` exists and `verify-gate` also lists `hook-runtime/api/lib/config.mts` in `copy`
- **THEN** the build exits non-zero and names the colliding output path

#### Scenario: Two copied files collide
- **WHEN** a tool lists `hook-runtime/api/lib/state.mts` and `telemetry/api/lib/state.mts` in `copy`
- **THEN** the build exits non-zero and names the colliding output path

#### Scenario: A type-only import of an unlisted file
- **WHEN** `modules/rule-engine/src/rule-engine/handler.mts` contains `import type { HarnessEvent } from '../../../hook-runtime/api/lib/handler.types.mts';` and the `rule-engine` tool's `copy` does not list `handler.types.mts`
- **THEN** the build passes, because the import is removed with the types

## REMOVED Requirements

### Requirement: Rule files are collected into the hooked-rules tool
**Reason**: Each module ships its rules in its own tool.

**Migration**: See "Rule files are collected into the module's plug-in tool".
