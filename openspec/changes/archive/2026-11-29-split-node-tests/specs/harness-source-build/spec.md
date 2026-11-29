## ADDED Requirements

### Requirement: Source loads without a build
Every relative import in a `.mts` file under `src/` SHALL name a file that exists at that path, so Node can load the source without a build or a resolver hook. The type check SHALL NOT merge folders with `rootDirs`.

#### Scenario: The source loads in plain Node
- **WHEN** `node -e "import('./src/hook-runtime/lib/supervisor.mts')"` runs on Node 24
- **THEN** it exits 0

## MODIFIED Requirements

### Requirement: Source location and output mapping
Shipped harness code SHALL be written as `.mts` files under `src/<tool>/`. `node scripts/build.mts` SHALL emit each `src/<tool>/<rel>.mts` to `skills/<skill>/assets/<tool>/<rel>.mjs`, where `<skill>` is the tool's `skill` value in `src/build.json`, except a test file (`*.test.mts`), which SHALL NOT produce an output file. A `.json` file under `src/<tool>/` SHALL be copied to the same relative path byte for byte.

#### Scenario: A module is emitted
- **WHEN** `src/hook-runtime/lib/runtime.mts` exists and `src/build.json` maps `hook-runtime` to `agent-harness-hook-runtime`
- **THEN** the build writes `skills/agent-harness-hook-runtime/assets/hook-runtime/lib/runtime.mjs`

#### Scenario: A colocated test is not emitted
- **WHEN** `src/hook-runtime/lib/runtime.test.mts` exists
- **THEN** no `runtime.test.mjs` exists under `skills/agent-harness-hook-runtime/assets/`, and `node scripts/build.mts --check` reports nothing for it

#### Scenario: A data file is copied
- **WHEN** `src/hook-runtime/tool.json` exists
- **THEN** the build writes `skills/agent-harness-hook-runtime/assets/hook-runtime/tool.json` with identical bytes

#### Scenario: A tool is missing from the manifest
- **WHEN** a folder `src/new-tool/` exists and `src/build.json` has no entry for `new-tool`
- **THEN** the build exits non-zero and names the folder

### Requirement: Shared files have one source
A file listed in a tool's `shared` array in `src/build.json` SHALL be read from `src/shared/<rel>` and emitted to `<rel>` (with `.mjs`) inside every tool that lists it. Source under `src/<tool>/` SHALL import a shared file by its real relative path, and the build SHALL rewrite that specifier to the emitted file inside the same tool. The build SHALL fail when a tool imports a shared file it does not list, and when a shared file and a tool's own file map to the same output path.

#### Scenario: One source, two outputs
- **WHEN** both tools list `lib/config.mts` as shared
- **THEN** both `assets/hook-runtime/lib/config.mjs` and `assets/verify-gate/lib/config.mjs` are written and are byte-identical

#### Scenario: A shared import is rewritten
- **WHEN** `src/hook-runtime/lib/supervisor.mts` contains `import { writeJsonAtomic } from '../../shared/lib/state.mts';`
- **THEN** the emitted `assets/hook-runtime/lib/supervisor.mjs` contains `import { writeJsonAtomic } from './state.mjs';`

#### Scenario: An unlisted shared file
- **WHEN** a file under `src/verify-gate/` imports `../shared/lib/other.mts` and `verify-gate` does not list `lib/other.mts`
- **THEN** the build exits non-zero and names the importing file and the specifier `../shared/lib/other.mts`, even when `src/verify-gate/lib/other.mts` also exists

#### Scenario: Path collision
- **WHEN** `src/verify-gate/lib/config.mts` exists and `verify-gate` also lists `lib/config.mts` as shared
- **THEN** the build exits non-zero and names the colliding output path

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
- **WHEN** a source file under `src/` imports `typescript`
- **THEN** the build exits non-zero and names the file and the specifier

#### Scenario: One tool imports the other's file
- **WHEN** `src/verify-gate/handler.mts` imports `../hook-runtime/lib/runtime.mts`
- **THEN** the build exits non-zero, because `lib/runtime.mjs` is not emitted into `verify-gate`

#### Scenario: Harness tests on the oldest supported Node
- **WHEN** `node --run test:tools` runs on Node 24.0.0 with no `pnpm install --frozen-lockfile`
- **THEN** every test passes, including the build smoke test against the emitted files
