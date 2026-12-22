## MODIFIED Requirements

### Requirement: The verify gate runs the checks: edit trigger
On an edit trigger it SHALL run Biome on an edited `.mts`, `.mjs` or `.md` file that `pnpm run lint` covers, SHALL run the build when the edited file is under `modules/*/src/` or `modules/*/api/` or is a `module.json`, SHALL run the build, and for a file under `dist/` no other check and no test, when it is a file under `dist/` or `scripts/build.mts`, SHALL run the boundary check when the edited file is under `modules/` (Requirement: The verify gate runs the boundary check), and SHALL run only the related unit tests. On an edit trigger it SHALL capture each check's output and print it only when that check fails, so a passing edit run prints nothing.

#### Scenario: Edit of a shipped source file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=modules/verify-gate/src/verify-gate/lib/run.mts`
- **THEN** it runs Biome on that file, `node scripts/build.mts`, `node scripts/modules.mts check`, and only the unit tests whose imports reach that file

#### Scenario: Edit of a generated file
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` under `dist/skills/harness-setup/assets/`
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

### Requirement: The verify gate runs related tests: module loads at run time
A runtime module load the static scanner cannot see SHALL be listed as an explicit edge: `modules/hook-runtime/src/hook-runtime/lib/supervisor.mts` to `modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts`, `modules/hook-runtime/src/hook-runtime/lib/send-start.mts` to `modules/hook-runtime/src/hook-runtime/send.mts`, `tests/support/source-tool.mts` to `modules/hooked-rules/src/hooked-rules/handler.mts` and `modules/verify-gate/src/verify-gate/handler.mts`, and both `scripts/skills/commit-msg.mts` and `tests/integrations/scripts/skills.test.mts` to the built `cli.mjs` of the `commits` tool (`dist/skills/<skill>/assets/commits/cli.mjs`, `<skill>` from the tool's manifest entry), the built asset whose copy in `.agents/harness/commits/` they load or run. Every module path built at run time (`new URL`, `pathToFileURL`, `new Worker(path)`, or a path written into a spawned script) SHALL be added to that list.

#### Scenario: A worker loaded at run time
- **WHEN** the changed list contains `modules/hook-runtime/src/hook-runtime/lib/worker-entry.mts`, which `supervisor.mts` loads through `new URL`
- **THEN** the plan includes `modules/hook-runtime/src/hook-runtime/lib/supervisor.test.mts`

#### Scenario: A handler loaded by the source-tool helper
- **WHEN** the changed list contains `modules/hooked-rules/src/hooked-rules/handler.mts`, which `tests/support/source-tool.mts` copies at run time
- **THEN** the plan includes `tests/support/source-tool.test.mts`

#### Scenario: The copied commit validator
- **WHEN** the changed list contains `modules/commits/src/commits/lib/lint.mts`
- **THEN** the plan includes `scripts/skills/commit-msg.test.mts`, `scripts/skills.test.mts` and `tests/integrations/scripts/skills.test.mts`
