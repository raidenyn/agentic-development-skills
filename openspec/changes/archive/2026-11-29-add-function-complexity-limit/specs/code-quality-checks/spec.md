## ADDED Requirements

### Requirement: Function complexity and length limits
`biome.json` SHALL enable `noExcessiveCognitiveComplexity` with a limit of 15 and `noExcessiveLinesPerFunction` with a limit of 80 lines, both at level `error`, for every file the lint covers. A file that exceeds a limit when this requirement takes effect SHALL have its own entry under `overrides` that names that one file and sets the rule to that file's worst score at that time. An override SHALL NOT be added for a file that is within the limits, and an override's value SHALL NOT be raised. The source SHALL NOT contain a `biome-ignore` comment for either rule.

#### Scenario: A new function over the complexity limit
- **WHEN** a function with a cognitive complexity of 16 is added to a file that has no override
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveCognitiveComplexity`, the file and the line

#### Scenario: A new function over the length limit
- **WHEN** a function of 81 lines is added to a file under `tests/` that has no override
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveLinesPerFunction`

#### Scenario: Legacy code passes unchanged
- **WHEN** `pnpm run lint` runs on the tree in which the two rules were first enabled
- **THEN** it exits 0, and no function under `src/`, `scripts/` or `tests/` was changed to make it pass

#### Scenario: An override covers one file
- **WHEN** the entries under `overrides` in `biome.json` that set either rule are listed
- **THEN** each names exactly one file, and that file contains a function over the general limit

#### Scenario: A violation fails at the edit
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` set to a file with a function over a limit
- **THEN** it exits 1, because the rules are errors and not warnings

## MODIFIED Requirements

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
