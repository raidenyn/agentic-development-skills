# module-boundary-checks Specification

## Purpose

How `node scripts/modules.mts check` keeps the modules within their declared contracts: valid manifests and files, one owner per spec, imports and skill text that cross only into declared uses, links between skills that resolve in the published layout, no cycle among uses, true `misplaced` entries, and a list of known crossings that only shrinks against the verify base; and where the check runs.

## Requirements

### Requirement: Boundary check command
`node scripts/modules.mts check` SHALL read every module manifest, `modules/repo.json`, `modules/crossings.json`, the files under `modules/` and the folders under `openspec/specs/`, and SHALL exit non-zero when any rule of this capability fails, printing one line per finding that names the rule, the file and the target. It SHALL exit zero and print nothing else when every rule passes. It SHALL start no outside program other than `git`, and SHALL add no dependency to `package.json`.

#### Scenario: A clean tree
- **WHEN** the check runs on a tree where every rule passes
- **THEN** it exits zero

#### Scenario: Two findings
- **WHEN** two files each break a rule
- **THEN** the check exits non-zero and prints two lines, each naming its rule, file and target

### Requirement: Files and manifests are valid
The check SHALL fail on a file under `modules/` that is outside every module folder, other than `modules/repo.json` and `modules/crossings.json`; on a module folder without `module.json`; on a manifest or `modules/repo.json` that does not have exactly the fields and value types `module-structure` gives; on a manifest whose `name` differs from its folder; on a `uses`, `target` or `misplaced` value that names no module; and on an `offers.api` path that does not exist under the module's `api/`.

#### Scenario: A stray file
- **WHEN** `modules/notes.md` exists
- **THEN** the check fails and names `modules/notes.md`

#### Scenario: A use of an unknown module
- **WHEN** a manifest's `uses` names `reporting`, which has no folder
- **THEN** the check fails and names the manifest and `reporting`

### Requirement: Every spec has one owner
Every folder in `openspec/specs/` SHALL be listed in exactly one manifest's `specs` or in `modules/repo.json`. The check SHALL fail on a spec listed nowhere and on a spec listed twice. A listed spec SHALL exist: either as a folder in `openspec/specs/`, or as a pending capability, which is a `specs/<name>/spec.md` with an `## ADDED Requirements` section in an active change folder `openspec/changes/<change>/` (not under `openspec/changes/archive/`). The check SHALL fail on a listed spec that is neither.

#### Scenario: A new spec without an owner
- **WHEN** an archive adds `openspec/specs/new-thing/` and no manifest lists it
- **THEN** the check fails and names `new-thing`

#### Scenario: A capability added by an open change
- **WHEN** `modules/repo.json` lists `module-boundary-checks`, `openspec/specs/module-boundary-checks/` does not exist yet, and `openspec/changes/modularize-project/specs/module-boundary-checks/spec.md` has an `## ADDED Requirements` section
- **THEN** no finding is reported for it

#### Scenario: An abandoned capability
- **WHEN** a manifest lists `new-thing`, no folder `openspec/specs/new-thing/` exists, and no active change adds it
- **THEN** the check fails and names `new-thing`

#### Scenario: A spec claimed twice
- **WHEN** `hooked-rules` and `execution` both list `conductor-phase-stop`
- **THEN** the check fails and names both modules

### Requirement: Imports stay within declared uses
For every `.mts` file in a module, tests included, the check SHALL resolve every module specifier written as a string literal in an `import` declaration (`import type` included), an `export … from` declaration, and a dynamic `import()` whose argument is a string literal. A specifier computed at run time, and a file read, spawned or loaded by a path built at run time (such as a test loading a built asset), SHALL NOT be checked by this rule; the placement of tests in `module-structure` covers those. For each resolved specifier the check SHALL fail when the target lies in another module that the importing module does not list in `uses`, and when the target lies in another module and is not a file that module lists in `offers.api`. An import into top-level `tests/support/` SHALL pass from a module's `*.test.mts` files and from every file under its `tests/` folder, helpers included, and fail from its other files; an import into `scripts/` SHALL fail. Files of the repo group are not checked by this rule.

#### Scenario: An undeclared use
- **WHEN** a file of `commits` imports a file from `verify-gate`'s `api/` and `commits` does not use `verify-gate`
- **THEN** the check fails and names the file and `verify-gate`

#### Scenario: Past the public entry
- **WHEN** a file of `verify-gate` imports `modules/hook-runtime/src/hook-runtime/lib/runtime.mts`
- **THEN** the check fails, though `verify-gate` uses `hook-runtime`, because the target is not under `api/`

#### Scenario: An api file not offered
- **WHEN** a file of `verify-gate` imports `modules/hook-runtime/api/lib/lock.types.mts` and `hook-runtime`'s `offers.api` does not list `lib/lock.types.mts`
- **THEN** the check fails and names the file and the target

#### Scenario: A re-export of private code
- **WHEN** a file of `verify-gate` contains `export { x } from '../../../hook-runtime/src/hook-runtime/lib/runtime.mts';`
- **THEN** the check fails and names the file and the target

#### Scenario: A literal dynamic import
- **WHEN** a file of `commits` contains `await import('../../../verify-gate/api/lib/gate.mts')` and `commits` does not use `verify-gate`
- **THEN** the check fails and names the file and `verify-gate`

#### Scenario: A computed load of a built asset
- **WHEN** a test of `verify-gate` loads `opencode-adapter.mjs` from the built `hook-runtime` assets through `import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'opencode-adapter.mjs')).href)`
- **THEN** this rule reports nothing for it

#### Scenario: A module's helper uses a shared helper
- **WHEN** `modules/execution/tests/support/doc-fence.mts` imports `tests/support/temp.mts`
- **THEN** the check passes it

#### Scenario: A test helper
- **WHEN** a test of `commits` imports `tests/support/temp.mts`
- **THEN** the check passes it

### Requirement: Skill text names only used modules' skills
The check SHALL fail when a file in a skill folder, generated `assets/` excepted, contains the name of a skill owned by another module that the skill's module does not list in `uses`. The name SHALL match as a whole word, a hyphen counting as a word character, so `task-run` does not match inside `task-runner`.

#### Scenario: A named skill of an unused module
- **WHEN** `task-run`'s `SKILL.md` names `rfc-breakdown` and `execution` does not use `planning`
- **THEN** the check fails for that file and `planning`, unless the crossing is listed

#### Scenario: A longer word
- **WHEN** a skill file contains `task-runner` and no skill has that name
- **THEN** no finding is reported for `task-run`

#### Scenario: Onboarding names every skill
- **WHEN** `superspec-setup`'s files name `agent-harness-verify-gate`
- **THEN** no finding is reported, because `onboarding` uses every other module

### Requirement: Links between skills use the published layout
A relative link in a skill folder's markdown whose target is outside that skill folder SHALL be written for the published layout, where every skill folder is a sibling (`../<skill>/...` from the skill's root). The check SHALL resolve such a link to the named skill's folder in whatever module holds it, and SHALL fail when the target does not exist there; that failure SHALL NOT be accepted from the list of known crossings. A link whose resolved target is in another skill, the same module included, SHALL count as a crossing and fail unless it is listed. A link that resolves outside every skill folder SHALL fail.

#### Scenario: A link into another module's skill
- **WHEN** `task-run`'s `SKILL.md` links `../rfc-breakdown/SKILL.md`
- **THEN** the check resolves it to `modules/planning/skills/rfc-breakdown/SKILL.md`, finds it, and fails unless the crossing is listed

#### Scenario: A broken link
- **WHEN** a skill links `../task-publishing/missing.md`
- **THEN** the check fails, and a list entry for that link does not make it pass

#### Scenario: A link inside the skill
- **WHEN** a skill links `references/round.md` and the file exists in that skill folder
- **THEN** no finding is reported

### Requirement: Declared uses have no cycle
The check SHALL fail when the modules' `uses` contain a cycle, naming the modules of the cycle in order. The check SHALL NOT compare layers.

#### Scenario: A cycle
- **WHEN** `hooked-rules` uses `hook-runtime` and `hook-runtime` is edited to use `hooked-rules`
- **THEN** the check fails and names `hook-runtime` and `hooked-rules`

#### Scenario: A use within a layer
- **WHEN** `verify-gate` and `commits` are both in layer `checks` and one uses the other without a cycle
- **THEN** no finding is reported

### Requirement: Misplaced entries stay true
For every `misplaced` entry the check SHALL fail when the file does not exist, or when the entry has a `marker` and the file no longer contains that text, so an entry is removed in the change that moves the part.

#### Scenario: A moved file
- **WHEN** a later change moves a file named in `hooked-rules`'s `misplaced` to `execution` and leaves the entry
- **THEN** the check fails and names the entry

#### Scenario: A removed section
- **WHEN** a planning skill's "In a conductor run" section is removed and its entry stays
- **THEN** the check fails and names the entry

### Requirement: Known crossings are listed
`modules/crossings.json` SHALL hold a JSON object with one field, `crossings`, an array of entries, each with `rule` (`import`, `api`, `skill-name` or `link`), `file` (relative to the repository root), `target` (the skill name, link or import path found), `module` (the target module) and `removedBy` (the later change that removes it). The list SHALL be empty: `{"crossings": []}`. The format stays, and the shrink-only rule makes any new entry an error. The check SHALL pass a finding of the import, public-entry, skill-name or link rule that an entry matches by rule, file and target, SHALL fail on such a finding no entry matches, and SHALL fail on an entry that matches no finding. The list SHALL be produced by running the check, through `node scripts/modules.mts check --write-crossings`, which rewrites the file with the current findings of those four rules sorted by file, keeping `removedBy` of entries that stay; it SHALL leave a new entry's `removedBy` empty, and the check SHALL fail on an empty `removedBy`.

#### Scenario: No known crossing
- **WHEN** `node scripts/modules.mts check` runs on the merged tree
- **THEN** it passes and `modules/crossings.json` holds no entry

#### Scenario: A listed crossing
- **WHEN** `task-run`'s `SKILL.md` names `rfc-breakdown` and the list has that entry
- **THEN** no finding is reported for it

#### Scenario: A crossing that is gone
- **WHEN** a later change removes the name from `task-run`'s `SKILL.md` and leaves the entry
- **THEN** the check fails and names the stale entry

#### Scenario: A new entry without its owner
- **WHEN** `--write-crossings` adds an entry
- **THEN** its `removedBy` is empty and the check fails until it is filled

### Requirement: Crossings and misplaced entries only shrink
The check SHALL read `modules/crossings.json` and every manifest's `misplaced` as they are at the base commit and SHALL fail on an entry of the working tree that the base lacks, naming the entry. The base SHALL be `VERIFY_BASE` when it is set and not empty, otherwise the merge base of `HEAD` and `origin/main`, otherwise `HEAD`. When the base has no `modules/crossings.json`, the working tree's lists SHALL be the baseline and this rule SHALL pass. No flag or setting SHALL skip this rule. An entry is matched by its rule, file and target for crossings, and by path, target and marker for misplaced entries; `removedBy` and `reason` are not compared.

#### Scenario: The baseline
- **WHEN** the check runs on the change that creates `modules/crossings.json`
- **THEN** the shrink-only rule passes

#### Scenario: An added crossing
- **WHEN** a branch adds an entry to `modules/crossings.json` that the base lacks
- **THEN** the check fails and names the entry

#### Scenario: A substituted entry
- **WHEN** a branch removes one entry and adds a different one, keeping the count
- **THEN** the check fails and names the added entry

#### Scenario: A removed crossing
- **WHEN** a branch removes a crossing from the skill and its entry from the list
- **THEN** the check passes

### Requirement: Where the boundary check runs
`pnpm run check` SHALL run the boundary check as `check:modules`, and the verify command SHALL select it as `code-quality-checks` says. CI SHALL run it with the pull request's base branch fetched, so the shrink-only rule compares against it.

#### Scenario: Local full check
- **WHEN** `pnpm run check` runs and a module imports past another's `api/`
- **THEN** it fails at `check:modules`

#### Scenario: CI
- **WHEN** a pull request adds an entry to `modules/crossings.json`
- **THEN** the CI check job fails
