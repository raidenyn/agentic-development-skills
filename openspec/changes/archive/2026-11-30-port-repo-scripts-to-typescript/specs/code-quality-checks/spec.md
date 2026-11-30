## MODIFIED Requirements

### Requirement: The verify gate runs the checks
`scripts/verify.mts` SHALL read `VERIFY_CHANGED_FILES` for `task` and `turn-end` and `VERIFY_FILE` for `edit`, and run only the checks those paths select (Requirement: The verify gate runs related tests). It SHALL fall back to `FULL_CHECKS`, including `pnpm run check`, when a path is unknown or repo-global and when a full run has no changed list. `pnpm run check` SHALL remain the full local check. On an edit trigger it SHALL run Biome on an edited `.mts` or `.mjs` file that is not generated or a fixture, SHALL run the build when the edited file is under `src/`, including `src/build.json`, SHALL run the build check when it is a generated asset or `scripts/build.mts`, and SHALL run only the related unit tests. On an edit trigger it SHALL capture each check's output and print it only when that check fails, so a passing edit run prints nothing. When a failing check's captured output names `noExcessiveCognitiveComplexity` or `noExcessiveLinesPerFunction`, it SHALL print one hint line after that output and before the `verify: failed` line. The hint SHALL say to split the function by responsibility, and not to raise an override in `biome.json`, add `biome-ignore` or split the file to pass.

#### Scenario: Edit of a shipped source file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=src/verify-gate/lib/run.mts`
- **THEN** it runs Biome on that file, `node scripts/build.mts`, and only the unit tests whose imports reach that file

#### Scenario: Edit of a generated file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` under `skills/agent-harness-verify-gate/assets/`
- **THEN** it runs `node scripts/build.mts --check`, which fails and names the file, and `node scripts/skills.mts validate`

#### Scenario: Passing edit prints nothing
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and every check for `VERIFY_FILE` passes after printing a summary
- **THEN** it exits 0 and prints nothing to stdout or stderr

#### Scenario: Failing edit check prints its output
- **WHEN** a check for `VERIFY_FILE` exits non-zero after printing a diagnostic
- **THEN** the verify command prints that check's output and the `verify: failed` line, and exits 1

#### Scenario: Docs-only turn end
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and the changed list contains only `README.md` or an `openspec/` document
- **THEN** it runs no check and exits 0

#### Scenario: Turn end with a source change
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and the changed list contains `src/verify-gate/lib/tree.mts`
- **THEN** it runs the related unit and integration tests, and does not run `pnpm run check`

#### Scenario: Hint for a function limit
- **WHEN** a check for `VERIFY_FILE` exits non-zero and its output contains `lint/complexity/noExcessiveCognitiveComplexity`
- **THEN** the verify command prints that output, then one line starting with `verify:` that says to split the function by responsibility and names `biome.json` and `biome-ignore`, then the `verify: failed` line

#### Scenario: No hint for another failure
- **WHEN** a check for `VERIFY_FILE` exits non-zero and its output names neither rule
- **THEN** the verify command prints no hint line

### Requirement: The verify gate runs related tests
On an edit trigger, `scripts/verify.mts` SHALL run only the unit tests whose relative imports reach the edited file, or the edited test itself when it is a test. It SHALL NOT run an integration test unless the edited file is an integration test.

On `task` and `turn-end`, it SHALL run the unit and integration tests that reach a changed path through: relative imports in `.mts` files; the `// Generated from src/...` header of a `.mjs` file under `skills/*/assets/`; and the `ASSETS.<tool>` paths in a test or helper, including a path inside a template interpolation. A bare or dynamic `ASSETS.<tool>`, a reference to the tool's `cli.mjs`, or an install of the tool SHALL select every file of that tool, because the built tool loads its handlers and copies its folder at run time. A changed generated file SHALL select the tests that load it and the tests of its source. A changed script SHALL also select the named integration test of each script that imports it, because a test that spawns a script does not import what the script imports. A changed build input or `.agents/harness/**` path SHALL run `tests/integrations/build/no-tests-shipped.test.mts` and `tests/integrations/build/vendored.test.mts`. A runtime module load the static scanner cannot see SHALL be listed as an explicit edge: `src/hook-runtime/lib/supervisor.mts` to `src/hook-runtime/lib/worker-entry.mts`, and `tests/support/source-tool.mts` to `src/hooked-rules/handler.mts` and `src/verify-gate/handler.mts`. Every module path built at run time (`new URL`, `pathToFileURL`, `new Worker(path)`, or a path written into a spawned script) SHALL be added to that list.

A changed `skills/**` path or `.claude-plugin/marketplace.json` SHALL run `node scripts/skills.mts validate`; `AGENTS.md` and `.agents/hooked-rules/*.md` SHALL run the pointer check; other Markdown and `openspec/**` SHALL run no check. A change to `tests/support/unit-preload.mts` or any path in its import closure SHALL run every unit test. A deleted path SHALL NOT become a Biome argument; the build check and type check still run. A changed path the mapping does not know, a fixture, and a full run with no changed list SHALL run `FULL_CHECKS`.

#### Scenario: Edit of a source file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=src/verify-gate/lib/run.mts`
- **THEN** it runs only the unit tests whose imports reach that file, and no integration test

#### Scenario: Edit of an integration test
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=tests/integrations/verify-gate/tree.test.mts`
- **THEN** it runs Biome on that file and that integration test only

#### Scenario: Edit of a unit fixture
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=tests/support/fixtures/claude/Stop.json`
- **THEN** it runs no test

#### Scenario: Changed source selects its generated copy's tests
- **WHEN** the changed list contains `src/verify-gate/lib/tree.mts`
- **THEN** the plan includes `tests/integrations/verify-gate/tree.test.mts`, and does not include `tests/integrations/verify-gate/run.test.mts` unless that test's imports also reach the changed file

#### Scenario: Shared source
- **WHEN** the changed list contains `src/shared/lib/config.mts`
- **THEN** the plan includes the tests that load the copy generated into each tool

#### Scenario: Whole-tool reference
- **WHEN** a test passes `ASSETS.<tool>` as the source folder of an install
- **THEN** that test depends on every file of that tool

#### Scenario: Script name map
- **WHEN** the changed list contains `scripts/build.mts`
- **THEN** the plan includes `tests/integrations/scripts/build.test.mts` and the tests under `tests/integrations/build/`

#### Scenario: A changed script imported by another script
- **WHEN** the changed list contains `scripts/affected.mts`, which `scripts/verify.mts` imports
- **THEN** the plan includes `tests/integrations/scripts/verify.test.mts`

#### Scenario: The unit preload
- **WHEN** the changed list contains `tests/support/unit-preload.mts` or `tests/support/git.mts`, which the preload imports
- **THEN** the plan runs every unit test

#### Scenario: A build input or an installed harness file
- **WHEN** the changed list contains `src/verify-gate/lib/run.mts` or `.agents/harness/verify-gate/lib/run.mjs`
- **THEN** the plan includes `tests/integrations/build/vendored.test.mts` and `tests/integrations/build/no-tests-shipped.test.mts`

#### Scenario: A worker loaded at run time
- **WHEN** the changed list contains `src/hook-runtime/lib/worker-entry.mts`, which `supervisor.mts` loads through `new URL`
- **THEN** the plan includes `src/hook-runtime/lib/supervisor.test.mts`

#### Scenario: A handler loaded by the source-tool helper
- **WHEN** the changed list contains `src/hooked-rules/handler.mts`, which `tests/support/source-tool.mts` copies at run time
- **THEN** the plan includes `tests/support/source-tool.test.mts`

#### Scenario: A deleted path
- **WHEN** the changed list contains `src/verify-gate/lib/gone.mts` or `scripts/skills/gone.mts`, which no longer exist
- **THEN** neither path becomes a Biome argument, and the build check and type check still run

#### Scenario: An ASSETS path in a template interpolation
- **WHEN** a test contains `` join(ASSETS.verifyGate, 'lib', 'tree.mjs') `` inside a template interpolation
- **THEN** the test depends on the generated `tree.mjs` and so on `src/verify-gate/lib/tree.mts`

#### Scenario: Docs-only change
- **WHEN** the changed list contains `skills/feature-rfc/SKILL.md`, or `AGENTS.md`, or only `README.md`
- **THEN** the plan contains `node scripts/skills.mts validate`, or the pointer check, or nothing, respectively, and no test

#### Scenario: Unknown or global path
- **WHEN** the changed list contains `pnpm-lock.yaml` or an unknown path
- **THEN** `planChecks` returns `null` and the command runs `FULL_CHECKS`

#### Scenario: A skill tooling module
- **WHEN** the changed list contains `scripts/skills/pages.mts`, which `scripts/skills.mts` imports
- **THEN** the plan includes `scripts/skills/pages.test.mts`, `scripts/skills.test.mts` and `tests/integrations/scripts/skills.test.mts`, and no `python3` command

### Requirement: Repo scripts are TypeScript run directly
Scripts that run only in this repository SHALL be `.mts` files under `scripts/`, run directly with the Node version in `.nvmrc`, and their tests SHALL be `.mts` files in the unit or integration suite. Every reference to them (package scripts, workflows, `.agents/harness.json`, the commit-msg hook, `.releaserc.json`, documentation) SHALL use the `.mts` path.

#### Scenario: The board workflow
- **WHEN** the `Project ready` workflow runs
- **THEN** it runs `node scripts/project-ready.mts`

#### Scenario: No stale references
- **WHEN** the repository is searched for `scripts/` paths ending in `.mjs` outside `openspec/` and `pnpm-lock.yaml`
- **THEN** nothing is found

## ADDED Requirements

### Requirement: No Python toolchain
The repository MUST NOT contain a `.py` file outside `openspec/`, a `requirements*.txt` file, a workflow step that sets up or calls Python, or a verify check that starts `python3`. A unit test SHALL check the tree and the workflows.

#### Scenario: No Python in the tree
- **WHEN** the files outside `openspec/`, `node_modules/` and `.git/` are listed
- **THEN** none ends in `.py`, and `requirements-dev.txt` is absent

#### Scenario: No Python in CI
- **WHEN** the workflows under `.github/workflows/` are read
- **THEN** no step uses `actions/setup-python` or runs `python3` or `pip`

#### Scenario: No Python in verify
- **WHEN** `FULL_CHECKS` and the plans `planChecks` returns for any path are listed
- **THEN** none of their commands is `python3`
