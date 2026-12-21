# harness-source-build Specification

## Purpose

How the TypeScript source of the shipped agent-harness tools, in each module's `src/`, becomes the plain, dependency-free `.mjs` files committed under each skill's `assets/`: the output mapping, the `api/` files each module manifest copies into a tool, what the emitted files may import, their generated header and layout, and the build check that reports drift.

## Requirements

### Requirement: Source location and output mapping
Shipped harness code SHALL be written as `.mts` files under `modules/<module>/src/<tool>/`. `node scripts/build.mts` SHALL emit each `modules/<module>/src/<tool>/<rel>.mts` to `modules/<module>/skills/<skill>/assets/<tool>/<rel>.mjs`, where `<skill>` is the tool's `skill` value in that entry, except a test file (`*.test.mts`), which SHALL NOT produce an output file. A `.json` file under `modules/<module>/src/<tool>/` SHALL be copied to the same relative path byte for byte. A folder under `modules/<module>/src/` without a `tools` entry in that module's `module.json` SHALL fail the build (Requirement: Tools are listed in the module manifest).

#### Scenario: A module is emitted
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/runtime.mts` exists and `modules/hook-runtime/module.json` maps the tool `hook-runtime` to the skill `agent-harness-hook-runtime`
- **THEN** the build writes `modules/hook-runtime/skills/agent-harness-hook-runtime/assets/hook-runtime/lib/runtime.mjs`

#### Scenario: A colocated test is not emitted
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/runtime.test.mts` exists
- **THEN** no `runtime.test.mjs` exists under `modules/hook-runtime/skills/agent-harness-hook-runtime/assets/`, and `node scripts/build.mts --check` reports nothing for it

#### Scenario: A data file is copied
- **WHEN** `modules/hook-runtime/src/hook-runtime/tool.json` exists
- **THEN** the build writes `modules/hook-runtime/skills/agent-harness-hook-runtime/assets/hook-runtime/tool.json` with identical bytes

#### Scenario: A tool is missing from the manifest
- **WHEN** a folder `modules/commits/src/new-tool/` exists and `modules/commits/module.json` has no `tools` entry for `new-tool`
- **THEN** the build exits non-zero and names the folder

### Requirement: Only modules and data are built
A file under `modules/<module>/src/<tool>/` or listed in a tool's `copy` that is neither `.mts` nor `.json` (for example `.ts`, `.mjs` or a `.d.mts` declaration file) SHALL fail the build with its path, because it would ship without the type check and the specifier check.

#### Scenario: A file that cannot be built
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/extra.ts` exists
- **THEN** the build exits non-zero and names `modules/hook-runtime/src/hook-runtime/lib/extra.ts`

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
- **WHEN** `modules/hooked-rules/src/hooked-rules/handler.mts` contains `import type { HarnessEvent } from '../../../hook-runtime/api/lib/handler.types.mts';` and the `hooked-rules` tool's `copy` does not list `handler.types.mts`
- **THEN** the build passes, because the import is removed with the types

### Requirement: Emitted files are plain JavaScript without dependencies
An emitted `.mjs` file SHALL contain no TypeScript syntax, SHALL import only Node built-ins (written with the `node:` prefix) and emitted files of the same tool, and SHALL run on Node 24 or newer. Relative specifiers that end in `.mts` in the source SHALL end in `.mjs` in the output. The build SHALL fail when a relative specifier in an emitted file does not name an emitted file.

#### Scenario: Import specifiers are rewritten
- **WHEN** a source file contains `import { readLock } from './install.mts';`
- **THEN** the emitted file contains `import { readLock } from './install.mjs';`

#### Scenario: A string that is not a specifier is left alone
- **WHEN** a source file contains the string literal `'run scripts/build.mts'` outside an import
- **THEN** the emitted file contains that literal unchanged

#### Scenario: A value import of a type-only file
- **WHEN** an emitted file would import `./handler.types.mjs`, which is not emitted
- **THEN** the build exits non-zero and names the importing file and the specifier

#### Scenario: An npm package is imported
- **WHEN** a source file under `modules/` imports `typescript`
- **THEN** the build exits non-zero and names the file and the specifier

#### Scenario: One tool imports the other's file
- **WHEN** `modules/verify-gate/src/verify-gate/handler.mts` imports `../../../hook-runtime/src/hook-runtime/lib/runtime.mts`
- **THEN** the build exits non-zero, because `lib/runtime.mjs` is not emitted into `verify-gate`

#### Scenario: Harness tests on the oldest supported Node
- **WHEN** `node --run test:tools` runs on Node 24.0.0 with no `pnpm install --frozen-lockfile`
- **THEN** every test passes, including the build smoke test against the emitted files

### Requirement: Type-only files are not emitted
A source file named `*.types.mts` SHALL NOT produce an output file.

#### Scenario: Contract types
- **WHEN** `modules/hook-runtime/api/lib/handler.types.mts` exists
- **THEN** no `handler.types.mjs` exists under any `modules/*/skills/*/assets/` folder

### Requirement: Emitted files keep the source's readability
An emitted file SHALL keep the comments and the blank lines between statements of its source, SHALL be formatted with the repository's Biome configuration, and SHALL start with one line stating that it is generated, naming its source path and telling the reader not to edit it.

#### Scenario: Header
- **WHEN** `modules/verify-gate/src/verify-gate/lib/gate.mts` is built
- **THEN** the first line of `assets/verify-gate/lib/gate.mjs` is `// Generated from modules/verify-gate/src/verify-gate/lib/gate.mts by scripts/build.mts. Do not edit.`

#### Scenario: Layout survives
- **WHEN** a source function has a comment and a blank line between two statements
- **THEN** the emitted function has the same comment and a blank line in the same place

### Requirement: Built output is committed and drift is detected
The emitted files SHALL be committed. `node scripts/build.mts --check` SHALL write nothing and SHALL exit non-zero when any output file differs from a fresh build, is missing, or exists under a tool's assets folder without being produced by the build. It SHALL list each such file with one of the words `differs`, `missing` or `stale`. Without `--check`, the build SHALL delete stale files under each tool's assets folder.

#### Scenario: Clean tree
- **WHEN** the build has just been run and nothing changed since
- **THEN** `node scripts/build.mts --check` exits 0

#### Scenario: A generated file was edited by hand
- **WHEN** a line is changed in `modules/verify-gate/skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs`
- **THEN** `--check` exits non-zero and prints that path with `differs`

#### Scenario: A source file was removed
- **WHEN** `modules/verify-gate/src/verify-gate/lib/run.mts` is deleted and the build has not run
- **THEN** `--check` exits non-zero and prints `assets/verify-gate/lib/run.mjs` with `stale`

#### Scenario: Deterministic output
- **WHEN** the build runs twice on the same tree
- **THEN** the second run changes no file

### Requirement: Source uses only erasable TypeScript syntax
Source under `modules/` and `scripts/` SHALL use only syntax that can be removed without generating code. The type check SHALL fail on enums, namespaces with values and constructor parameter properties.

#### Scenario: An enum is added
- **WHEN** a file under `modules/` declares an `enum`
- **THEN** `pnpm run typecheck` exits non-zero

### Requirement: Source loads without a build
Every relative import in a `.mts` file under `modules/` SHALL name a file that exists at that path, so Node can load the source without a build or a resolver hook. The type check SHALL NOT merge folders with `rootDirs`.

#### Scenario: The source loads in plain Node
- **WHEN** `node -e "import('./modules/hook-runtime/src/hook-runtime/lib/supervisor.mts')"` runs on Node 24
- **THEN** it exits 0

### Requirement: Formatting is cached
`scripts/build.mts` SHALL cache each module's Biome output under `node_modules/.cache/build-format`, keyed by the module's stripped and rewritten text, the path Biome is given, the contents of `biome.json`, the installed Biome version and the Biome binary's size and modification time. A cache entry that cannot be read SHALL be treated as a miss, and a cache that cannot be written SHALL NOT fail the build.

#### Scenario: A warm build check
- **WHEN** `node scripts/build.mts --check` runs twice on an unchanged tree
- **THEN** the second run starts no Biome process

#### Scenario: A changed Biome config
- **WHEN** `biome.json` changes between two builds
- **THEN** the second build formats every module again

### Requirement: Copied files come from a reachable module
A file in a tool's `copy` list MUST come from the tool's own module or from a module that the tool's module reaches through `uses` in `module.json`, directly or through a used module. The build SHALL fail on any other `copy` entry, naming the file and the tool, and SHALL fail on a `copy` entry whose file does not exist, naming it.

#### Scenario: A file from the tool's own module
- **WHEN** the `hook-runtime` tool lists `hook-runtime/api/lib/config.mts`
- **THEN** the build accepts the entry

#### Scenario: A file reached through a used module
- **WHEN** the `commits` module uses `hook-runtime`, `hook-runtime` uses `telemetry`, and the `commits` tool lists `telemetry/api/lib/telemetry.mts`
- **THEN** the build accepts the entry

#### Scenario: A file from a module not reached
- **WHEN** the `commits` tool lists a file under `modules/verify-gate/api/` and neither `commits` nor any module it reaches uses `verify-gate`
- **THEN** the build exits non-zero and names the file and the tool `commits`

#### Scenario: A missing file
- **WHEN** a tool lists `hook-runtime/api/lib/absent.mts` and that file does not exist
- **THEN** the build exits non-zero and names the file

### Requirement: Tools are listed in the module manifest
Each tool SHALL have an entry under `tools` in its module's `module.json`, keyed by the tool's folder name under `modules/<module>/src/`, holding `skill`, the skill that ships it, and `copy`, the array of `api/` files copied into it. The `skill` MUST be a skill held in the same module's `skills/` folder; the build SHALL fail otherwise, naming the tool and the skill. No other file SHALL be read by the build as a list of tools; `src/build.json` no longer exists. Generated files such as the module map MAY show the tools.

#### Scenario: A tool without copied files
- **WHEN** `modules/execution/module.json` maps the tool `conductor` to `{"skill": "project-conductor", "copy": []}`
- **THEN** the build emits `modules/execution/src/conductor/` to `modules/execution/skills/project-conductor/assets/conductor/` with no copied file

#### Scenario: A tool names a skill of another module
- **WHEN** `modules/commits/module.json` maps the tool `commits` to the skill `agent-harness-verify-gate`, which `modules/verify-gate/skills/` holds
- **THEN** the build exits non-zero and names the tool and the skill
