## MODIFIED Requirements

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

### Requirement: Rule files are collected into the hooked-rules tool
The build SHALL copy every `modules/<module>/rules/<name>.md` byte for byte to `rules/<name>.md` inside the built `hooked-rules` tool (`dist/skills/<skill>/assets/hooked-rules/rules/`, `<skill>` being the `skill` of the `hooked-rules` tool entry, today `harness-setup`). It SHALL fail, naming the file, when no manifest has a `hooked-rules` tool, when the file's module is neither `hooked-rules` nor a module that reaches `hooked-rules` through `uses`, when two modules hold a rule with the same name, when `<name>` is not lowercase `a-z`, `0-9` and single hyphens, and when a `rules/` folder holds anything other than regular `.md` files. The `hooked-rules` module SHALL list an extension point named `rules` in `offers.extensionPoints`.

#### Scenario: A rule from another module
- **WHEN** `modules/execution/rules/conductor-run.md` exists and `execution` uses `hooked-rules`
- **THEN** the build writes `dist/skills/harness-setup/assets/hooked-rules/rules/conductor-run.md` with identical bytes

#### Scenario: No tool to ship the rules
- **WHEN** a module holds `rules/a.md` and no `module.json` has a `hooked-rules` tool entry
- **THEN** the build exits non-zero and names the rule file

#### Scenario: A module that does not reach hooked-rules
- **WHEN** `modules/telemetry/rules/x.md` exists and `telemetry` does not reach `hooked-rules` through `uses`
- **THEN** the build exits non-zero and names `modules/telemetry/rules/x.md`

#### Scenario: Two rules with one name
- **WHEN** `modules/commits/rules/a.md` and `modules/execution/rules/a.md` both exist
- **THEN** the build exits non-zero and names both files
