## MODIFIED Requirements

### Requirement: The verify gate runs the checks
`scripts/verify.mts` SHALL read `VERIFY_CHANGED_FILES` for `task` and `turn-end` and `VERIFY_FILE` for `edit`, and run only the checks those paths select (Requirement: The verify gate runs related tests). It SHALL fall back to `FULL_CHECKS`, including `pnpm run check`, when a path is unknown or repo-global and when a full run has no changed list; with a pass record (Requirement: The verify gate skips checks that already passed) it SHALL run `FULL_CHECKS` as their parts instead, so each part can be skipped. `pnpm run check` SHALL remain the full local check. On an edit trigger it SHALL run Biome on an edited `.mts` or `.mjs` file that is not generated or a fixture, SHALL run the build when the edited file is under `src/`, including `src/build.json`, SHALL run the build check when it is a generated asset or `scripts/build.mts`, and SHALL run only the related unit tests. On an edit trigger it SHALL capture each check's output and print it only when that check fails, so a passing edit run prints nothing. When a failing check's captured output names `noExcessiveCognitiveComplexity` or `noExcessiveLinesPerFunction`, it SHALL print one hint line after that output and before the `verify: failed` line. The hint SHALL say to split the function by responsibility, and not to raise an override in `biome.json`, add `biome-ignore` or split the file to pass.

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

## ADDED Requirements

### Requirement: The verify gate keeps a pass record
Inside a git work tree, `scripts/verify.mts` SHALL keep a pass record in `<git common dir>/verify-cache/`, or in `VERIFY_CACHE_DIR` when set, shared by every worktree of the clone. A unit is one test file, one file named in a Biome check, or one other check. Each run SHALL first snapshot the SHA-1 of every tracked or untracked, not ignored file and the Node version, and SHALL record each unit that passes against that snapshot. With `VERIFY_NO_CACHE` set, or outside a git work tree, it SHALL neither read nor write the record.

#### Scenario: A failing test file
- **WHEN** a unit run fails in `src/tool/b.test.mts` and passes in `src/tool/a.test.mts`
- **THEN** only `src/tool/a.test.mts` is recorded, and the next run runs `src/tool/b.test.mts` and not `src/tool/a.test.mts`

#### Scenario: No git work tree
- **WHEN** the verify command runs in a folder that is not a git work tree
- **THEN** it runs the checks the trigger selects and writes no record

### Requirement: The verify gate skips checks that already passed
A recorded unit SHALL run only when the paths that differ between its snapshot and the current one select it under the planner's `full` rules (Requirement: The verify gate runs related tests), or make the planner ask for the full list. A unit with no usable record SHALL run when the trigger selects it: the edit checks on `edit`, and the checks `VERIFY_CHANGED_FILES` selects on `task` and `turn-end`. The edit's `node scripts/build.mts` SHALL always run and never be recorded.

#### Scenario: Nothing changed since the last pass
- **WHEN** a turn end passes and the next turn end runs on the same content with the same changed list
- **THEN** it runs no check

#### Scenario: One file changed since the last pass
- **WHEN** every check passed and `src/tool/b.mts` changes before the next turn end
- **THEN** that turn end runs the lint, the type check, the build check and `src/tool/b.test.mts`, and no test of `src/tool/a.mts`

#### Scenario: A repo-global change
- **WHEN** `package.json` changes after every check passed
- **THEN** the next turn end runs every unit again

#### Scenario: A docs change
- **WHEN** only `README.md` changes after every check passed
- **THEN** the next turn end runs no check
