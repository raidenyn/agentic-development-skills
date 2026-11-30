# code-quality-checks Specification

## Purpose

The type check, lint and format checks for this repository's Node code, and where they run: `pnpm run check` locally, the verify command that the agent hooks run on edits and at turn end, and the `Validate skills` workflow in CI.

## Requirements

### Requirement: Strict type check of TypeScript source
`pnpm run typecheck` SHALL type-check every `.mts` file under `src/`, `scripts/` and `tests/`, tests included, in strict mode without emitting files. It SHALL exit non-zero on any type error. Node's own types SHALL come from `@types/node` pinned to major 24, the oldest Node the shipped tools support.

#### Scenario: A type error in shipped source
- **WHEN** a function in `src/hook-runtime/lib/runtime.mts` is called with a number where its parameter is typed `string`
- **THEN** `pnpm run typecheck` exits non-zero and names the file and line

#### Scenario: An untyped parameter
- **WHEN** a function under `src/` has a parameter with no type and no default
- **THEN** `pnpm run typecheck` exits non-zero

#### Scenario: An untyped parameter in a test
- **WHEN** a helper under `tests/integrations/` has a parameter with no type and no default
- **THEN** `pnpm run typecheck` exits non-zero

#### Scenario: Generated files are not checked
- **WHEN** `pnpm run typecheck` runs
- **THEN** no file under `skills/*/assets/` or `.agents/harness/` is part of the check

### Requirement: Lint and format with one tool
`pnpm run lint` SHALL run Biome's lint and format check over `src/`, `scripts/` and `tests/` and exit non-zero on any finding. `pnpm run format` SHALL apply the fixes. Neither SHALL read or write files under `skills/*/assets/`, `.agents/harness/` or `tests/**/fixtures/`.

#### Scenario: A badly formatted file
- **WHEN** a file under `src/` uses double quotes and four-space indentation
- **THEN** `pnpm run lint` exits non-zero, and after `pnpm run format` it exits 0

#### Scenario: Generated files are left alone
- **WHEN** `pnpm run format` runs
- **THEN** no file under `skills/*/assets/` or `.agents/harness/` changes

### Requirement: One command runs every Node check
`pnpm run check` SHALL run, in order, the build check, the type check, lint and the tests, and SHALL stop at the first failure. `pnpm test` SHALL NOT build.

#### Scenario: Stale build output
- **WHEN** a file under `src/` was edited and the build was not run
- **THEN** `pnpm run check` fails at the build check, before the tests

#### Scenario: Everything is clean
- **WHEN** the tree is freshly built and has no findings
- **THEN** `pnpm run check` exits 0

### Requirement: The verify gate runs the checks
`scripts/verify.mts` SHALL run `pnpm run check` as part of its full checks. On an edit trigger it SHALL run Biome on an edited `.mts` or `.mjs` file that is not generated, SHALL run the build when the edited file is under `src/`, and SHALL run the unit suite (Requirement: The verify gate runs the unit suite on edits). On an edit trigger it SHALL capture each check's output and print it only when that check fails, so a passing edit run prints nothing. When a failing check's captured output names `noExcessiveCognitiveComplexity` or `noExcessiveLinesPerFunction`, it SHALL print one hint line after that output and before the `verify: failed` line. The hint SHALL say to split the function by responsibility, and not to raise an override in `biome.json`, add `biome-ignore` or split the file to pass.

#### Scenario: Edit of a shipped source file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=src/verify-gate/lib/run.mts`
- **THEN** it runs Biome on that file and then `node scripts/build.mts`

#### Scenario: Edit of a generated file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` under `skills/agent-harness-verify-gate/assets/`
- **THEN** it runs `node scripts/build.mts --check`, which fails and names the file

#### Scenario: Passing edit prints nothing
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and every check for `VERIFY_FILE` passes after printing a summary
- **THEN** it exits 0 and prints nothing to stdout or stderr

#### Scenario: Failing edit check prints its output
- **WHEN** a check for `VERIFY_FILE` exits non-zero after printing a diagnostic
- **THEN** the verify command prints that check's output and the `verify: failed` line, and exits 1

#### Scenario: Turn end
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end`
- **THEN** the checks it runs include `pnpm run check`, which runs both test suites

#### Scenario: Hint for a function limit
- **WHEN** a check for `VERIFY_FILE` exits non-zero and its output contains `lint/complexity/noExcessiveCognitiveComplexity`
- **THEN** the verify command prints that output, then one line starting with `verify:` that says to split the function by responsibility and names `biome.json` and `biome-ignore`, then the `verify: failed` line

#### Scenario: No hint for another failure
- **WHEN** a check for `VERIFY_FILE` exits non-zero and its output names neither rule
- **THEN** the verify command prints no hint line

### Requirement: CI runs the checks
The `Validate skills` workflow SHALL run the build check, the type check and lint after `pnpm install --frozen-lockfile` and before `pnpm test`, on the Node version in `.nvmrc`. A second job SHALL run `node --run test:tools` on Node 24.0.0 without `pnpm install --frozen-lockfile`.

#### Scenario: A pull request with stale build output
- **WHEN** a pull request changes `src/` without the matching change under `skills/*/assets/`
- **THEN** the `validate` job fails at the build check step

#### Scenario: Tests on the oldest supported Node
- **WHEN** the `Validate skills` workflow runs on a pull request
- **THEN** a job runs `node --run test:tools` on Node 24.0.0 and fails if any test fails

### Requirement: The verify gate runs the unit suite on edits
On an edit trigger, `scripts/verify.mts` SHALL run `pnpm run test:unit` after the other edit checks when the edited file is a `.mts` or `.mjs` file under `src/`, `scripts/` or `tests/` that is neither generated nor a fixture, or any file under `tests/support/fixtures/`. It SHALL NOT run the integration suite on an edit.

#### Scenario: Edit of a shipped source file runs the unit suite
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=src/verify-gate/lib/run.mts`
- **THEN** it runs `pnpm run test:unit` after `node scripts/build.mts`

#### Scenario: Edit of an integration test
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=tests/integrations/verify-gate/tree.test.mts`
- **THEN** it runs Biome on that file and `pnpm run test:unit`, and does not run the integration suite

#### Scenario: Edit of an integration fixture
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` under `tests/integrations/fixtures/`
- **THEN** it does not run `pnpm run test:unit`

#### Scenario: Edit of a unit fixture
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=tests/support/fixtures/claude/Stop.json`
- **THEN** it runs `pnpm run test:unit` and does not run Biome on that file

### Requirement: Repo scripts are TypeScript run directly
Node scripts that run only in this repository SHALL be `.mts` files under `scripts/`, run directly with the Node version in `.nvmrc`. Every reference to them (package scripts, workflows, `.agents/harness.json`, documentation) SHALL use the `.mts` path.

#### Scenario: The board workflow
- **WHEN** the `Project ready` workflow runs
- **THEN** it runs `node scripts/project-ready.mts`

#### Scenario: No stale references
- **WHEN** the repository is searched for `scripts/` paths ending in `.mjs` outside `openspec/` and `pnpm-lock.yaml`
- **THEN** nothing is found

### Requirement: Function limits with a bounded baseline
`biome.json` SHALL enable `noExcessiveCognitiveComplexity` at 15 and `noExcessiveLinesPerFunction` at 80, both as errors, for every file the lint covers. Only the complexity limit MAY be overridden, per file, at that file's worst score and at most 20. An override SHALL NOT be added or raised, and the source SHALL NOT contain a `biome-ignore` comment for either rule.

#### Scenario: A new function over the complexity limit
- **WHEN** a function with a cognitive complexity of 16 is added to a file that has no override
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveCognitiveComplexity`, the file and the line

#### Scenario: No file allows more than 20
- **WHEN** a function with a cognitive complexity of 21 is added to any file the lint covers
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveCognitiveComplexity`

#### Scenario: A new function over the length limit
- **WHEN** a function of 81 lines is added to any file the lint covers
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveLinesPerFunction`

#### Scenario: An override covers one file at its worst score
- **WHEN** the entries under `overrides` in `biome.json` that set either rule are listed
- **THEN** each sets only the complexity rule, names exactly one file, has a value from 16 to 20, and lowering that value by one makes `pnpm run lint` fail on that file

#### Scenario: The set of overridden files only shrinks
- **WHEN** a change adds an entry under `overrides` for either rule that `biome.json` did not have before it
- **THEN** the change does not meet this requirement, even if the value is at most 20

#### Scenario: A violation fails at the edit
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` set to a file with a function over a limit
- **THEN** it exits 1, because the rules are errors and not warnings
