# node-test-suites Specification

## Purpose

How this repository's Node tests are placed, typed and run: unit tests next to their source or in a module's `tests/unit/` that start no outside program, integration tests in a module's `tests/integration/` or, when they span modules, under `tests/integrations/`, the commands that run them, and the rules that keep tests out of shipped files and away from the user's home folder.

## Requirements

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

### Requirement: Unit tests start no outside program
A unit test MAY use Node itself (the file system, temp folders, `worker_threads`, timers through the fake clock) and in-process fakes of outside tools and APIs. It SHALL NOT start an outside program (git, sh, Biome, semantic-release or a spawned `node`) and SHALL NOT talk to a real T3, MCP, OpenCode or Claude Code.

#### Scenario: A unit test runs git
- **WHEN** a test under `modules/` calls `execFileSync('git', ['status'])` during `pnpm run test:unit`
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

### Requirement: Tests are strictly typed TypeScript
Every test file and test helper SHALL be a `.mts` file using erasable syntax only, and `pnpm run typecheck` SHALL type-check all of them in strict mode. Shared test helpers SHALL be typed modules that unit and integration tests can both import. An in-process fake of a repository interface SHALL be typed against that interface (for example `RuntimeOptions`, `PluginOptions` or the git lookup type), so a change to the interface fails the type check.

#### Scenario: A JavaScript test file
- **WHEN** the files under `modules/`, `scripts/` and `tests/` are searched for `*.test.mjs`
- **THEN** nothing is found

#### Scenario: An interface changes
- **WHEN** `RuntimeOptions['setTimer']` changes its parameter types and the fake clock is not updated
- **THEN** `pnpm run typecheck` exits non-zero

### Requirement: Tests never ship
No test file or test helper SHALL be emitted into `dist/skills/*/assets/` or installed into `.agents/harness/`. A test SHALL prove it.

#### Scenario: A colocated test
- **WHEN** `modules/verify-gate/src/verify-gate/lib/run.test.mts` exists and the build runs
- **THEN** no `run.test.mjs` exists under `dist/skills/agent-harness-verify-gate/assets/`

#### Scenario: The installed copy
- **WHEN** the files under `dist/skills/*/assets/` and `.agents/harness/` are listed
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

### Requirement: Tests decide nothing from wall-clock time
No test under `modules/`, `scripts/` or `tests/` SHALL decide pass or fail by comparing an elapsed wall-clock time against a number: no assertion on a difference of `Date.now()` or `performance.now()` readings, and none on a duration the code measured with the real clock. `Date.now()` is allowed in tests for other uses: unique names, record timestamps and ages, deadlines passed in that are already expired, that a test expects to expire before the work ends (a held lock, a spin), or that the work must beat and that are at least the hang guard (30 s) ahead, readings that start a fake clock, and order checks between timestamps (`a <= b`, optionally plus the code's configured window, with no slack value). Fake-clock readings and a check that a reported duration is a non-negative integer are not timing assertions.

#### Scenario: A deadline test on a loaded machine
- **WHEN** the integration suite runs while every core is kept busy by other processes
- **THEN** every test gives the same result as on an idle machine

#### Scenario: A timeout that is removed
- **WHEN** the code's timeout under test is removed so the wait never ends early
- **THEN** the test fails by its outcome assertion or its hang guard, not by a measured duration

### Requirement: Deadline tests drive the clock or assert outcomes
A test of deadline or timeout behaviour inside one process SHALL drive the code's injected clock (`tests/support/clock.mts`), or `node:test` mock timers when it touches only global timers, and assert the outcome. A unit test SHALL wait for a checkpoint by awaiting the code's promise or polling on `setImmediate`, never on a real timer. A test of behaviour in another process SHALL assert what happened (exit, output, records written or not, connection closed, process group gone, lock released, or the order of these events), not how long it took.

#### Scenario: A lock window inside one process
- **WHEN** a test holds the session lock and advances the fake clock past the release window
- **THEN** the release resolves and the record is kept, with no real waiting

#### Scenario: A stalled receiver across processes
- **WHEN** a spawned hook's detached sender posts a report to a receiver that never answers
- **THEN** the test asserts that the hook exited with its normal output while the connection was still open, and that the connection closed after the body arrived

### Requirement: Waits are hang guards only
Any wait or child-process timeout whose expiry fails a test (a polling wait, a per-test timeout, a kill timer on a child the test runs) SHALL give up only after at least 30 s, so that it ends a hung test and never fails working code. `until` in `tests/support/process.mts` SHALL default to and never go below that limit. A sleep before a negative check (that something did not happen) is allowed in an integration test, since it cannot fail working code; in a unit test it SHALL be an advance of the fake clock.

#### Scenario: A polling wait
- **WHEN** a test calls `until(fn, 2000)`
- **THEN** the wait gives up only after at least 30 s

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

### Requirement: Integration tests set the test send budget
The integration test setup SHALL set the hook runtime's test send budget (`AGENT_HARNESS_SEND_BUDGET_MS`) for every integration test, to a value below the 30 s hang guard, including hooks a test calls in-process with its own environment when that hook sends to a test's receiver, and unit tests SHALL run without it.

#### Scenario: A slow start under load
- **WHEN** an integration test waits for a telemetry record on a machine whose cores are all busy
- **THEN** the record arrives within the hang guard

#### Scenario: Unit tests keep the defaults
- **WHEN** a unit test checks the 1 second report budget or the session-start send timeout on the fake clock
- **THEN** the variable is not set in its process

### Requirement: Durations in other specs are proved without measuring
A duration that another capability's spec states for production (a send window, a signal exit, a cut-off) SHALL NOT be checked by measuring elapsed time. Code that runs in the test's process SHALL be tested on the fake clock against its configured value; for code in another process or thread the test SHALL assert the outcome, and the hang guard catches a hang.

#### Scenario: A cut-off across processes
- **WHEN** a test checks that a hanging git call in `cwd` is cut off
- **THEN** it asserts that the hook finished while git still hung and that `CLAUDE_PROJECT_DIR` was kept, and measures no duration

### Requirement: Regex speed checks are deterministic
A test that guards a regular expression against a backtracking blow-up SHALL NOT measure time. It SHALL run the backtrack counter below on every `gates`, `commands` and `exempt` pattern of this repository's rule files and of their shipped and test copies, except the one pattern pinned by source, and the shape check below on every such gate and command pattern that starts with a command-position anchor. Each copy SHALL stay byte-identical to its rule file. Production SHALL keep compiling rule patterns with the `u` flag on the backtracking engine.

#### Scenario: The patterns checked
- **WHEN** the regex test runs
- **THEN** it reads the patterns of `.agents/hooked-rules/*.md`, of the superspec-setup reminder template, of the head-review rule example, of the example rules in the hooked-rules skill and of the test constants that copy them

#### Scenario: Production is unchanged
- **WHEN** the hooked-rules handler loads a rule file
- **THEN** it compiles the patterns with the `u` flag on the backtracking engine, as before

#### Scenario: A copy that drifts
- **WHEN** the head-review rule example, `GATE_SOURCE`, `EXEMPT`, `REPO_PUSH_GATE`, `REPO_PUSH_EXEMPT` or the superspec-setup reminder template differs from its rule file, or the command-position prefix in the hooked-rules skill's guide differs from the prefix of its example rules
- **THEN** the test fails and names the copy

#### Scenario: A rewritten pattern
- **WHEN** a pattern in this repository's rule files or their copies is rewritten for the linear engine or the shape check
- **THEN** a must-match and must-not-match table on the new source passes, and the existing delivery tests pass; the only commands whose result changed are those with an unquoted `;`, `&` or `|` in a prefix word or option value, a newline between the command's words, a quoted value spanning a newline, and, except in `repo-search-first.md`, a backtick substitution or a plain `(` or `)` in a value or a `$(…)` value holding a separator or a nested substitution (no longer matched), and a `$(…)` in any value or path prefix, such as `env A=$(b) git commit` or `$(npm bin)/rg x` (now matched), and, in `repo-search-first.md`, a value that ends in a lone `$` or holds a `$(` opening neither `$((` nor a substitution free of separators and parentheses (no longer matched)

### Requirement: Backtrack counter for nested quantifiers
The regex test SHALL run each pattern on adversarial inputs in a spawned `node` with V8's fallback on excessive backtracks, a fixed backtrack budget and the fallback trace on, and SHALL fail when any execution falls back. Each pattern SHALL compile under V8's linear engine (flag `l`), except one pinned by its exact source with its reason. The test SHALL check each match result: every pattern returns false on every input except the many-pushes input, on which the push-gating patterns (of `repo-push-verified.md`, `superspec-reminder.md` and its template) match; that the push rule still applies after its pinned exempt is checked outside the counter, as today.

#### Scenario: The control
- **WHEN** the counter runs the control pattern `^(a+)+$` on 30 `a`s and a `b`
- **THEN** it falls back, or the test fails

#### Scenario: The adversarial inputs
- **WHEN** the counter runs
- **THEN** its inputs include 60 000 spaces then `x`, runs of newlines, of `;a`, of `;a=`, of `(`, of ` timeout ;env`, of `;git -C x`, of `;gh -R x` and of backtick chains such as `` `git -C ` ``

#### Scenario: A nested quantifier
- **WHEN** a rule file of this repository gains a gate pattern with a nested quantifier over characters the inputs repeat, such as `(?:[^\S\n]+)+` before the command word, tested on 60 000 spaces then `x`
- **THEN** the test fails and names the rule and the pattern

#### Scenario: A lookahead added to a rule
- **WHEN** a rule file of this repository gains a pattern with a lookahead that is not in the reviewed list
- **THEN** the test fails because the pattern does not compile under the linear engine

#### Scenario: A Node without the trace
- **WHEN** the Node running the tests no longer prints the fallback trace
- **THEN** the control pattern produces no fallback line and the test fails

### Requirement: Shape check for separator-crossing prefixes
For a gate or command pattern that starts with a command-position anchor `(?:^|[<separators>])`, the regex test SHALL fail when any `*`, `+` or `{n,}` repeat anywhere after the anchor can match one of the anchor's separator characters, `\n` included. Characters matched by a substitution branch inside the repeated atom do not count; the one branch shape allowed is `\$\([^;&|\n()`]*\)` (a literal `$(`, a class excluding every separator and `)`, the closing `)`), and nothing looser. A backtick substitution branch is not allowed, because a backtick is a separator.

#### Scenario: A path prefix that crosses separators
- **WHEN** a gate's separator-free path prefix is changed to `(?:\S*/)?`
- **THEN** the test fails and names the rule and the repeat

#### Scenario: Whitespace that crosses a newline
- **WHEN** a gate's prefix uses `\s*` or `\s+` instead of horizontal whitespace
- **THEN** the test fails, because `\s` matches the separator `\n`

#### Scenario: An option value that crosses separators
- **WHEN** a gate's git option loop keeps `--?\w[\w-]*(?:=\S+)?`
- **THEN** the test fails, because `\S` matches `;`

#### Scenario: Every shipped gate passes
- **WHEN** the test checks, after the rewrite, this repository's rule files, the superspec-setup reminder template, the head-review rule example, the `gates:` and `commands:` lines of the example rules in the hooked-rules skill's code fences and the test constants
- **THEN** no repeat is reported

#### Scenario: A substitution in a value
- **WHEN** the rewritten `git … commit` gate of `repo-commit-types.md` is tested on the masked command `git -C "$(git rev-parse --show-toplevel)" commit -m x`
- **THEN** it matches, as the old gate did

### Requirement: Matcher speed checks count steps
`maskCommand` and `matchesPathGlob` SHALL take an optional step meter that does not change their results, and their speed tests SHALL bound the counted steps: character visits (an `indexOf` scan counting the span it scanned) by a fixed multiple of the input length, evaluated states, counted on a memo miss only, by `(pattern segments + 1) × (path segments + 1)`.

#### Scenario: A quadratic masker
- **WHEN** `maskCommand` rescans its input once per character
- **THEN** the step count for the long-command input exceeds the bound and the test fails

#### Scenario: A glob without its memo
- **WHEN** `matchesPathGlob` stops memoising its states
- **THEN** the repeated-globstar test exceeds the bound and fails

### Requirement: Contributor rule on timing
`AGENTS.md` SHALL state that tests must not assert on wall-clock time, that they inject the clock instead, and that a per-test timeout is a hang guard only.

#### Scenario: Reading the rules
- **WHEN** a contributor reads `AGENTS.md` before writing a test
- **THEN** it says not to assert on elapsed time and to inject the clock instead
