## MODIFIED Requirements

### Requirement: Source location and output mapping
Shipped harness code SHALL be written as `.mts` files under `modules/<module>/src/<tool>/`. `node scripts/build.mts` SHALL emit each `modules/<module>/src/<tool>/<rel>.mts` to `dist/skills/<skill>/assets/<tool>/<rel>.mjs` under the repository root, where `<skill>` is the tool's `skill` value in that entry, except a test file (`*.test.mts`), which SHALL NOT produce an output file. A `.json` file under `modules/<module>/src/<tool>/` SHALL be copied to the same relative path byte for byte. A folder under `modules/<module>/src/` without a `tools` entry in that module's `module.json` SHALL fail the build (Requirement: Tools are listed in the module manifest).

#### Scenario: A module is emitted
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/runtime.mts` exists and `modules/hook-runtime/module.json` maps the tool `hook-runtime` to the skill `agent-harness-hook-runtime`
- **THEN** the build writes `dist/skills/agent-harness-hook-runtime/assets/hook-runtime/lib/runtime.mjs`

#### Scenario: A colocated test is not emitted
- **WHEN** `modules/hook-runtime/src/hook-runtime/lib/runtime.test.mts` exists
- **THEN** no `runtime.test.mjs` exists under `dist/skills/agent-harness-hook-runtime/assets/`

#### Scenario: A data file is copied
- **WHEN** `modules/hook-runtime/src/hook-runtime/tool.json` exists
- **THEN** the build writes `dist/skills/agent-harness-hook-runtime/assets/hook-runtime/tool.json` with identical bytes

#### Scenario: A tool is missing from the manifest
- **WHEN** a folder `modules/commits/src/new-tool/` exists and `modules/commits/module.json` has no `tools` entry for `new-tool`
- **THEN** the build exits non-zero and names the folder

### Requirement: Type-only files are not emitted
A source file named `*.types.mts` SHALL NOT produce an output file.

#### Scenario: Contract types
- **WHEN** `modules/hook-runtime/api/lib/handler.types.mts` exists
- **THEN** no `handler.types.mjs` exists under any `dist/skills/*/assets/` folder

### Requirement: Formatting is cached
`scripts/build.mts` SHALL cache each module's Biome output under `node_modules/.cache/build-format`, keyed by the module's stripped and rewritten text, the path Biome is given, the contents of `biome.json`, the installed Biome version and the Biome binary's size and modification time. A cache entry that cannot be read SHALL be treated as a miss, and a cache that cannot be written SHALL NOT fail the build.

#### Scenario: A warm build check
- **WHEN** `node scripts/build.mts` runs twice on an unchanged tree
- **THEN** the second run starts no Biome process

#### Scenario: A changed Biome config
- **WHEN** `biome.json` changes between two builds
- **THEN** the second build formats every module again

### Requirement: Tools are listed in the module manifest
Each tool SHALL have an entry under `tools` in its module's `module.json`, keyed by the tool's folder name under `modules/<module>/src/`, holding `skill`, the skill that ships it, and `copy`, the array of `api/` files copied into it. The `skill` MUST be a skill held in the same module's `skills/` folder; the build SHALL fail otherwise, naming the tool and the skill. No other file SHALL be read by the build as a list of tools; `src/build.json` no longer exists. Generated files such as the module map MAY show the tools.

#### Scenario: A tool without copied files
- **WHEN** `modules/execution/module.json` maps the tool `conductor` to `{"skill": "project-conductor", "copy": []}`
- **THEN** the build emits `modules/execution/src/conductor/` to `dist/skills/project-conductor/assets/conductor/` with no copied file

#### Scenario: A tool names a skill of another module
- **WHEN** `modules/commits/module.json` maps the tool `commits` to the skill `agent-harness-verify-gate`, which `modules/verify-gate/skills/` holds
- **THEN** the build exits non-zero and names the tool and the skill

## ADDED Requirements

### Requirement: Built skills are complete and not tracked
`node scripts/build.mts` SHALL write, for every skill folder `modules/<module>/skills/<skill>/`, a folder `dist/skills/<skill>/` that holds a byte-for-byte copy of every file of the skill folder (no dotfile, no symlink) and, under `assets/<tool>/`, every tool the manifests give to that skill. The build SHALL make `dist/skills/` equal to what the current sources give: it SHALL delete a file or folder there that the sources no longer produce, and a second run on the same tree SHALL change no file. `dist/` SHALL be listed in `.gitignore`, and no file under `dist/` or under `modules/*/skills/*/assets/<tool>/` for a manifest tool SHALL be tracked. The build SHALL fail, naming the path, when a skill's source folder holds a path under `assets/` that a tool of that skill would also produce. `node scripts/build.mts` SHALL accept no `--check` option. No skill file SHALL tell a reader to run a built tool from `modules/<module>/skills/<skill>/assets/`: a skill names its tool by its path inside the skill's own installed folder.

#### Scenario: A skill without a tool
- **WHEN** the build runs and `modules/planning/skills/feature-rfc/` holds `SKILL.md` and `references/rfc-template.md`
- **THEN** `dist/skills/feature-rfc/SKILL.md` and `dist/skills/feature-rfc/references/rfc-template.md` exist with identical bytes

#### Scenario: A skill with a tool
- **WHEN** the build runs
- **THEN** `dist/skills/agent-harness-verify-gate/SKILL.md` and `dist/skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs` both exist

#### Scenario: A removed source file
- **WHEN** a source file that nothing imports, `modules/verify-gate/src/verify-gate/lib/unused.mts`, was built and is then deleted, and the build runs
- **THEN** `dist/skills/agent-harness-verify-gate/assets/verify-gate/lib/unused.mjs` no longer exists

#### Scenario: Nothing built is tracked
- **WHEN** `git ls-files dist 'modules/*/skills/*/assets/*/*.mjs'` runs on the merged tree
- **THEN** it prints nothing

#### Scenario: The conductor's commands
- **WHEN** the references of the `project-conductor` skill are searched for `modules/execution/skills/project-conductor/assets`
- **THEN** no match is found, and each command is written as `node <skill>/assets/conductor/cli.mjs`

#### Scenario: Deterministic output
- **WHEN** the build runs twice on the same tree
- **THEN** the second run changes no file

### Requirement: Rule files are collected into the hooked-rules tool
The build SHALL copy every `modules/<module>/rules/<name>.md` byte for byte to `rules/<name>.md` inside the built `hooked-rules` tool (`dist/skills/agent-harness-hooked-rules/assets/hooked-rules/rules/`). It SHALL fail, naming the file, when the file's module is neither `hooked-rules` nor a module that reaches `hooked-rules` through `uses`, when two modules hold a rule with the same name, when `<name>` is not lowercase `a-z`, `0-9` and single hyphens, and when a `rules/` folder holds anything other than regular `.md` files. The `hooked-rules` module SHALL list an extension point named `rules` in `offers.extensionPoints`.

#### Scenario: A rule from another module
- **WHEN** `modules/execution/rules/conductor-run.md` exists and `execution` uses `hooked-rules`
- **THEN** the build writes `dist/skills/agent-harness-hooked-rules/assets/hooked-rules/rules/conductor-run.md` with identical bytes

#### Scenario: A module that does not reach hooked-rules
- **WHEN** `modules/telemetry/rules/x.md` exists and `telemetry` does not reach `hooked-rules` through `uses`
- **THEN** the build exits non-zero and names `modules/telemetry/rules/x.md`

#### Scenario: Two rules with one name
- **WHEN** `modules/commits/rules/a.md` and `modules/execution/rules/a.md` both exist
- **THEN** the build exits non-zero and names both files

## REMOVED Requirements

### Requirement: Built output is committed and drift is detected

**Reason**: The built files are no longer tracked, so there is no committed output that can drift from the source.

**Migration**: Run `pnpm run build` where `pnpm run build:check` ran; `pnpm run check` and `pnpm run test:integration` build before they test, and the verify command builds when a build input changes (Requirement: Built skills are complete and not tracked).
