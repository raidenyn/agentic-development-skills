## MODIFIED Requirements

### Requirement: Unit tests sit next to their source
A unit test SHALL be a `*.test.mts` file in the same folder as the file it tests, under `modules/*/src/`, `modules/*/api/`, `modules/*/tests/support/`, `scripts/` or `tests/support/`, and SHALL import that file's `.mts` source, not a built file under `dist/skills/*/assets/` or `.agents/harness/`. A unit test that belongs to no single source file SHALL live in `modules/<module>/tests/unit/` when it tests one module alone, such as a test of a skill's content, and in the top-level `tests/unit/` when it tests code of more than one module.

#### Scenario: A runtime unit test
- **WHEN** the tests for `modules/hook-runtime/src/hook-runtime/lib/runtime.mts` are listed
- **THEN** they are in `modules/hook-runtime/src/hook-runtime/lib/runtime.test.mts`, which imports `./runtime.mts`

#### Scenario: A script unit test
- **WHEN** the tests for `scripts/verify.mts` are listed
- **THEN** they are in `scripts/verify.test.mts`

#### Scenario: A skill content test
- **WHEN** the unit test of the `agent-harness-telemetry` skill's files is listed
- **THEN** it is `modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`

#### Scenario: A cross-module unit test
- **WHEN** the unit test that checks the harness event contract against code of `verify-gate` and `hook-runtime` is listed
- **THEN** it is `tests/unit/harness-contract.test.mts`

### Requirement: Integration tests live under tests/integrations: sources and built copies
It SHALL import `.mts` source and start from `modules/<module>/src/` the CLI commands that do not read the tool's own folder. A test that runs `install`, `update` or `check`, or needs a shipped tool's built handler or an installed copy, SHALL read `dist/skills/*/assets/` or `.agents/harness/`. When the built folder a test needs is missing, the helper that gives tests the built paths SHALL throw an error that names `pnpm run build`.

#### Scenario: A CLI end to end
- **WHEN** an integration test runs the verify gate's `run` command in a fixture repository
- **THEN** it starts `node modules/verify-gate/src/verify-gate/cli.mts run`

#### Scenario: An install test
- **WHEN** an integration test installs, updates or checks the verify gate in a fixture repository
- **THEN** it runs that command from `dist/skills/agent-harness-verify-gate/assets/verify-gate/`

#### Scenario: A real handler in a unit test
- **WHEN** a unit test dispatches `session.start`, an event that takes no file-tree snapshot, to the verify gate handler
- **THEN** the handler is loaded from `modules/verify-gate/src/verify-gate/handler.mts` through a temp tool folder, and no git process starts

#### Scenario: The built tools still run
- **WHEN** `tests/integrations/build/smoke.test.mts` runs
- **THEN** it imports every emitted `.mjs`, installs the built tools into a fixture and dispatches one Claude Code event through the built `claude.mjs`, and passes

#### Scenario: The build has not run
- **WHEN** an integration test asks for a built tool folder and `dist/skills/` does not exist
- **THEN** the test fails with a message that names `pnpm run build`

### Requirement: Test commands
`pnpm run test:unit` SHALL run every `*.test.mts` under `modules/*/src/`, `modules/*/api/`, `modules/*/tests/unit/`, `modules/*/tests/support/`, `scripts/`, `tests/support/` and `tests/unit/` with the preload, through `scripts/unit-tests.mts`: it packs the files into at most one `--test-isolation=none` process per core, longest first by the duration each took last time, and fails when any process fails. `pnpm run test:integration` SHALL run every `*.test.mts` under `modules/*/tests/integration/` and `tests/integrations/`. `pnpm run test:integration` SHALL run `node scripts/build.mts` before its first test and SHALL fail when the build fails. `pnpm run test:unit` SHALL NOT build, because no unit test reads `dist/`: a test SHALL fail when a `*.test.mts` file under a unit test root, other than `tests/support/assets.test.mts`, imports `tests/support/assets.mts`. `pnpm test` SHALL run both suites and SHALL fail when either fails.

#### Scenario: The unit suite is fast
- **WHEN** `pnpm run test:unit` runs a second time on a six-core developer machine
- **THEN** it finishes in under 3 seconds and no test starts an outside program

#### Scenario: Both suites
- **WHEN** an integration test fails and every unit test passes
- **THEN** `pnpm test` exits non-zero

#### Scenario: A fresh clone
- **WHEN** `pnpm test` runs after `pnpm install --frozen-lockfile` in a clone where `dist/` does not exist
- **THEN** the unit tests pass without a build, the build runs before the first integration test, and the tests that read `dist/skills/*/assets/` pass

#### Scenario: A unit test that reads the built form
- **WHEN** a `*.test.mts` file under `scripts/` imports `tests/support/assets.mts`
- **THEN** `tests/integrations/build/suites.test.mts` fails and names the file

### Requirement: Test commands: tool tests and globs
`test:tools` SHALL run the tests of the shipped tools (unit tests under `modules/*/src/`, `modules/*/api/`, `modules/*/tests/support/`, `tests/support/` and `tests/unit/`; integration tests under `modules/<module>/tests/integration/` of the modules `hook-runtime`, `verify-gate`, `hooked-rules`, `instruction-files` and `commits`, and the top-level areas `tests/integrations/hook-runtime/`, `tests/integrations/hooked-rules/` and `tests/integrations/build/`) using only Node built-ins. `test:tools` SHALL NOT build: it SHALL run against a `dist/skills/` built before it starts, which in CI is the artifact of the `build` job (`code-quality-checks`, Requirement: CI runs the checks). All tests SHALL use `node:test` and run on Node without a build step. A test SHALL fail when a test glob in these scripts matches no file.

#### Scenario: A glob that matches nothing
- **WHEN** a test glob in `package.json` names a folder with no `*.test.mts`
- **THEN** `tests/integrations/build/suites.test.mts` fails and names the glob

#### Scenario: Tool tests without an install
- **WHEN** `node --run test:tools` runs in a checkout whose `dist/` was built and whose `node_modules` was then removed
- **THEN** every test passes

### Requirement: Tests never ship
No test file or test helper SHALL be emitted into `dist/skills/*/assets/` or installed into `.agents/harness/`. A test SHALL prove it.

#### Scenario: A colocated test
- **WHEN** `modules/verify-gate/src/verify-gate/lib/run.test.mts` exists and the build runs
- **THEN** no `run.test.mjs` exists under `dist/skills/agent-harness-verify-gate/assets/`

#### Scenario: The installed copy
- **WHEN** the files under `dist/skills/*/assets/` and `.agents/harness/` are listed
- **THEN** none has a name containing `.test.`
