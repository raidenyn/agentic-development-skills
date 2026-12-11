# node-test-suites Specification

## Purpose

How this repository's Node tests are placed, typed and run: unit tests next to their source that start no outside program, integration tests under `tests/integrations/`, the commands that run them, and the rules that keep tests out of shipped files and away from the user's home folder.

## Requirements

### Requirement: Unit tests sit next to their source
A unit test SHALL be a `*.test.mts` file in the same folder as the module it tests, under `src/`, `scripts/` or `tests/support/`, and SHALL import that module's `.mts` source, not a built file under `skills/*/assets/` or `.agents/harness/`.

#### Scenario: A runtime unit test
- **WHEN** the tests for `src/hook-runtime/lib/runtime.mts` are listed
- **THEN** they are in `src/hook-runtime/lib/runtime.test.mts`, which imports `./runtime.mts`

#### Scenario: A script unit test
- **WHEN** the tests for `scripts/verify.mts` are listed
- **THEN** they are in `scripts/verify.test.mts`

### Requirement: Unit tests start no outside program
A unit test MAY use Node itself (the file system, temp folders, `worker_threads`, timers through the fake clock) and in-process fakes of outside tools and APIs. It SHALL NOT start an outside program (git, sh, Biome, semantic-release or a spawned `node`) and SHALL NOT talk to a real T3, MCP, OpenCode or Claude Code.

#### Scenario: A unit test runs git
- **WHEN** a test under `src/` calls `execFileSync('git', ['status'])` during `pnpm run test:unit`
- **THEN** the call throws an error naming `git` and the test fails

### Requirement: Unit tests start no outside program: preload
`pnpm run test:unit` SHALL load a preload before any test module, in the main thread and in every file-based worker, that makes every `node:child_process` spawn or exec function and every `eval` worker throw, naming the program, and that answers git location lookups from the file system.

#### Scenario: A unit test starts a worker thread
- **WHEN** a unit test starts a `Worker` from `node:worker_threads` on a repository module
- **THEN** the guard allows it, and a `git` call inside that worker throws as in the main thread

#### Scenario: A worker started after a change of folder
- **WHEN** a unit test calls `process.chdir` to another folder and then starts a file worker
- **THEN** the worker loads the guard

#### Scenario: An eval worker
- **WHEN** a unit test starts `new Worker(code, { eval: true })`
- **THEN** the constructor throws, because an eval worker would not load the guard

### Requirement: Integration tests live under tests/integrations
A test that needs a real outside program or the wall clock SHALL live under `tests/integrations/` as a `*.test.mts` file. Fixtures and helpers only integration tests use SHALL live under `tests/integrations/`; those both suites use SHALL live under `tests/support/`. An integration test SHALL use real programs and SHALL mock only dependencies too heavy to run in a test.

#### Scenario: The file-tree snapshot tests
- **WHEN** the tests for `src/verify-gate/lib/tree.mts`, which run `git write-tree` and `git read-tree`, are listed
- **THEN** they are under `tests/integrations/`

### Requirement: Integration tests live under tests/integrations: sources and built copies
It SHALL import `.mts` source and start from `src/` the CLI commands that do not read the tool's own folder. A test that runs `install`, `update` or `check`, or needs a shipped tool's built handler or an installed copy, SHALL read `skills/*/assets/` or `.agents/harness/`.

#### Scenario: A CLI end to end
- **WHEN** an integration test runs the verify gate's `run` command in a fixture repository
- **THEN** it starts `node src/verify-gate/cli.mts run`

#### Scenario: An install test
- **WHEN** an integration test installs, updates or checks the verify gate in a fixture repository
- **THEN** it runs that command from `skills/agent-harness-verify-gate/assets/verify-gate/`

#### Scenario: A real handler in a unit test
- **WHEN** a unit test dispatches `session.start`, an event that takes no file-tree snapshot, to the verify gate handler
- **THEN** the handler is loaded from `src/verify-gate/handler.mts` through a temp tool folder, and no git process starts

#### Scenario: The built tools still run
- **WHEN** `tests/integrations/build/smoke.test.mts` runs
- **THEN** it imports every emitted `.mjs`, installs the built tools into a fixture and dispatches one Claude Code event through the built `claude.mjs`, and passes

### Requirement: Test commands
`pnpm run test:unit` SHALL run every `*.test.mts` under `src/`, `scripts/` and `tests/support/` with the preload, through `scripts/unit-tests.mts`: it packs the files into at most one `--test-isolation=none` process per core, longest first by the duration each took last time, and fails when any process fails. `pnpm run test:integration` SHALL run every `*.test.mts` under `tests/integrations/`. `pnpm test` SHALL run both and SHALL fail when either fails.

#### Scenario: The unit suite is fast
- **WHEN** `pnpm run test:unit` runs a second time on a six-core developer machine
- **THEN** it finishes in under 3 seconds and no test starts an outside program

#### Scenario: Both suites
- **WHEN** an integration test fails and every unit test passes
- **THEN** `pnpm test` exits non-zero

### Requirement: Test commands: tool tests and globs
`test:tools` SHALL run the tests of the shipped tools (unit tests under `src/` and `tests/support/`, integration areas `hook-runtime`, `verify-gate`, `hooked-rules`, `instruction-files`, `commits` and `build`) using only Node built-ins. None of them SHALL build. All tests SHALL use `node:test` and run on Node without a build step. A test SHALL fail when a test glob in these scripts matches no file.

#### Scenario: A glob that matches nothing
- **WHEN** a test glob in `package.json` names a folder with no `*.test.mts`
- **THEN** `tests/integrations/build/suites.test.mts` fails and names the glob

#### Scenario: Tool tests without an install
- **WHEN** `node --run test:tools` runs in a checkout with no `node_modules`
- **THEN** every test passes

### Requirement: Tests are strictly typed TypeScript
Every test file and test helper SHALL be a `.mts` file using erasable syntax only, and `pnpm run typecheck` SHALL type-check all of them in strict mode. Shared test helpers SHALL be typed modules that unit and integration tests can both import. An in-process fake of a repository interface SHALL be typed against that interface (for example `RuntimeOptions`, `PluginOptions` or the git lookup type), so a change to the interface fails the type check.

#### Scenario: A JavaScript test file
- **WHEN** the files under `src/`, `scripts/` and `tests/` are searched for `*.test.mjs`
- **THEN** nothing is found

#### Scenario: An interface changes
- **WHEN** `RuntimeOptions['setTimer']` changes its parameter types and the fake clock is not updated
- **THEN** `pnpm run typecheck` exits non-zero

### Requirement: Tests never ship
No test file or test helper SHALL be emitted into `skills/*/assets/` or installed into `.agents/harness/`. A test SHALL prove it.

#### Scenario: A colocated test
- **WHEN** `src/verify-gate/lib/run.test.mts` exists and the build runs
- **THEN** no `run.test.mjs` exists under `skills/agent-harness-verify-gate/assets/`

#### Scenario: The installed copy
- **WHEN** the files under `skills/*/assets/` and `.agents/harness/` are listed
- **THEN** none has a name containing `.test.`

### Requirement: Swappable git lookups
The shipped git calls that only locate the repository, its top level, its git directory or its common git directory, or check that a folder is a work tree, SHALL be replaceable by a test with an in-process fake that reaches handler workers too. When no fake is installed they SHALL run git exactly as before.

#### Scenario: A fake git dir
- **WHEN** a unit test runs with the unit preload in a temp folder that has a `.git` directory and dispatches an event through the runtime to a handler worker
- **THEN** the runtime and the handler write their state under that `.git` directory and no git process starts

#### Scenario: Nothing injected
- **WHEN** the hook runtime runs in a real repository with no fake installed
- **THEN** it finds the git directory with `git rev-parse --absolute-git-dir`, as before

### Requirement: Isolated home folder
Every test run by the `package.json` test scripts or by the changed-file verify command SHALL have `HOME` set to a temporary folder and no `CLAUDE_CONFIG_DIR`, so no test writes the user's home or reads their telemetry settings. Package manager caches SHALL stay where they were.

#### Scenario: A developer with a receiver address
- **WHEN** the user's settings file holds an address and any of those test commands runs
- **THEN** no test sends to that address and the user's file is not read or written
