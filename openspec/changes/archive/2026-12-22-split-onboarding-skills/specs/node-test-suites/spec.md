## MODIFIED Requirements

### Requirement: Integration tests live under tests/integrations: sources and built copies
It SHALL import `.mts` source and start from `modules/<module>/src/` the CLI commands that do not read the tool's own folder. A test that runs `install`, `update` or `check`, or needs a shipped tool's built handler or an installed copy, SHALL read `dist/skills/*/assets/` or `.agents/harness/`. When the built folder a test needs is missing, the helper that gives tests the built paths SHALL throw an error that names `pnpm run build`.

#### Scenario: A CLI end to end
- **WHEN** an integration test runs the verify gate's `run` command in a fixture repository
- **THEN** it starts `node modules/verify-gate/src/verify-gate/cli.mts run`

#### Scenario: An install test
- **WHEN** an integration test installs, updates or checks the verify gate in a fixture repository
- **THEN** it runs that command from `dist/skills/harness-setup/assets/verify-gate/`

#### Scenario: A real handler in a unit test
- **WHEN** a unit test dispatches `session.start`, an event that takes no file-tree snapshot, to the verify gate handler
- **THEN** the handler is loaded from `modules/verify-gate/src/verify-gate/handler.mts` through a temp tool folder, and no git process starts

#### Scenario: The built tools still run
- **WHEN** `tests/integrations/build/smoke.test.mts` runs
- **THEN** it imports every emitted `.mjs`, installs the built tools into a fixture and dispatches one Claude Code event through the built `claude.mjs`, and passes

#### Scenario: The build has not run
- **WHEN** an integration test asks for a built tool folder and `dist/skills/` does not exist
- **THEN** the test fails with a message that names `pnpm run build`

### Requirement: Tests never ship
No test file or test helper SHALL be emitted into `dist/skills/*/assets/` or installed into `.agents/harness/`. A test SHALL prove it.

#### Scenario: A colocated test
- **WHEN** `modules/verify-gate/src/verify-gate/lib/run.test.mts` exists and the build runs
- **THEN** no `run.test.mjs` exists under `dist/skills/harness-setup/assets/`

#### Scenario: The installed copy
- **WHEN** the files under `dist/skills/*/assets/` and `.agents/harness/` are listed
- **THEN** none has a name containing `.test.`
