## Why

Tests with fixed time limits fail whenever the suite runs under load: a full verify runs about five integration files at once on six cores while other worktrees verify too. Since 2026-12-04 the regex speed test alone failed in 49 sessions, and the same group of deadline and timing tests blocks turn ends and required checks on changes that never touched them. #170 fixed one; the group still fails. Every test must give the same result on an idle machine and on a fully loaded one.

## What Changes

**Speed checks**
- From: a test times a regex match, `maskCommand` or `matchesPathGlob` and fails above 100 ms or 1 s.
- To: gate, command and exempt patterns keep running on V8's backtracking engine with flag `u` in production. Two deterministic checks replace the timing (the owner's choice): a backtrack counter in a spawned `node` (`--enable-experimental-regexp-engine`, `--enable-experimental-regexp-engine-on-excessive-backtracks`, `--regexp-backtracks-before-fallback=<K>`, `--trace-experimental-regexp-engine`) catches nested-quantifier blow-ups, and a strict static shape check catches the quadratic blow-up across start positions, which the counter does not see: no repeat anywhere after a pattern's command-position anchor may match any of the anchor's separators, `\n` included. The counter needs patterns the linear engine accepts, so each pattern also compiles with flag `l` (alone; the linear engine rejects `l` with `u`). `maskCommand` counts character visits and `matchesPathGlob` its evaluated `(pattern segment, path segment)` states through an optional meter; the tests bound the counts by the input length and by `(pattern segments + 1) × (path segments + 1)`.
- Reason: work is the same on any machine; time is not.
- Impact: non-breaking. The lookaheads in this repository's rule patterns, in the shipped head-review rule example and in the test constants that copy them are rewritten into exact lookahead-free equivalents, except the push exempt's tempered token, which has no linear lookahead-free form and is pinned by its exact source in a reviewed list. The shape check finds every separator-anchored gate and command quadratic today (about 1.2 s of CPU on 10 000 newlines; `repo-search-first.md` also on `;a` runs). The option loops after the command word are quadratic the same way (`';git -C x'` runs). Each pattern gets, after its anchor, horizontal whitespace `[^\S\n]` instead of `\s` and separator-free classes instead of `\S` and negated classes (the owner's choice), with values that still accept a whole `$(…)` substitution, which the handler does not mask; backtick substitutions in values are no longer accepted (owner's choice: the backtick is an anchor separator, so no linear form exists). Matches change only where the shell would not run the gated command as one command (an unquoted `;&|` in a prefix word or option value, or a newline between the command's words, in rules that match the whole command) or where a value holds a backtick substitution or a `$(…)` that itself holds a separator or a nested substitution (in every rule); `git -C "$(git rev-parse --show-toplevel)" commit` and `git -C $(pwd) commit` keep matching. Every change is listed in the PR.

**Deadline and timeout tests inside one process**
- From: a test waits real time and asserts `elapsed < N` or `elapsed >= N`.
- To: the code takes its clock and timers as optional injected dependencies (`now`, `setTimer`, `clearTimer`, as the hook runtime already does); the test drives `tests/support/clock.mts` and asserts the outcome: timed out, no pass record, the notice, the exact reported duration.
- Impact: additive options in the shipped tools; their real deadlines and timeouts do not change.

**Tests across processes**
- From: a spawned hook or a stalled receiver is timed against a budget.
- To: the test asserts what happened: the sender ended, the hook exited, the output is unchanged, the reported timeout or notice is present, the lock was released, or the order in which these happened.
- Impact: a test-only environment variable, `AGENT_HARNESS_SEND_BUDGET_MS`, which the integration test setup sets so that a record still arrives when a loaded machine starts the sender late; without it the 1 s report budget and the 900 ms session-start send are unchanged. Three report tests move from the SessionStart to the Stop event, whose host deadline leaves room. The owner allows rewriting shipped code wherever a test cannot otherwise run without the wall clock.

**Rule for new tests**
- `AGENTS.md` states that tests must not assert on wall-clock time; a generous per-test `timeout` may stay as a hang guard only.

Out of scope: changing any real deadline or timeout, retries or skips.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `node-test-suites`: adds requirements that no test decides pass or fail from elapsed time, that the tools' clocks and timers are swappable for tests, and that speed checks measure work; integration tests set the test send budget; the integration-test placement rule no longer names the wall clock.
- `agent-hook-runtime`: adds the test send budget (`AGENT_HARNESS_SEND_BUDGET_MS`); the 1 second send and report windows allow it when set.
- `verify-run-events`: the reporting budget allows the hook runtime's test send budget when set.
- `hooked-rules-delivery`: the "Long command stays fast" scenarios are proved by the backtrack counter and the shape check instead of a time bound; the command-position requirement states which values still match; the head-review requirement no longer covers a `-R` value that is a backtick or nested `$(…)` substitution (owner's choice).

## Impact

- Tests: 19 files under `src/` and `tests/integrations/` (hook-runtime, verify-gate, hooked-rules) with timing assertions, listed with their kind in design.md, plus every short-limit `until` wait. Other `Date.now()` uses in tests (unique names, record ages, deadlines passed in) stay and are listed in the proof.
- Source: optional clock or timer options in `src/hook-runtime/`, `src/verify-gate/` and `src/hooked-rules/` modules that the rewritten tests drive; an optional step meter in `src/hooked-rules/lib/mask.mts` and `src/verify-gate/lib/triggers.mts`. Each changed tool's `tool.json` version is bumped once and `pnpm run harness:update` rebuilds `skills/*/assets/` and `.agents/harness/`.
- Rules: lookahead-free rewrites in `.agents/hooked-rules/repo-head-review-ready.md`, `repo-search-first.md` and `repo-harness-tools.md`; separator-free prefixes in every separator-anchored pattern: `repo-commit-types.md` (2 gates), `repo-harness-event-contract.md`, `repo-harness-tools.md`, `repo-head-review-ready.md`, `repo-search-first.md` and `superspec-reminder.md` (gate and 2 commands); the same rewrites in the shipped copies `skills/superspec-setup/references/superspec-reminder.md` (installed by superspec-setup in other repositories) and `skills/agent-harness-hooked-rules/references/head-review.md`, in the command-position prefix, example rules and speed note of `skills/agent-harness-hooked-rules/SKILL.md`, and in the test constants `GATE_SOURCE` (`tests/support/head-review-gate.mts`) and `EXEMPT` (`src/hooked-rules/head-review-gate.test.mts`), each copy byte-identical to its rule file. `repo-push-verified.md` is anchored at `^` and keeps its gate. `repo-push-verified.md` and its test copy `REPO_PUSH_EXEMPT` (`tests/integrations/hooked-rules/delivery.test.mts`) keep their tempered token.
- Docs: one line in `AGENTS.md`.
- Proof: a temporary break per kind of test, 10 integration runs in a row under full CPU load, and the search for remaining clock uses, all carried by tasks.md.
- Test support: `tests/support/regex-shape.mts`, the shape check, with its unit test.
- Follow-up, not fixed here: superspec-setup keeps an existing reminder file, so repositories onboarded earlier keep the old reminder gate.
- Follow-up, not fixed here: the head-review exempts are quadratic on long segments of repeated `ready` or `merge` words (pre-existing, about 130 ms of CPU at 4 000 words).
- No new dependency. Best started after #182 lands.
