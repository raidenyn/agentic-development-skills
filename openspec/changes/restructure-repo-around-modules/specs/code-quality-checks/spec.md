## MODIFIED Requirements

### Requirement: Strict type check of TypeScript source
`pnpm run typecheck` SHALL type-check every `.mts` file under `modules/`, `scripts/` and `tests/`, tests included, in strict mode without emitting files. It SHALL exit non-zero on any type error. Node's own types SHALL come from `@types/node` pinned to major 24, the oldest Node the shipped tools support.

#### Scenario: A type error in shipped source
- **WHEN** a function in `modules/hook-runtime/src/hook-runtime/lib/runtime.mts` is called with a number where its parameter is typed `string`
- **THEN** `pnpm run typecheck` exits non-zero and names the file and line

#### Scenario: An untyped parameter
- **WHEN** a function under `modules/` has a parameter with no type and no default
- **THEN** `pnpm run typecheck` exits non-zero

#### Scenario: An untyped parameter in a test
- **WHEN** a helper under `tests/integrations/` has a parameter with no type and no default
- **THEN** `pnpm run typecheck` exits non-zero

#### Scenario: Generated files are not checked
- **WHEN** `pnpm run typecheck` runs
- **THEN** no file under `dist/skills/*/assets/` or `.agents/harness/` is part of the check

### Requirement: Lint and format with one tool
`pnpm run lint` SHALL run Biome's lint and format check over `modules/`, `scripts/`, `tests/`, `contracts/`, `.agents/hooked-rules/`, `README.md` and `CLAUDE.md`, Markdown included, and exit non-zero on any finding. `pnpm run format` SHALL apply the fixes over the same paths. Neither SHALL read or write files under `dist/`, `.agents/harness/`, `openspec/`, `tests/**/fixtures/` or `modules/*/tests/**/fixtures/`, nor the root `AGENTS.md`, `contracts/harness-events/contract.json`, `modules/*/skills/*/templates/`. Formatting SHALL NOT format frontmatter, or the code inside a fenced block with the formatter of its language. Markdown's own layout MAY be normalized: fence markers, line endings, and the indentation and trailing spaces of a fence that is indented or inside a list.

#### Scenario: A badly formatted file
- **WHEN** a file under `modules/` uses double quotes and four-space indentation
- **THEN** `pnpm run lint` exits non-zero, and after `pnpm run format` it exits 0

#### Scenario: Generated files are left alone
- **WHEN** `pnpm run format` runs
- **THEN** no file under `dist/` or `.agents/harness/` changes

#### Scenario: Badly formatted Markdown
- **WHEN** a `SKILL.md` has a table whose columns are not aligned
- **THEN** `pnpm run lint` exits non-zero, and after `pnpm run format` it exits 0

#### Scenario: Frontmatter and code blocks survive formatting
- **WHEN** `pnpm run format` runs on a Markdown file with LF line endings whose frontmatter holds a regular expression with `*` and whose body has an unindented fenced example that starts with `---`
- **THEN** the frontmatter and the lines between the fence markers are byte for byte what they were

#### Scenario: Files whose layout a program reads
- **WHEN** `pnpm run format` runs
- **THEN** the root `AGENTS.md`, `contracts/harness-events/contract.json` and the files under `modules/*/skills/*/templates/` do not change

### Requirement: One command runs every Node check
`pnpm run check` SHALL run, in order, the build, the boundary check (`pnpm run check:modules`, which runs `node scripts/modules.mts check`), the type check, lint, the tests and the harness event contract check (`node scripts/harness-contract.mts check`), and SHALL stop at the first failure. The build SHALL run once at the start; the test step of `pnpm run check` MAY build again, and that second build changes no file.

#### Scenario: Stale build output
- **WHEN** a file under `modules/*/src/` was edited and the build was not run
- **THEN** `pnpm run check` builds first, and the tests run against the edited source

#### Scenario: Everything is clean
- **WHEN** the tree has no findings
- **THEN** `pnpm run check` exits 0

#### Scenario: Unacknowledged contract change
- **WHEN** a fingerprinted contract file (the contract, an example body, a contract test, the guard, or a fixture those tests read) changed and was not acknowledged
- **THEN** `pnpm run check` fails at the contract check, after the tests

#### Scenario: A failing boundary check
- **WHEN** the build passes and `node scripts/modules.mts check` exits non-zero
- **THEN** `pnpm run check` fails at the boundary check, before the type check

### Requirement: The verify gate runs the checks
`scripts/verify.mts` SHALL read `VERIFY_CHANGED_FILES` for `task` and `turn-end` and `VERIFY_FILE` for `edit`, and run only the checks those paths select (Requirement: The verify gate runs related tests). `pnpm run check` SHALL remain the full local check.

#### Scenario: Docs-only turn end
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and the changed list contains only an `openspec/` document that is no instruction file and lies outside `openspec/specs/` and outside the `specs/` folder of an active change
- **THEN** it runs no check and exits 0

#### Scenario: Turn end with a source change
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and the changed list contains `modules/verify-gate/src/verify-gate/lib/tree.mts`
- **THEN** it runs the related unit tests, no integration test, and does not run `pnpm run check`

#### Scenario: README-only turn end
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and the changed list contains only `README.md`, whose table is not aligned
- **THEN** it runs Biome and no other check, and exits 1, with or without a pass record

### Requirement: The verify gate runs the checks: edit trigger
On an edit trigger it SHALL run Biome on an edited `.mts`, `.mjs` or `.md` file that `pnpm run lint` covers, SHALL run the build when the edited file is under `modules/*/src/` or `modules/*/api/` or is a `module.json`, SHALL run the build, and for a file under `dist/` no other check and no test, when it is a file under `dist/` or `scripts/build.mts`, SHALL run the boundary check when the edited file is under `modules/` (Requirement: The verify gate runs the boundary check), and SHALL run only the related unit tests. On an edit trigger it SHALL capture each check's output and print it only when that check fails, so a passing edit run prints nothing.

#### Scenario: Edit of a shipped source file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=modules/verify-gate/src/verify-gate/lib/run.mts`
- **THEN** it runs Biome on that file, `node scripts/build.mts`, `node scripts/modules.mts check`, and only the unit tests whose imports reach that file

#### Scenario: Edit of a generated file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` under `dist/skills/agent-harness-verify-gate/assets/`
- **THEN** it runs `node scripts/build.mts`, which writes the file again from its source, and no other check

#### Scenario: Edit of a Markdown file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=README.md`
- **THEN** it runs Biome on that file and no test

#### Scenario: Edit of a Markdown file Biome skips
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=AGENTS.md`
- **THEN** it runs no Biome check, and the pointer check and the instruction-file check still run

#### Scenario: Edit of a generated JSON file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` is a `tool.json` under `dist/skills/` that was overwritten with invalid JSON
- **THEN** it does not stop on the invalid JSON: it runs `node scripts/build.mts`, which writes the file again from its source, and exits 0

#### Scenario: Passing edit prints nothing
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and every check for `VERIFY_FILE` passes after printing a summary
- **THEN** it exits 0 and prints nothing to stdout or stderr

#### Scenario: Failing edit check prints its output
- **WHEN** a check for `VERIFY_FILE` exits non-zero after printing a diagnostic
- **THEN** the verify command prints that check's output and the `verify: failed` line, and exits 1

### Requirement: CI runs the checks
The `Validate skills` workflow SHALL run the build, the type check and lint after `pnpm install --frozen-lockfile` and before `pnpm test`, on the Node version in `.nvmrc`, and SHALL run the boundary check (`pnpm run check:modules`) after it has fetched the base branch. A `build` job SHALL build on the Node version in `.nvmrc` after `pnpm install --frozen-lockfile` and upload `dist/skills/` as a workflow artifact. The Node 24.0.0 job SHALL need that job, download the artifact into `dist/skills/`, install nothing, and run `node --run test:tools`.

#### Scenario: A pull request with stale build output
- **WHEN** a pull request changes `modules/*/src/`
- **THEN** the `validate` job builds before the tests, so no stale output is tested, and fails at the build step when the build rejects a file

#### Scenario: Tests on the oldest supported Node
- **WHEN** the `Validate skills` workflow runs on a pull request
- **THEN** a job runs `node --run test:tools` on Node 24.0.0 against the built skills the `build` job uploaded, with no pnpm setup and no install step, and fails if any test fails

### Requirement: The verify gate runs related tests: changed paths on task and turn end
On `task` and `turn-end`, the plan SHALL hold the unit and integration tests that reach a changed path (the command runs the unit tests of the plan only) through: relative imports in `.mts` files; the source of each built file under `dist/skills/*/assets/`; and the `ASSETS.<tool>` paths in a test or helper, including a path inside a template interpolation. The planner SHALL work out which source gives which built file from the module manifests and the source tree, as the build does, and SHALL NOT read `dist/`: the plan is the same whether `dist/` is missing, stale or current. The planner SHALL NOT fail where the build would, for example on a `copy` entry whose file is gone: it skips what it cannot map. A changed path that no longer exists SHALL select conservatively, without the manifests' `copy` lists: under `modules/<m>/src/<tool>/`, every test that loads a tool of module `<m>`; under `modules/<m>/api/`, every test that loads a tool of `<m>` or of a module that reaches `<m>` through `uses`, directly or through other modules, as the build allows a `copy` from any module so reached. A run-time edge to a built file (Requirement: The verify gate runs related tests: module loads at run time) SHALL hold whether or not the file exists. The verify command runs no test that reads `dist/`, so it SHALL NOT build before it plans.

#### Scenario: No built folder
- **WHEN** `dist/` does not exist and the changed list contains `modules/verify-gate/src/verify-gate/lib/tree.mts`
- **THEN** the plan is the one a tree with a current `dist/` gives

#### Scenario: A deleted source file
- **WHEN** the changed list contains `modules/verify-gate/src/verify-gate/lib/gone.mts`, which no longer exists
- **THEN** the plan includes every integration test that loads the `verify-gate` tool

#### Scenario: A deleted api file still named by a manifest
- **WHEN** the changed list contains `modules/hook-runtime/api/lib/gone.mts`, which no longer exists and which a `copy` list still names
- **THEN** planning does not fail, and the plan includes the tests of every tool of `hook-runtime` and of the modules that use it

#### Scenario: A deleted api file of a module used through another
- **WHEN** the changed list contains a deleted file under `modules/telemetry/api/`, and no `copy` list names it any more
- **THEN** the plan includes the tests of the `commits` tool, which reaches `telemetry` through `hook-runtime`

#### Scenario: The commits edge without a build
- **WHEN** `dist/` does not exist and the changed list contains `modules/commits/src/commits/lib/lint.mts`
- **THEN** the plan includes `scripts/skills/commit-msg.test.mts`

#### Scenario: Changed source selects its generated copy's tests
- **WHEN** the changed list contains `modules/verify-gate/src/verify-gate/lib/tree.mts`
- **THEN** the plan includes `modules/verify-gate/tests/integration/tree.test.mts`, and does not include `modules/verify-gate/tests/integration/run.test.mts` unless that test's imports also reach the changed file

#### Scenario: An ASSETS path in a template interpolation
- **WHEN** a test contains `` join(ASSETS.verifyGate, 'lib', 'tree.mjs') `` inside a template interpolation
- **THEN** the test depends on the generated `tree.mjs` and so on `modules/verify-gate/src/verify-gate/lib/tree.mts`

#### Scenario: A skill tooling module
- **WHEN** the changed list contains `scripts/skills/pages.mts`, which `scripts/skills.mts` imports
- **THEN** the plan includes `scripts/skills/pages.test.mts`, `scripts/skills.test.mts` and `tests/integrations/scripts/skills.test.mts`, and no `python3` command

### Requirement: The verify gate runs related tests: module loads at run time
A runtime module load the static scanner cannot see SHALL be listed as an explicit edge: `modules/hook-runtime/src/hook-runtime/lib/supervisor.mts` to `modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts`, `modules/hook-runtime/src/hook-runtime/lib/send-start.mts` to `modules/hook-runtime/src/hook-runtime/send.mts`, `tests/support/source-tool.mts` to `modules/hooked-rules/src/hooked-rules/handler.mts` and `modules/verify-gate/src/verify-gate/handler.mts`, and both `scripts/skills/commit-msg.mts` and `tests/integrations/scripts/skills.test.mts` to `dist/skills/agent-harness-commits/assets/commits/cli.mjs`, the built asset whose copy in `.agents/harness/commits/` they load or run. Every module path built at run time (`new URL`, `pathToFileURL`, `new Worker(path)`, or a path written into a spawned script) SHALL be added to that list.

#### Scenario: A worker loaded at run time
- **WHEN** the changed list contains `modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts`, which `supervisor.mts` loads through `new URL`
- **THEN** the plan includes `modules/hook-runtime/src/hook-runtime/lib/supervisor.test.mts`

#### Scenario: A handler loaded by the source-tool helper
- **WHEN** the changed list contains `modules/hooked-rules/src/hooked-rules/handler.mts`, which `tests/support/source-tool.mts` copies at run time
- **THEN** the plan includes `tests/support/source-tool.test.mts`

#### Scenario: The copied commit validator
- **WHEN** the changed list contains `modules/commits/src/commits/lib/lint.mts`
- **THEN** the plan includes `scripts/skills/commit-msg.test.mts`, `scripts/skills.test.mts` and `tests/integrations/scripts/skills.test.mts`

### Requirement: The verify gate runs related tests: Markdown and skill files
A changed Markdown file that `pnpm run lint` covers SHALL run Biome on that file; a changed `modules/*/skills/**` path or `.claude-plugin/marketplace.json` SHALL run `node scripts/skills.mts validate`; a changed path under `modules/<module>/skills/<name>/` SHALL also run the unit test `modules/<module>/tests/unit/<name>.test.mts` when that file exists; `AGENTS.md` and `.agents/hooked-rules/*.md` SHALL run the pointer check; an instruction path (a file named `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md` at any depth, including under `openspec/` and `modules/`, or `.agents/harness.json`, or any path under `.agents/harness/instruction-files/`, `.agents/rules/` or `.claude/`) SHALL also run the instruction-file check (`node .agents/harness/instruction-files/cli.mjs lint`); a path under `modules/` and any path under `openspec/specs/` or an active change's `specs/` folder SHALL also run the boundary check (Requirement: The verify gate runs the boundary check); other Markdown and other `openspec/**` paths SHALL run no further check.

#### Scenario: Docs-only change
- **WHEN** the changed list contains `modules/planning/skills/feature-rfc/SKILL.md`, or `AGENTS.md`, or only `README.md`
- **THEN** the plan contains `node scripts/skills.mts validate`, Biome on that file and `node scripts/modules.mts check`, or the pointer check and the instruction-file check, or Biome on that file alone, respectively, and no test

#### Scenario: A skill with a content test
- **WHEN** the changed list contains `modules/telemetry/skills/agent-harness-telemetry/references/events.md` and `modules/telemetry/tests/unit/agent-harness-telemetry.test.mts` exists
- **THEN** the plan contains `node scripts/skills.mts validate`, Biome on that file, `node scripts/modules.mts check` and the unit runner with `modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`

#### Scenario: A nested CLAUDE.md
- **WHEN** the changed list contains only `docs/CLAUDE.md`
- **THEN** the plan contains the instruction-file check and no test

#### Scenario: A scoped rule file
- **WHEN** the changed list contains only `.agents/rules/repo-x.md`
- **THEN** the plan contains the instruction-file check and no test

### Requirement: The verify gate runs related tests: preload, deleted and unknown paths
A change to `tests/support/unit-preload.mts` or any path in its import closure SHALL run every unit test. A deleted path SHALL NOT become a Biome argument; the type check still runs, and the build still runs when the deleted path is a build input. A changed path the mapping does not know, a fixture, and a full run with no changed list SHALL run `FULL_CHECKS`.

#### Scenario: The unit preload
- **WHEN** the changed list contains `tests/support/unit-preload.mts` or `tests/support/git.mts`, which the preload imports
- **THEN** the plan runs every unit test

#### Scenario: A deleted path
- **WHEN** the changed list contains `modules/verify-gate/src/verify-gate/lib/gone.mts` or `scripts/skills/gone.mts`, which no longer exist
- **THEN** neither path becomes a Biome argument, the type check runs for either, and the build and the boundary check run for the deleted path under `modules/`

#### Scenario: Unknown or global path
- **WHEN** the changed list contains `pnpm-lock.yaml` or an unknown path
- **THEN** `planChecks` returns `null` and the command runs `FULL_CHECKS`

### Requirement: The verify gate skips checks that already passed
A recorded unit SHALL run only when the paths that differ between its snapshot and the current one select it under the planner's `full` rules (Requirement: The verify gate runs related tests), or make the planner ask for the full list. A unit with no usable record SHALL run when the trigger selects it: the edit checks on `edit`, and the checks `VERIFY_CHANGED_FILES` selects on `task` and `turn-end`. On an edit trigger a planned `node scripts/build.mts` SHALL always run. On `task` and `turn-end` it SHALL follow the pass record as any other check does, so a run in which no build input changed does not build.

#### Scenario: Nothing changed since the last pass
- **WHEN** a turn end passes and the next turn end runs on the same content, with the same changed list and the same base
- **THEN** it runs no check

#### Scenario: One file changed since the last pass
- **WHEN** every check passed and `modules/m/src/tool/b.mts` changes before the next turn end
- **THEN** that turn end runs the lint, the type check, the build, the boundary check and `modules/m/src/tool/b.test.mts`, and no test of `modules/m/src/tool/a.mts`

#### Scenario: A repo-global change
- **WHEN** `package.json` changes after every check passed
- **THEN** the next turn end runs every unit again

#### Scenario: A docs change
- **WHEN** only `README.md` changes after every check passed
- **THEN** the next turn end runs the lint and no other check, and a further turn end on the same content runs no check

### Requirement: The verify command reports its phases: phase names
The phases SHALL be: `node scripts/skills.mts validate`, the install checks, the pointer check, the instruction-file check (`node .agents/harness/instruction-files/cli.mjs lint`), the boundary check (`node scripts/modules.mts check`) and the `pnpm run check` fallback → `other`; Biome → `lint`; the type check → `typecheck`; the build → `build`; unit and integration test runs → `test`.

#### Scenario: Biome phase
- **WHEN** the command runs Biome with `VERIFY_PHASES_FILE` set
- **THEN** it appends that check's line with the phase `lint`

#### Scenario: Instruction-file check phase
- **WHEN** the command runs `node .agents/harness/instruction-files/cli.mjs lint` with `VERIFY_PHASES_FILE` set
- **THEN** it appends that check's line with the phase `other`

#### Scenario: Boundary check phase
- **WHEN** the command runs `node scripts/modules.mts check` with `VERIFY_PHASES_FILE` set
- **THEN** it appends that check's line with the phase `other`

### Requirement: The verify gate runs the boundary check
On every trigger, `scripts/verify.mts` SHALL select the boundary check (`node scripts/modules.mts check`) when its paths hold a file under `modules/` (every `module.json`, `modules/repo.json` and `modules/crossings.json` included) or any path under `openspec/specs/` or under `openspec/changes/<change>/specs/` outside `openspec/changes/archive/`, whether the path was added, removed, renamed or changed. Because the selection depends on paths alone, the pass-record rule (Requirement: The verify gate skips checks that already passed) reruns the check whenever such a path differs from the recorded snapshot. The pass record of the boundary check SHALL also hold the base commit the check compared against (Requirement: Crossings and misplaced entries only shrink, in `module-boundary-checks`), and a recorded pass SHALL count only when the base resolves to the same commit. A base change alone SHALL NOT select the boundary check: it only voids the record, so the check runs again the next time it is selected or a full run is made. Capability `module-boundary-checks` owns what the check checks.

#### Scenario: A changed file in a module
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and the changed list contains `modules/hooked-rules/src/hooked-rules/handler.mts`
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: A changed manifest or crossings list
- **WHEN** the changed list contains only `modules/planning/module.json`, `modules/repo.json` or `modules/crossings.json`
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: A new spec folder
- **WHEN** the changed list contains `openspec/specs/new-capability/spec.md`
- **THEN** the plan contains `node scripts/modules.mts check` and no test

#### Scenario: An edited spec
- **WHEN** the changed list contains only `openspec/specs/code-quality-checks/spec.md`
- **THEN** the plan contains `node scripts/modules.mts check` and no test

#### Scenario: A change edits its delta spec
- **WHEN** the changed list contains only `openspec/changes/some-change/specs/new-capability/spec.md`, added, edited or deleted
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: An archived change
- **WHEN** the changed list contains only `openspec/changes/archive/2026-12-01-old/specs/x/spec.md`
- **THEN** the plan contains no check

#### Scenario: A change document outside its specs
- **WHEN** the changed list contains only `openspec/changes/some-change/design.md`
- **THEN** the plan contains no check

#### Scenario: A hand-edited or deleted module map
- **WHEN** the changed list contains only `modules/commits/AGENTS.md`, edited or deleted
- **THEN** the plan contains `node scripts/modules.mts check`

#### Scenario: A pending capability is reverted
- **WHEN** a change added `openspec/changes/some-change/specs/new-capability/spec.md` and a manifest claim, the boundary check passed and was recorded, and the spec file is then deleted while the claim stays
- **THEN** the next run selects and runs the boundary check, because the deleted path differs from the recorded snapshot, and the check fails on the claim

#### Scenario: The base moves
- **WHEN** the boundary check passed and was recorded, the next run resolves a different base commit, and its paths still select the boundary check
- **THEN** that run runs the boundary check again instead of skipping it

#### Scenario: The base moves with nothing selected
- **WHEN** the base resolves to a different commit and the changed list is empty or selects no boundary check
- **THEN** the run does not run the boundary check, and its old record no longer counts

#### Scenario: An edit in a module
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=modules/planning/skills/feature-rfc/SKILL.md`
- **THEN** it runs `node scripts/modules.mts check`

### Requirement: The verify gate runs related tests: scripts and build inputs
A changed script SHALL also select the named integration test of each script that imports it, because a test that spawns a script does not import what the script imports. A build input is a path under `modules/*/src/`, `modules/*/api/` or `modules/*/rules/`, a `module.json`, a path under `dist/`, or `scripts/build.mts`. A changed build input or `.agents/harness/**` path SHALL select `tests/integrations/build/no-tests-shipped.test.mts`. A changed path under `modules/*/rules/` SHALL also select `tests/unit/shipped-rules.test.mts` and the tests that load the `hooked-rules` tool.

#### Scenario: Script name map
- **WHEN** the changed list contains `scripts/build.mts`
- **THEN** the plan includes `tests/integrations/scripts/build.test.mts` and the tests under `tests/integrations/build/`

#### Scenario: A changed script imported by another script
- **WHEN** the changed list contains `scripts/affected.mts`, which `scripts/verify.mts` imports
- **THEN** the plan includes `tests/integrations/scripts/verify.test.mts`

#### Scenario: A build input or an installed harness file
- **WHEN** the changed list contains `modules/verify-gate/src/verify-gate/lib/run.mts` or `.agents/harness/verify-gate/lib/run.mjs`
- **THEN** the plan includes `tests/integrations/build/no-tests-shipped.test.mts`

#### Scenario: A shipped rule
- **WHEN** the changed list contains `modules/execution/rules/conductor-run.md`
- **THEN** the plan includes `node scripts/build.mts`, `tests/unit/shipped-rules.test.mts` and `modules/hooked-rules/tests/integration/shipped-rules.test.mts`
