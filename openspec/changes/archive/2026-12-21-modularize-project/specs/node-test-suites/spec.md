## MODIFIED Requirements

### Requirement: Unit tests sit next to their source
A unit test SHALL be a `*.test.mts` file in the same folder as the file it tests, under `modules/*/src/`, `modules/*/api/`, `modules/*/tests/support/`, `scripts/` or `tests/support/`, and SHALL import that file's `.mts` source, not a built file under `modules/*/skills/*/assets/` or `.agents/harness/`. A unit test that belongs to no single source file SHALL live in `modules/<module>/tests/unit/` when it tests one module alone, such as a test of a skill's content, and in the top-level `tests/unit/` when it tests code of more than one module.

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

### Requirement: Unit tests start no outside program
A unit test MAY use Node itself (the file system, temp folders, `worker_threads`, timers through the fake clock) and in-process fakes of outside tools and APIs. It SHALL NOT start an outside program (git, sh, Biome, semantic-release or a spawned `node`) and SHALL NOT talk to a real T3, MCP, OpenCode or Claude Code.

#### Scenario: A unit test runs git
- **WHEN** a test under `modules/` calls `execFileSync('git', ['status'])` during `pnpm run test:unit`
- **THEN** the call throws an error naming `git` and the test fails

### Requirement: Integration tests live under tests/integrations
A test that needs a real outside program, or real time to pass (a hang guard or a sleep before a negative check), SHALL be a `*.test.mts` file under `modules/<module>/tests/integration/` when it belongs to that module, and under `tests/integrations/` when it tests the repository's scripts, the build or the bench, or is a cross-module test. A test belongs to module M when everything it imports or loads is M's own code, a file another module lists in `offers.api` that M uses, top-level `tests/support/`, or the built assets of M or of a module M uses; it is a cross-module test otherwise, for example when it imports private code of another module or exercises a module M does not use. A fixture or helper that the tests of one module alone use, unit or integration, SHALL live under `modules/<module>/tests/support/`; one that tests of more than one module or of the repo group use SHALL live under `tests/support/`. An integration test SHALL use real programs and SHALL mock only dependencies too heavy to run in a test.

#### Scenario: The file-tree snapshot tests
- **WHEN** the tests for `modules/verify-gate/src/verify-gate/lib/tree.mts`, which run `git write-tree` and `git read-tree`, are listed
- **THEN** they are under `modules/verify-gate/tests/integration/`

#### Scenario: A test that runs a used module's built assets
- **WHEN** `contract.test.mts` of `verify-gate` installs both tools and runs the built `hook-runtime` assets, and imports no private code of `hook-runtime`
- **THEN** it is under `modules/verify-gate/tests/integration/`, because `verify-gate` uses `hook-runtime`

#### Scenario: An integration-only helper of one module
- **WHEN** `commit-cases.mts` is imported only by integration tests of `commits`
- **THEN** it is under `modules/commits/tests/support/`

#### Scenario: A cross-module integration test
- **WHEN** the integration test `opencode-adapter.test.mts`, which imports private code of more than one module, is listed
- **THEN** it is under `tests/integrations/hook-runtime/`

### Requirement: Integration tests live under tests/integrations: sources and built copies
It SHALL import `.mts` source and start from `modules/<module>/src/` the CLI commands that do not read the tool's own folder. A test that runs `install`, `update` or `check`, or needs a shipped tool's built handler or an installed copy, SHALL read `modules/*/skills/*/assets/` or `.agents/harness/`.

#### Scenario: A CLI end to end
- **WHEN** an integration test runs the verify gate's `run` command in a fixture repository
- **THEN** it starts `node modules/verify-gate/src/verify-gate/cli.mts run`

#### Scenario: An install test
- **WHEN** an integration test installs, updates or checks the verify gate in a fixture repository
- **THEN** it runs that command from `modules/verify-gate/skills/agent-harness-verify-gate/assets/verify-gate/`

#### Scenario: A real handler in a unit test
- **WHEN** a unit test dispatches `session.start`, an event that takes no file-tree snapshot, to the verify gate handler
- **THEN** the handler is loaded from `modules/verify-gate/src/verify-gate/handler.mts` through a temp tool folder, and no git process starts

#### Scenario: The built tools still run
- **WHEN** `tests/integrations/build/smoke.test.mts` runs
- **THEN** it imports every emitted `.mjs`, installs the built tools into a fixture and dispatches one Claude Code event through the built `claude.mjs`, and passes

### Requirement: Test commands
`pnpm run test:unit` SHALL run every `*.test.mts` under `modules/*/src/`, `modules/*/api/`, `modules/*/tests/unit/`, `modules/*/tests/support/`, `scripts/`, `tests/support/` and `tests/unit/` with the preload, through `scripts/unit-tests.mts`: it packs the files into at most one `--test-isolation=none` process per core, longest first by the duration each took last time, and fails when any process fails. `pnpm run test:integration` SHALL run every `*.test.mts` under `modules/*/tests/integration/` and `tests/integrations/`. `pnpm test` SHALL run both and SHALL fail when either fails.

#### Scenario: The unit suite is fast
- **WHEN** `pnpm run test:unit` runs a second time on a six-core developer machine
- **THEN** it finishes in under 3 seconds and no test starts an outside program

#### Scenario: Both suites
- **WHEN** an integration test fails and every unit test passes
- **THEN** `pnpm test` exits non-zero

### Requirement: Test commands: tool tests and globs
`test:tools` SHALL run the tests of the shipped tools (unit tests under `modules/*/src/`, `modules/*/api/`, `modules/*/tests/support/`, `tests/support/` and `tests/unit/`; integration tests under `modules/<module>/tests/integration/` of the modules `hook-runtime`, `verify-gate`, `hooked-rules`, `instruction-files` and `commits`, and the top-level areas `tests/integrations/hook-runtime/`, `tests/integrations/hooked-rules/` and `tests/integrations/build/`) using only Node built-ins. None of them SHALL build. All tests SHALL use `node:test` and run on Node without a build step. A test SHALL fail when a test glob in these scripts matches no file.

#### Scenario: A glob that matches nothing
- **WHEN** a test glob in `package.json` names a folder with no `*.test.mts`
- **THEN** `tests/integrations/build/suites.test.mts` fails and names the glob

#### Scenario: Tool tests without an install
- **WHEN** `node --run test:tools` runs in a checkout with no `node_modules`
- **THEN** every test passes

### Requirement: Tests are strictly typed TypeScript
Every test file and test helper SHALL be a `.mts` file using erasable syntax only, and `pnpm run typecheck` SHALL type-check all of them in strict mode. Shared test helpers SHALL be typed modules that unit and integration tests can both import. An in-process fake of a repository interface SHALL be typed against that interface (for example `RuntimeOptions`, `PluginOptions` or the git lookup type), so a change to the interface fails the type check.

#### Scenario: A JavaScript test file
- **WHEN** the files under `modules/`, `scripts/` and `tests/` are searched for `*.test.mjs`
- **THEN** nothing is found

#### Scenario: An interface changes
- **WHEN** `RuntimeOptions['setTimer']` changes its parameter types and the fake clock is not updated
- **THEN** `pnpm run typecheck` exits non-zero

### Requirement: Tests never ship
No test file or test helper SHALL be emitted into `modules/*/skills/*/assets/` or installed into `.agents/harness/`. A test SHALL prove it.

#### Scenario: A colocated test
- **WHEN** `modules/verify-gate/src/verify-gate/lib/run.test.mts` exists and the build runs
- **THEN** no `run.test.mjs` exists under `modules/verify-gate/skills/agent-harness-verify-gate/assets/`

#### Scenario: The installed copy
- **WHEN** the files under `modules/*/skills/*/assets/` and `.agents/harness/` are listed
- **THEN** none has a name containing `.test.`

### Requirement: Tests decide nothing from wall-clock time
No test under `modules/`, `scripts/` or `tests/` SHALL decide pass or fail by comparing an elapsed wall-clock time against a number: no assertion on a difference of `Date.now()` or `performance.now()` readings, and none on a duration the code measured with the real clock. `Date.now()` is allowed in tests for other uses: unique names, record timestamps and ages, deadlines passed in that are already expired, that a test expects to expire before the work ends (a held lock, a spin), or that the work must beat and that are at least the hang guard (30 s) ahead, readings that start a fake clock, and order checks between timestamps (`a <= b`, optionally plus the code's configured window, with no slack value). Fake-clock readings and a check that a reported duration is a non-negative integer are not timing assertions.

#### Scenario: A deadline test on a loaded machine
- **WHEN** the integration suite runs while every core is kept busy by other processes
- **THEN** every test gives the same result as on an idle machine

#### Scenario: A timeout that is removed
- **WHEN** the code's timeout under test is removed so the wait never ends early
- **THEN** the test fails by its outcome assertion or its hang guard, not by a measured duration

### Requirement: Swappable clocks
Shipped code that a test drives in its own process and thread, and that waits for a deadline, a timeout or a lock window or measures a duration it reports, SHALL take `now`, `setTimer` and `clearTimer` as optional injected dependencies in the shape of the hook runtime's `Clock` (only `now` where it sets no timer, replacing every reading that decides a deadline, a timeout or a lock window). Excluded, because tests check them across processes or no test drives them: record timestamps such as ledger `at` fields, the Claude Code git cut-off, signal cleanup deadline and `bounded()`, the CLI-only `exec-runner.mts`, the age windows of `modules/hook-runtime/api/lib/state.mts`, `AbortSignal.timeout` in `modules/telemetry/api/lib/telemetry.mts` and `pruneCalls` in the verify-gate handler, and a reported duration SHALL read an optional `elapsedNow`. With nothing injected it SHALL use the real clock and timers, and its deadlines, timeouts and reported durations SHALL be the same as before.

#### Scenario: Code in another thread or process
- **WHEN** the waiting code runs only in a worker, a child process or the detached sender
- **THEN** it needs no injected clock, and its tests assert outcomes and order instead

#### Scenario: A reported duration
- **WHEN** a test runs the verify gate with the fake clock, holds the gate lock while advancing 2000 ms, then advances 500 ms while the command runs
- **THEN** the reported `durationMs` is exactly 500

#### Scenario: A send that never settles
- **WHEN** a test runs `reportSessionStart` on the fake clock with a send that never settles
- **THEN** the report is still pending before the clock passes the send timeout and resolves once it has

#### Scenario: Nothing injected
- **WHEN** a hook runs in a real repository with no clock injected
- **THEN** it uses `Date.now`, `setTimeout` and `clearTimeout`, a reported duration still comes from `performance.now`, and its deadlines are unchanged
