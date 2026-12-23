# harness-source-build Specification

## Purpose

How the TypeScript source of the shipped agent-harness tools, in each module's `src/`, becomes the plain, dependency-free `.mjs` files built into `dist/skills/<skill>/assets/`, which git does not track: the output mapping, the `api/` files each module manifest copies into a tool, what the emitted files may import, and their generated header and layout.

## Requirements

### Requirement: Source location and output mapping
Shipped harness code SHALL be written as `.mts` files under `modules/<module>/src/<tool>/`. `node scripts/build.mts` SHALL emit each `modules/<module>/src/<tool>/<rel>.mts` to `dist/skills/<skill>/assets/<tool>/<rel>.mjs` under the repository root, where `<skill>` is the tool's `skill` value in that entry, except a test file (`*.test.mts`), which SHALL NOT produce an output file. A `.json` file under `modules/<module>/src/<tool>/` SHALL be copied to the same relative path byte for byte. A folder under `modules/<module>/src/` without a `tools` entry in that module's `module.json` SHALL fail the build (Requirement: Tools are listed in the module manifest).

#### Scenario: A module is emitted
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/runtime.mts` exists and `modules/hook-runtime/module.json` maps the tool `hook-runtime` to the skill `harness-setup`
- **THEN** the build writes `dist/skills/harness-setup/assets/hook-runtime/lib/runtime.mjs`

#### Scenario: A colocated test is not emitted
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/runtime.test.mts` exists
- **THEN** no `runtime.test.mjs` exists under `dist/skills/harness-setup/assets/`

#### Scenario: A data file is copied
- **WHEN** `modules/hook-runtime/src/hook-runtime/tool.json` exists
- **THEN** the build writes `dist/skills/harness-setup/assets/hook-runtime/tool.json` with identical bytes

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
- **WHEN** `modules/rule-engine/src/rule-engine/handler.mts` contains `import type { HarnessEvent } from '../../../hook-runtime/api/lib/handler.types.mts';` and the `rule-engine` tool's `copy` does not list `handler.types.mts`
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
- **THEN** no `handler.types.mjs` exists under any `dist/skills/*/assets/` folder

### Requirement: Emitted files keep the source's readability
An emitted file SHALL keep the comments and the blank lines between statements of its source, SHALL be formatted with the repository's Biome configuration, and SHALL start with one line stating that it is generated, naming its source path and telling the reader not to edit it.

#### Scenario: Header
- **WHEN** `modules/verify-gate/src/verify-gate/lib/gate.mts` is built
- **THEN** the first line of `assets/verify-gate/lib/gate.mjs` is `// Generated from modules/verify-gate/src/verify-gate/lib/gate.mts by scripts/build.mts. Do not edit.`

#### Scenario: Layout survives
- **WHEN** a source function has a comment and a blank line between two statements
- **THEN** the emitted function has the same comment and a blank line in the same place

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
- **WHEN** `node scripts/build.mts` runs twice on an unchanged tree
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
Each tool SHALL have an entry under `tools` in its module's `module.json`, keyed by the tool's folder name under `modules/<module>/src/`, holding `skill`, the skill that ships it, and `copy`, the array of `api/` files copied into it. The `skill` MUST be a skill held in the `skills/` folder of the tool's own module or of a module whose `uses` lists the tool's module directly; the build SHALL fail otherwise, naming the tool and the skill. A skill MAY ship several tools. No other file SHALL be read by the build as a list of tools; `src/build.json` no longer exists. Generated files such as the module map MAY show the tools.

#### Scenario: A tool without copied files
- **WHEN** `modules/execution/module.json` maps the tool `conductor` to `{"skill": "project-conductor", "copy": []}`
- **THEN** the build emits `modules/execution/src/conductor/` to `dist/skills/project-conductor/assets/conductor/` with no copied file

#### Scenario: A tool ships from a skill of a module that uses it
- **WHEN** `modules/commits/module.json` maps the tool `commits` to the skill `harness-setup`, which `modules/onboarding/skills/` holds, and `onboarding` lists `commits` in `uses`
- **THEN** the build emits `modules/commits/src/commits/` to `dist/skills/harness-setup/assets/commits/`

#### Scenario: A tool names a skill of another module
- **WHEN** `modules/commits/module.json` maps the tool `commits` to the skill `agent-harness-verify-gate`, which `modules/verify-gate/skills/` holds, and `verify-gate` does not list `commits` in `uses`
- **THEN** the build exits non-zero and names the tool and the skill

### Requirement: Built skills are complete and not tracked
`node scripts/build.mts` SHALL write, for every skill folder `modules/<module>/skills/<skill>/`, a folder `dist/skills/<skill>/` that holds a byte-for-byte copy of every file of the skill folder (no dotfile, no symlink) and, under `assets/<tool>/`, every tool the manifests give to that skill. The build SHALL make `dist/skills/` equal to what the current sources give: it SHALL delete a file or folder there that the sources no longer produce, and a second run on the same tree SHALL change no file. `dist/` SHALL be listed in `.gitignore`, and no file under `dist/` or under `modules/*/skills/*/assets/<tool>/` for a manifest tool SHALL be tracked. The build SHALL fail, naming the path, when a skill's source folder holds a path under `assets/` that a tool of that skill would also produce. `node scripts/build.mts` SHALL accept no `--check` option. No skill file SHALL tell a reader to run a built tool from `modules/<module>/skills/<skill>/assets/`: a skill names its tool by its path inside the skill's own installed folder.

#### Scenario: A skill without a tool
- **WHEN** the build runs and `modules/planning/skills/feature-rfc/` holds `SKILL.md` and `references/rfc-template.md`
- **THEN** `dist/skills/feature-rfc/SKILL.md` and `dist/skills/feature-rfc/references/rfc-template.md` exist with identical bytes

#### Scenario: A skill with a tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/SKILL.md` and `dist/skills/harness-setup/assets/verify-gate/cli.mjs` both exist, and `dist/skills/agent-harness-verify-gate/` holds `SKILL.md` and no `assets/`

#### Scenario: A removed source file
- **WHEN** a source file that nothing imports, `modules/verify-gate/src/verify-gate/lib/unused.mts`, was built and is then deleted, and the build runs
- **THEN** `dist/skills/harness-setup/assets/verify-gate/lib/unused.mjs` no longer exists

#### Scenario: Nothing built is tracked
- **WHEN** `git ls-files dist 'modules/*/skills/*/assets/*/*.mjs'` runs on the merged tree
- **THEN** it prints nothing

#### Scenario: The conductor's commands
- **WHEN** the references of the `project-conductor` skill are searched for `modules/execution/skills/project-conductor/assets`
- **THEN** no match is found, and each command is written as `node <skill>/assets/conductor/cli.mjs`

#### Scenario: Deterministic output
- **WHEN** the build runs twice on the same tree
- **THEN** the second run changes no file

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
