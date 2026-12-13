## ADDED Requirements

### Requirement: Tests decide nothing from wall-clock time
No test under `src/`, `scripts/` or `tests/` SHALL decide pass or fail by comparing an elapsed wall-clock time against a number: no assertion on a difference of `Date.now()` or `performance.now()` readings, and none on a duration the code measured with the real clock. `Date.now()` is allowed in tests for other uses: unique names, record timestamps and ages, deadlines passed in that are already expired, that a test expects to expire before the work ends (a held lock, a spin), or that the work must beat and that are at least the hang guard (30 s) ahead, readings that start a fake clock, and order checks between timestamps (`a <= b`, optionally plus the code's configured window, with no slack value). Fake-clock readings and a check that a reported duration is a non-negative integer are not timing assertions.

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
Shipped code that a test drives in its own process and thread, and that waits for a deadline, a timeout or a lock window or measures a duration it reports, SHALL take `now`, `setTimer` and `clearTimer` as optional injected dependencies in the shape of the hook runtime's `Clock` (only `now` where it sets no timer, replacing every reading that decides a deadline, a timeout or a lock window). Excluded, because tests check them across processes or no test drives them: record timestamps such as ledger `at` fields, the Claude Code git cut-off, signal cleanup deadline and `bounded()`, the CLI-only `exec-runner.mts`, the age windows of `src/shared/lib/state.mts`, `AbortSignal.timeout` in `src/shared/lib/telemetry.mts` and `pruneCalls` in the verify-gate handler, and a reported duration SHALL read an optional `elapsedNow`. With nothing injected it SHALL use the real clock and timers, and its deadlines, timeouts and reported durations SHALL be the same as before.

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
- **THEN** a must-match and must-not-match table on the new source passes, and the existing delivery tests pass; the only commands whose result changed are those with an unquoted `;`, `&` or `|` in a prefix word or option value, a newline between the command's words, a quoted value spanning a newline, and, except in `repo-search-first.md`, a backtick substitution or a plain `(` or `)` in a value or a `$(…)` value holding a separator or a nested substitution (no longer matched), and a `$(…)` in an assignment value such as `env A=$(b) git commit` (now matched)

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

## MODIFIED Requirements

### Requirement: Integration tests live under tests/integrations
A test that needs a real outside program, or real time to pass (a hang guard or a sleep before a negative check), SHALL live under `tests/integrations/` as a `*.test.mts` file. Fixtures and helpers only integration tests use SHALL live under `tests/integrations/`; those both suites use SHALL live under `tests/support/`. An integration test SHALL use real programs and SHALL mock only dependencies too heavy to run in a test.

#### Scenario: The file-tree snapshot tests
- **WHEN** the tests for `src/verify-gate/lib/tree.mts`, which run `git write-tree` and `git read-tree`, are listed
- **THEN** they are under `tests/integrations/`
