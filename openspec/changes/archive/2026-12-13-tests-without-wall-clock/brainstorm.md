# Brainstorm: tests without wall-clock time

Input: [#183 Make every test independent of wall-clock time](https://github.com/raidenyn/agentic-development-skills/issues/183),
a Hardening task of the accepted agent-harness RFC (board "Unified Agent Harness"). The issue is the design
approval: this brainstorm asks nothing it settles and decides the rest by `openspec/decision-policy.md`.

## Design Summary

No test decides pass or fail from how long something took. Every test that today compares an elapsed time,
a `Date.now()` difference, a `performance.now()` difference or a reported `durationMs` against a number is
rewritten by its kind:

1. **Speed checks** (no backtracking blow-up, "masks quickly", "globstars stay fast"): replaced by checks
   that measure work, not time.
   - Gate, command and exempt patterns (the owner's choice, "Counter + static shape check"): production
     keeps compiling them with `u` on V8's backtracking engine (the documented rule dialect). Two
     deterministic checks replace the timing:
     - **Backtrack counter, for nested-quantifier (exponential) blow-ups.** A spawned `node` with
       `--enable-experimental-regexp-engine --enable-experimental-regexp-engine-on-excessive-backtracks
       --regexp-backtracks-before-fallback=<K> --trace-experimental-regexp-engine` runs each pattern on the
       adversarial inputs; V8 prints a trace line when one execution exceeds K counted backtracks, which
       fails the test. V8 counts only some backtracks (not greedy single-class loops, and per start
       position), so this check catches exponential blow-ups only. The fallback, and so the trace, exists
       only for patterns the linear engine accepts, so each pattern must also compile with flag `l`.
     - **Static shape check, for the quadratic blow-up across start positions (strict).** A gate or
       command pattern that starts with the command-position anchor (`(?:^|[;&|\n(`])` or `(?:^|[;&|\n])`)
       is tried at every separator; if any repeat before the command word can match a separator, each
       start scans on through the following separators. A small test-side parser of the pattern source
       checks that no `*`, `+` or `{n,}` repeat anywhere after the anchor matches any of the anchor's
       separator characters, `\n` included, with no exemption (review round 4 showed the option loops after
       the command word are quadratic too, so the check covers the whole pattern; extending the owner's
       "rewrite all" to them is listed below). Review round 3 showed this fails
       every separator-anchored gate and command today: their `\s` crosses newlines (about 1.2 s of CPU
       on 10 000 newlines, growing with the square), and `timeout\s+\S+`, `nice … \S*` and assignment
       values cross `;&|`. So every one is rewritten (the owner's second choice, "Strict check, rewrite
       all"): in the prefix, `\s` becomes horizontal whitespace `[^\S\n]` and `\S` a separator-free class
       such as `[^\s;&|()`]`. A prototype of that rewrite ran every gate in about 3 ms on the worst input.
   - Lookaheads stop the counter. This repository's rule patterns and the shipped head-review rule example
     (`skills/agent-harness-hooked-rules/references/head-review.md`) use them: seven lookaheads in four rule
     files, the same four again in the shipped example and in the test copies. All but one are rewritten
     into exact lookahead-free equivalents (a trailing lookahead becomes a consuming group, which gives the
     same `test()` result; the mid-pattern `(?=[^\s=])` in the `-R`/`--repo` option is expanded into its
     alternatives). The push exempt's tempered token `^(?:(?!\bpush\b).)*\bpush\b…` has no lookahead-free
     form that stays linear on the backtracking engine, so it stays and is listed in the test by its exact
     source with the reason it is linear (anchored; the loop stops at the first `push`); any edit to it
     drops it from the list and fails the test until it is reviewed again.
   - `maskCommand` (a hand-written scanner) and `matchesPathGlob`: the shipped code takes an optional step
     meter; the test asserts the number of steps stays within a fixed multiple of the input length.
2. **Deadline and timeout behaviour inside one process**: the code under test takes its clock and timers
   as injected dependencies, in the shape the hook runtime already uses (`now`, `setTimer`, `clearTimer`)
   and the existing fake clock `tests/support/clock.mts` provides. The test moves time itself and asserts
   the outcome: timed out, no pass record, the notice text, the reported duration exactly.
3. **Tests across processes** (a spawned hook, a stalled telemetry receiver, a held lock in another
   process): assert what happened, not how long it took: the sender ended, the hook exited, the output
   is unchanged, the reported timeout or notice is present, the lock was released.

A generous per-test `timeout` (about 30 s) may stay as a hang guard only; it never decides pass or fail for
working code. `AGENTS.md` gets one line saying tests must not assert on wall-clock time.

Out of scope: changing any real deadline or timeout of the tools, retries or skips.

## Alternatives Considered

### Alternative A: Raise the limits, or scale them by load
- **Approach**: keep the time assertions, multiply each limit or scale it by `os.loadavg()`.
- **Pros**: smallest diff.
- **Cons**: still decides from time; a loaded machine still fails; a loose limit no longer catches the
  regression it guards.
- **Why not chosen**: the issue's outcome is "the same result on an idle and a fully loaded machine".

### Alternative B: `node:test` mock timers everywhere (`t.mock.timers`)
- **Approach**: mock global `setTimeout` and `Date` in each test instead of injecting a clock.
- **Pros**: no source change in the tools.
- **Cons**: does not mock `performance.now()`; mixes badly with real file-system and child-process awaits
  that the code under test makes between timers; does not reach a spawned process or worker.
- **Why not chosen**: the repository already has an injected clock and a fake clock helper; extending that
  one pattern is more predictable. Mock timers stay allowed where a test touches only global timers.

### Alternative C: Prove patterns by compiling them under the linear engine only
- **Approach**: a pattern that compiles with flag `l` is taken as safe.
- **Pros**: in-process, simple.
- **Cons**: production runs the backtracking engine; `^(a+)+$` compiles with `l` and still takes seconds
  there (found by the proposal review).
- **Why not chosen**: proves nothing about production.

### Alternative D: CPU-time budget for patterns
- **Approach**: bound the thread's CPU time (`process.threadCpuUsage`) of each match with a wide margin.
- **Pros**: covers every blow-up kind with no rule rewrites.
- **Cons**: still a time measure.
- **Why not chosen**: the owner chose the deterministic checks.

### Alternative E: Replace the gate regexes with a tokenizer
- **Approach**: parse shell commands with a small tokenizer so nothing can backtrack.
- **Pros**: removes the class of bug.
- **Cons**: gates are user-written patterns in rule files; replacing them changes the rule-file contract.
- **Why not chosen**: a contract change (policy: Stop). The linear-engine proof gives the same guarantee
  for the patterns this repository ships and tests.

## Agreed Approach

The issue's approach, by kind of test, with these calls: the existing `Clock` shape and
`tests/support/clock.mts` as the one fake clock; V8's linear engine as the proof for patterns, with
equivalent lookahead-free rewrites of this repository's rule patterns; a step meter for the two hand-written
matchers; outcome assertions for cross-process tests.

## Key Decisions

- One clock shape: `{ now, setTimer, clearTimer }` as in `src/hook-runtime/lib/runtime.types.mts`. Code that
  needs a clock takes it as an optional option defaulting to the real one. Each new option is additive.
- The regex proof is the backtrack counter (exponential) plus a static shape check (quadratic across
  starts), both deterministic: the owner's choice after the review showed that a linear-engine compile
  proves nothing for production and that V8's counter misses the quadratic case. Production keeps `u` and
  the backtracking engine (the rule dialect is a contract).
- The rewrite covers every copy, which stay byte-identical to their rule file: `.agents/hooked-rules/*.md`,
  the shipped example in `skills/agent-harness-hooked-rules/references/head-review.md`, the test constants
  `GATE_SOURCE` (`tests/support/head-review-gate.mts`) and `EXEMPT` (`head-review-gate.test.mts`).
  `REPO_PUSH_GATE` has no lookahead and is only checked; `REPO_PUSH_EXEMPT` keeps the pinned token.
- The push exempt's tempered token stays, pinned by exact source in a reviewed allowlist.
- The head-review exempts `\bready\b.*\s--undo…` and `\bmerge\b.*\s--disable-auto…` are unanchored and
  quadratic on a segment of many `ready` words (about 130 ms of CPU at 4 000 words, found by the review). This is
  older than this change, the rewrite does not make it worse, and real segments are short; it is not fixed
  here and is listed in the PR as a follow-up. The shape check covers gates and commands, not exempts.
- `maskCommand` and `matchesPathGlob` get an optional step counter; the default path does no extra work
  beyond an increment.
- Remaining `Date.now()` uses in tests that are not timing assertions stay (unique folder names, record
  timestamps, a far deadline passed in, ages of fixture records). The proof lists them.
- Every shipped tool whose source changes gets its `tool.json` version bumped once and `pnpm run
  harness:update` runs.
- Implementation should start after #182 lands (the issue's Order); the plan does not depend on it.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — four modified capabilities (`node-test-suites`, `agent-hook-runtime`, `verify-run-events`, `hooked-rules-delivery`; specs review round 1)
- No breaking spec change: holds — ADDED requirements and MODIFIED ones that only allow the test send budget or replace a time bound in a test scenario; injected clocks are optional options
- No migration: holds — no data, config or install migration
- Small work (8 or fewer checkboxes): fails — about 21 test files over three tools, plus source changes
- No sensitive area: holds — no security, money or data-loss area; no Ask or Stop row describes the work

## Decided without you

- Review mode: per-artifact (Small work fails).
- Reviewer: opus for all reviews (owner instruction: "Use Opus for review.")
- Change name `tests-without-wall-clock`; modified capabilities `node-test-suites`, `agent-hook-runtime`, `verify-run-events` and `hooked-rules-delivery` (the last three added in specs review round 1 so the main specs do not contradict the change after archive; the send-budget change is an additive contract extension, listed in the PR).
- Clock injection follows the existing `Clock` shape and `tests/support/clock.mts`; no new dependency.
- Gate patterns: backtrack counter plus static shape check (owner's choice, below); the other lookaheads
  rewritten into exact equivalents; the push exempt's tempered token pinned by source.
- Owner question (proposal review round 2): "How should these tests prove the patterns are safe?" Options:
  CPU-time budget (recommended), counter plus static shape check, run rules on the linear engine. Owner's
  answer: "Counter + static shape check".
- Owner question (proposal review round 3): every separator-anchored gate and command is quadratic today,
  not only `repo-search-first.md`; "How far should this change go?" Options: strict check and rewrite all
  (recommended), narrow check with a follow-up issue, CPU-time budget instead. Owner's answer: "Strict
  check, rewrite all".
- The strict check and the rewrite cover the whole pattern after the anchor, option loops included (review
  round 4: `';git -C x'` runs are quadratic too). This applies the owner's "rewrite all" to the same
  patterns; a prototype ran all 9 in at most 3 ms.
- Values in the rewritten patterns accept a whole `$(…)` substitution, which the handler does not mask,
  so `git -C "$(git rev-parse --show-toplevel)" commit` keeps matching (review round 5); the shape check
  allows exactly that substitution branch. Backtick substitutions in values are not accepted (owner's
  call after the proposal check round), so `` git -C `pwd` commit `` is a dropped row.
- The rewrite also changes the shipped copies: the superspec-setup reminder template and the hooked-rules
  SKILL.md prefix, example rules and speed sentence.
- In rules that match the whole command, the rewrite drops matches whose prefix word or option value holds
  an unquoted separator (`nice -n 1;x git commit`, `A=x;y rg`, `timeout 5;x gh pr create`) or a newline
  between the command's words (`git\ncommit`); in every rule, values whose substitution holds a separator
  or a nested substitution. Each change is listed in the PR with its table row (design D2).
- Follow-up for the PR: the head-review exempts are quadratic on long segments of repeated `ready`/`merge`
  words (pre-existing).
- `maskCommand` and `matchesPathGlob` take an optional step meter.
- Behaviour change in shipped code: `recordReport` (hook-runtime) rounds a report's deadline down to a
  whole millisecond, because a fractional host deadline could reach `AbortSignal.timeout`, which
  rejects it.
- No automated scan for timing assertions; the acceptance proof is a search with each remaining use explained.

- Design reviews 1-2: every integration test that waits for a telemetry record races a real send window
  (the 1 s report budget or the 900 ms session-start send). They get a test-only
  `AGENT_HARNESS_SEND_BUDGET_MS`, set to 20 000 for all integration tests in `isolate-home.mts` and to
  15 000 where the receiver is silent or stalled (design D3); the default values stay proved on the fake
  clock in unit tests. Listed in the PR.
- The contended-supervisor-lock delivery test moves in-process onto the fake clock (design inventory).
- Tests whose timing lives in a worker or child are cross-process (outcome and order checks); a fake clock
  whose times reach a worker starts at the real time; a test advances the fake clock only after a real
  checkpoint (design D1).
- `durationMs` keeps a monotonic default (`elapsedNow`, `performance.now`).
- Follow-up for the PR: superspec-setup keeps an existing reminder file, so repositories onboarded before
  this change keep the old reminder gate.
- The pre-review `tasks.md` draft was removed; the tasks step writes it from the reviewed design.
- Proposal review (per-artifact, reviewer opus): 5 rounds, cap reached on round 5, check round run, owner
  cleared. Stop list:
  - Round 5, high, "the rewrite stops gating commands that use `$(…)` or backticks": fixed by you:
    design.md, proposal.md, specs/node-test-suites/spec.md, brainstorm.md (values accept a substitution
    branch; the shape check allows it; changed rows listed) — owner kept the `$(…)` branch and chose to
    drop the backtick branch (below).
  - Low findings of round 5 fixed after the cap, as context: newline-between-words drops listed; exact
    value class per anchor stated; `waitForRecords` defaults and child-process timeouts added to D4; the
    spec scenario lists every copy and how the SKILL.md examples are read.
  - Reviewer in use: opus (owner instruction).
  - Check round, high, "backtick substitution branch reintroduces the quadratic": the backtick is an
    anchor separator and a closing backtick can open the next substitution, so chains such as
    `` '`git -C `'.repeat(8000) `` took about 3.4 s and passed both checks. Owner's call: "Go ahead with
    option 1" (drop the backtick branch; values accept only `$(…)`; `` git -C `pwd` commit `` becomes a
    dropped row listed in the PR). Change: design.md (shape-check exception, SUB, inputs, dropped rows),
    proposal.md (Impact), specs/node-test-suites/spec.md (exception, inputs), brainstorm.md. A prototype
    with only the `$(…)` branch ran `` '`git -C `' `` and `` '`A=`' `` runs (8 000 each) in at most 2 ms.
  - Check round, low: the spec scenario "A rewritten pattern" said "matches exactly the commands it
    matched before"; fixed: it now allows the rows the design lists as dropped or gained.

- Owner question (specs review round 2): the rewritten head-review gate stops matching `gh pr merge`/`ready`
  with a `-R` value that is a backtick substitution or a `$(…)` holding a separator or a nested
  substitution; today those are matched and denied by the fail-closed head-review reader. Options: accept
  the gap (recommended), a second pinned gate that keeps them denied, deny in the handler. Owner's answer:
  "Accept the gap". The requirement text is narrowed, a scenario shows a dropped form, and the PR lists the
  gap.
- Specs review round 2: the integration send budget is 20 000 (below the 30 s hang guard); four unit tests
  with real sleeps or near deadlines join the inventory; the guide's prefix and the push-rule test copies
  join the drift check.
- Design review (per-artifact, reviewer opus): 5 rounds, cap reached on round 5, check round run, owner
  cleared. Stop list:
  - Round 5, high, "in-process `runClaude` tests never see `AGENT_HARNESS_SEND_BUDGET_MS`": fixed by you:
    design.md (D3: every helper that passes its own `env` to an in-process `main` adds the variable; rows
    for lines 882 and 897; rows 802 and 826 named as in-process calls), brainstorm.md — owner kept it.
  - Low finding of round 5 fixed, as context: the silent or stalled receiver window is 15 000 instead of
    5 000, with its reason.
  - Reviewer in use: opus (owner instruction).
  - Check round, high, "SessionStart handler reports are still cut short by a real ~3 s deadline" (the
    report's `deadlineAt` is capped by the SessionStart work deadline, about 3 s after process start;
    `hook-runtime/telemetry.test.mts` lines 329, 352, 381). Owner's call: "Yes, fill free to rewrite the
    code to make it testable with no wall clocks". Change (option a, no shipped code needed): the report
    fixture also handles `turn.end` and the three tests drive the `Stop` payload; D3 says report waits use
    an event with a long host deadline.
  - Check round, high, "the import-loop test has no checkpoint and no route for its clock"
    (`supervisor.test.mts:68`). Owner's call: same answer. Change: `loadHandlers` and `startWorker` gain
    the optional `clock`, passed to `HandlerPool` and `WorkerRecord`; the test advances only once
    `clock.pending() === 1`.
  - Check round, low: fixed: the `claude.mts` line reference (436-438); `contract.test.mts:126` listed in
    D3; the contended-supervisor-lock row says `context()` gains a `lock` option.
- Owner's permission (design check round): shipped code may be rewritten wherever a test cannot otherwise
  run without the wall clock. Recorded in design D1.

- Specs review (per-artifact, reviewer opus): 5 rounds, clean on round 5 (no critical or high); its low
  findings fixed. The delta now also modifies `agent-hook-runtime`, `verify-run-events` and
  `hooked-rules-delivery`. The validator's "requirement text is very long" warnings are accepted.

- Tasks review (per-artifact, reviewer opus): 5 rounds, cap reached on round 5, check round clean (no
  critical or high); the round 5 high (the verify gate's clock route to `run.mts` and `verifyPass`) was
  fixed by you before the check round; the check round's low findings fixed.
- Tool versions: hook-runtime 0.9.0, hooked-rules 0.13.0, verify-gate 0.7.0 (next minor of each).

- Plan review (per-artifact, reviewer opus): 3 rounds, clean on round 3 (no critical or high); its low
  findings fixed. PR-bound items are collected here under "Decided without you" during apply.
- Task 1 review round 1: the short `ms` arguments at `until` call sites stay. `until(fn, ms, what)`
  cannot drop the middle argument without moving `what`, and `Math.max` raises every value to the 30 s
  guard, which is what the spec's `until(fn, 2000)` scenario expects; `tasks.md` 1.1 now says so. No
  behaviour change.
- Task 1 review round 1: the `untilPending` test at `clock.test.mts` does not assert that the timer was
  absent before it waited, and the three `setImmediate` turns in `opencode.test.mts`'s negative check
  have no comment tying them to the fake's delivery. Both are low findings left to the whole-branch
  review.
- Task 7 (rewritten rule patterns): the table `rewritten patterns match the same commands` in
  `delivery.test.mts` passed on the old sources with these rows marked as changing and passes on the
  rewritten sources with them flipped. Dropped:
  - a prefix word or option value with an unquoted `;`, `&` or `|`: `nice -n 1;x git commit`,
    `timeout 5;x gh pr create`, `git -C a;b commit`, `A=x;y rg`, `git -C a;b push`;
  - the command's words separated by a newline: `git\ncommit`, `git -C x\ncommit`, `gh pr\ncreate`
    (the commit gate and the reminder gate), `pnpm\nrun build`, `node scripts/harness-contract.mts\nacknowledge`;
  - a value holding a substitution with a separator, a parenthesis or a nested substitution:
    `git -C "$(a; b)" commit`, `gh -R "$(echo $(x))" pr merge 5`;
  - a quoted value spanning a newline (`git -c x="a\nb" commit`) and an unquoted value holding a plain
    parenthesis (`git -c x=a(b) commit`);
  - a value holding a backtick substitution: `` git -C `pwd` commit ``, `` gh -R `catr` pr merge 5 ``,
    `` git -C `pwd` push ``. The head-review gap the owner accepted (specs review round 2) is
    `` gh -R `catr` pr merge 5 ``: before, the gate matched and the fail-closed reader denied it; after
    the rewrite the command runs without the head-review check. A backtick value with a space
    (`` gh -R `cat r` pr merge 5 ``, the spec's `` `echo a/b` `` form) had never matched, so its table
    row is unchanged.
  Gained: `env A=$(b) git commit` and `env A=$(b) git push`, which the old value class dropped at the
  `(`. The push rule and its exempt in `repo-push-verified.md` are untouched (the exempt's exact source
  is still pinned).

- Deadline classification (tasks 6.11 and 1.2; D5). Every hit of the two searches, by kind:
  - **Must beat, on the hang guard** (`Date.now() + HANG_GUARD_MS` or more): the handler-context defaults and
    inline deadlines in the `conductor-stop`, `handler`, `head-review-gate`, `children-state`,
    `lib/head-review`, `session`, `verify-gate/lib/report`, `delivery` and `verify-gate/run` tests; the
    `supervisor` proof deadline, arming host deadlines and the throwing timer's handler budget; the
    `failure.test.mts` never-settles script; `tests/support/verify.mts` (`fire` 60 000, `proofCtx` the
    guard). Child timeouts and races: `claude-signals` exit waits, `claude-checkout` self-timeout,
    `hooked-rules/cli` `execRunner` calls, `opencode-adapter` "hung" races; `waitForRecords`, `until`,
    `groupsAliveAfter`, `runBounded` (Task 1).
  - **Must beat, now on the fake clock or a checkpoint instead of a time**: `supervisor` handler budgets
    that real work had to beat (git filter, spawned child, late trace, fail-closed arming, the reap after
    the handler answered); `failure.test.mts` "arm before the budget" handlers now throw after arming;
    `claude-signals` arms, then round-trips a proof before writing its marker; `delivery`
    bump-behind-queue (await plus test timeout); `capability-handler` redelivery (poll); `state-process`
    lock owner holds until both contenders answered; `verify-hosts` waits for the `no-change` trace line.
    Already on the fake clock (Tasks 10 to 13): the `clock.now() + …` hits in the `runtime`, `gate`,
    `handler`, `session`, `head-review-gate`, `failure`, `supervisor`, `delivery` and `verify-handler`
    tests.
  - **Expected to expire** (load only makes it expire sooner): held-lock or contended deadlines
    (`run.test.mts` +300, `verify-handler` `budgetMs` 600 and 1800), never-settling or looping handlers'
    `timeouts`, `c.spawn` `timeoutMs: 100`, `execRunner` 200, `timeoutSeconds: 1`,
    `close({ cleanupDeadline: +1500 })` on a TERM-trapping group.
  - **Already expired**: the `Date.now() - 1` rows.
  - **Not a limit**: teardown `closeAll({ cleanupDeadline: +1000 })`; `now: () => Date.now() + offset`;
    pure values (`eventDeadlines`, the `harness-contract` fixture, mocked `Date.now` rows, config and
    `settings.json` values that are only written or validated); child fixtures' own timers and handler
    delays; sleeps before a negative check (D4); `reject(` on errors; `items =` false positives;
    `skills.test` 240 000 (above the guard).
  - **Must beat, on the test clock** (D7), where no test value reaches the budget: every spawned hook
    that loads handlers (2 s load budget, the Claude entry's work budgets, `hooked-rules` `tool.before`
    20 s) runs slow, the two test-written OpenCode plugin hosts of `telemetry` included; in-process
    OpenCode plugin set-ups stretch the load timer (set-up only: replacement workers started later keep
    2 s); the `verify-hosts` 5 s
    default is read as `c.deadline - Date.now()` on the slow clock. In-process `main()` rows in
    `failure` pass `hostDeadline` twice the guard or hold `setTimeout`. Handlers on the default 5 000 ms
    budget with real workers keep `guardDeadlines` and `loadBudgetMs`. `opencode-adapter`
    `sleep(15..100)` before a positive assertion: in-process handlers, no async I/O in the adapter, so
    the work ends in microtasks before any timer (all 142 tests also pass with those sleeps at 0 ms).
  - **Expected to expire after a checkpoint, on the held clock** (D7): the two stale-settings denies
    (fixture timeout back to 10 s), the two retired-worker rows (back to 12 s), the two `exit_kind`
    timeouts, the hung git cut-off and the signalled rows of `claude-signals`.
  - **`child_process` limits** (D7): `state.mts` `gitCommonDir`/`showToplevel` (2 s), `supervisor`
    `getconf` (2 s) and `execRunner` are real system limits that the clock does not reach. The preload
    stretches them in clocked hooks, `stretchChildTimeouts()` in the test files that run shipped code
    in process (workers included), `childLimitsEnv()` in spawned programs on their own clock. A git
    that answers `--git-common-dir` after 3 s failed a spawned Stop with `spawnSync git ETIMEDOUT`
    without the preload and passed with it. The list was checked by a recorder over the whole suite
    (D7), not by reading.
  - **Expected to expire on the real clock**: `verify-gate` "a contended run sends nothing" (a slow
    machine only ends it sooner; nothing outside the hook shows that it waits).
- `build/smoke.test.mts` never ran since #92: importing `send.mjs` calls `process.exit(0)`, so the
  file reported one passing test and ran neither. It now imports the entries that run on import in a
  child, and its spawned Stop runs slow.
- Owner decision (Task 14 fix): budgets below 30 s that no test can raise are met by mocking the clock
  inside the hooks from the test side (`tests/support/test-clock.mts`); no shipped code change and no
  budget environment variable (design D7). Nothing of tasks 1.2 and 6.11 is left unmet.
- Harness contract (Task 14 fix round 3, replaces the earlier Task 14 note): "Test-only change to
  tests/integrations/hook-runtime/contract.test.mts (its spawned hook runs on the test clock);
  tests/integrations/verify-gate/contract.test.mts was changed test-only earlier in this PR.
  contract.json unchanged, no eventVersion bump, stored events and the agent-stats parser
  unaffected."
- Proof, temporary breaks (task 7.3; each applied to the source, `pnpm run build` where the test runs the
  built assets, then reverted and rebuilt). Each failed its test:
  - `(?:[^\S\n]+)+` before `rg` in the first gate of `repo-search-first.md`: `backtrack counter finds no
    fallback`: `AssertionError: the counter fell back for .agents/hooked-rules/repo-search-first.md gates[0]
    on input 11 (..., 60001 characters)`. The shape check passed, as expected for this kind.
  - the same gate's path prefix before `rg` as `(?:\S*/)?`: `shipped anchored patterns pass the shape check`:
    `AssertionError: .agents/hooked-rules/repo-search-first.md gates[0] crosses no separator`,
    `actual: [ { index: 308, repeat: '\\S*' } ]`. The counter passed, as expected for this kind.
  - the masker rescanning from the start at every character: `a heredoc body with unclosed substitutions
    masks quickly`: `masking took 1200560037 steps at 60014 bytes`; `a long command masks quickly`:
    `masking took 20000300000 steps at 200000 bytes`.
  - `matchesPathGlob` without its memo lookup: `repeated globstars evaluate each segment pair at most once`:
    `the matcher evaluated 1832512 states, bound 390`. The first try showed that the old inputs (12
    globstars, 50 segments) never return without the memo, so the file hung and the assertion was never
    reached; the inputs are now 6 globstars and 24 segments.
  - the `onSignal` release bound removed: `onSignal bounds a release that never settles at about 1 s`:
    `Error: fake clock: 0 timers pending after 1000 turns, expected 1`.
  - `await reportSessionStart(...)` in `opencode-dispatch.mts`: `silent receiver, opencode: the prompt hook
    does not wait for the send`: `Error: timed out waiting for the prompt hook` (the 30 s guard).
- Proof, load runs (task 7.4; 6 cores). Each batch, run as one background command:

  ```bash
  pids=; trap 'kill $pids' EXIT; trap 'exit 130' INT TERM
  for i in $(seq "$(nproc)"); do node -e 'for(;;){}' & pids="$pids $!"; done; echo $pids > <scratchpad>/load-pids
  for n in $(seq 5); do pnpm run test:integration || exit 1; done
  ```

  - First batch at `e1d944e2`: runs 1 to 3 passed 1358/1358; run 4 failed 1357/1358 and the batch stopped.
    `supervisor.test.mts` "an event that ended during the reap gets an error and leaves no held lock":
    `the acquire failed with the event-ended error`, `actual: ''`, `expected: /ended/`. Cause: the test
    waited for the file to exist, and `writeFileSync` creates it before it writes (the same wait is on
    `main`). Reproduced by widening that window (same output with the old wait, pass with the new one).
    Fixed test-side in `1303209c`, with three more waits of the same shape (`supervisor` spawn abort,
    `run.test.mts` two sleeper rows, `verify-handler` aborted handler, where an early read would have been
    pid 0 and `kill(-0)`).
  - The count then restarted from zero at `1303209c`: batch A 5 of 5 and batch B 5 of 5, each run
    1358 pass, 0 fail, 0 cancelled, 0 skipped (260 to 304 s per run, 1-minute load 9.4 to 15.4). `pgrep -f
    'for\(;;\)'` found nothing after each batch.
- Proof, checks and Node 24.0.0 (task 7.5): `pnpm run check`, `node scripts/skills.mts validate` (0 errors;
  2 length warnings on skills this change does not touch) and `claude plugin validate .` pass. On Node
  24.0.0: `delivery.test.mts` 114/114, `regex-shape.test.mts` 4/4 (K unchanged at 1 000 000, the control
  falls back, no pattern does), and `node --run test:tools` 1030 + 874 pass, 0 fail.
- What still runs on real time (D7): the test-budgeted telemetry send (D3); the 2 s load budget of a
  replacement worker started after set-up was stretched or a held clock released, and in the contended
  `verify-gate` run; the plugin's 1 to 6 s lookup and dispose timers against a fake context; the default
  and declared budgets of in-process handler objects and their worker abort timers, and of spawned hooks on
  the real clock; the `claude-signals` exit timers started after release; `performance.now` (recorded
  durations only), `AbortSignal.timeout`, `new Date()`, `setInterval` and `node:timers`; the 200 ms
  `execRunner` expiry row; "a contended run sends nothing", which load cannot fail but could let pass
  without testing the wait. The retired-worker rows do not pin the exact budget.
- Both tests in `tests/integrations/build/smoke.test.mts` had been silently skipped since #92; they run now.
- Remaining `Date.now()` and `performance.now()` in test files and test support (178 lines; none bounds how
  long real work took except the one marked):
  - Start value of a fake clock or a test epoch (the value is never compared with elapsed time): `src/hook-runtime/claude.test.mts`:141, `src/hook-runtime/lib/runtime.test.mts`:754, `src/hook-runtime/lib/versions.test.mts`:274/297/326/357, `src/hooked-rules/handler.test.mts`:227/242/398, `src/hooked-rules/head-review-gate.test.mts`:205/251/327, `src/hooked-rules/lib/session.test.mts`:179/203/226/523, `src/verify-gate/lib/gate.test.mts`:13, `hook-runtime/claude-signals.test.mts`:101, `hook-runtime/opencode-adapter.test.mts`:303/885/2055/2249/2287/2334/2371/2515, `hook-runtime/session-timing.test.mts`:23, `hook-runtime/supervisor.test.mts`:102/143/161/205/235/853/958/1018/1067/1094, `hooked-rules/delivery.test.mts`:1329/2128, `verify-gate/run.test.mts`:60/96/247/345, `verify-gate/verify-handler.test.mts`:382/938/982.
  - Deadline on the 30 s hang guard or further (`+ HANG_GUARD_MS`, `+ 60_000`, `+ budgetMs`): `src/hooked-rules/conductor-stop.test.mts`:112, `src/hooked-rules/handler.test.mts`:101, `src/hooked-rules/head-review-gate.test.mts`:114, `src/hooked-rules/lib/children-state.test.mts`:93, `src/hooked-rules/lib/head-review.test.mts`:66, `src/hooked-rules/lib/session.test.mts`:59, `src/verify-gate/lib/report.test.mts`:17, `hook-runtime/failure.test.mts`:121/184, `hook-runtime/supervisor.test.mts`:292/1130/1155/1171/1187/1226, `hooked-rules/delivery.test.mts`:131/1559/2023/2107, `hooked-rules/head-review.test.mts`:130, `verify-gate/run.test.mts`:30/238, `tests/support/verify.mts`:182/204.
  - Teardown or cleanup bound (`closeAll`/`close` `cleanupDeadline`), no assertion on it: `hook-runtime/claude-signals.test.mts`:144, `hook-runtime/failure.test.mts`:112/521/547/575/620/639.
  - Deadline that is meant to expire (contended lock, TERM-trapping group); load only makes it sooner: `hook-runtime/supervisor.test.mts`:1258, `verify-gate/run.test.mts`:447.
  - Already expired on purpose (`Date.now() - 1`): `src/hooked-rules/conductor-stop.test.mts`:469, `src/hooked-rules/lib/head-review.test.mts`:339, `hooked-rules/delivery.test.mts`:1744/2242/2244.
  - Unique file, folder or process tag: `src/hook-runtime/lib/runtime.test.mts`:311/345/375, `src/shared/lib/install.test.mts`:119, `hook-runtime/claude-signals.test.mts`:300, `hook-runtime/failure.test.mts`:30, `hook-runtime/supervisor.test.mts`:45/96/204.
  - Stored data: lock, record, event and ref timestamps, or an age set in the past: `src/hooked-rules/handler.test.mts`:367/431, `src/hooked-rules/lib/head-review.test.mts`:350/351, `src/hooked-rules/lib/session.test.mts`:285/550, `src/shared/lib/state.test.mts`:126/203/221/233/239/251/253/267/268/270/271/277, `hook-runtime/opencode-adapter.test.mts`:3069, `hook-runtime/session-timing.test.mts`:48, `hook-runtime/supervisor.test.mts`:950, `hooked-rules/delivery.test.mts`:102/111/1941/1976, `project-conductor/restart-recovery.test.mts`:946, `verify-gate/contract.test.mts`:146, `verify-gate/telemetry.test.mts`:133/147/598/599, `verify-gate/verify-handler.test.mts`:553, `tests/support/opencode.mts`:129.
  - Injected `now` that passes real time through, plus a test offset where one is set: `src/hooked-rules/handler.test.mts`:462, `hook-runtime/failure.test.mts`:512/537/627, `hook-runtime/opencode-adapter.test.mts`:1866/2100/2148/2186/2218/3091/3139/3185/3230/3273/3313.
  - One reading used as the fixed `now` of an in-process call; arithmetic against it is exact: `src/hook-runtime/claude.test.mts`:128, `hook-runtime/failure.test.mts`:103.
  - Presence or order only: one reading is compared with another of the same process (`closed >= bodyAt`, receipt time between two readings): `hook-runtime/telemetry.test.mts`:118/122, `verify-gate/telemetry.test.mts`:149/610/613.
  - Polling loop of a hang guard or of a quiet window before a negative check (design D4): `verify-gate/contract.test.mts`:328/330, `verify-gate/verify-hosts.test.mts`:217/218/223, `tests/support/process.mts`:173/174.
  - The only duration assertion left: `c.deadline - Date.now()` in `(4000, 5000]`, read on the slow test clock (design D7), where 1 000 ms of it last 100 real seconds: `verify-gate/verify-hosts.test.mts`:477.
  - The test clock and its own tests (the reading is of the mocked or real clock under test): `build/test-clock.test.mts`:34/36, `tests/support/test-clock.mts`:255, `tests/support/test-clock.test.mts`:55/59/68/87/96/99/129.
  - Benchmark, not a test: the measurement is its output (`node --test` does not run it): `bench/no-change.mts`:47/58/94.
  - Spike fixtures: log timestamps, no assertion: `tests/support/fixtures/spike/claude-hook-children.mjs`:7/14/16/22, `tests/support/fixtures/spike/claude-hook.mjs`:6, `tests/support/fixtures/spike/opencode-child-block.mjs`:3, `tests/support/fixtures/spike/opencode-log-handler.mjs`:8, `tests/support/fixtures/spike/opencode-plugin.mjs`:6, `tests/support/fixtures/spike/opencode-slow-after.mjs`:3.
- Follow-ups found on the way, not fixed here: `VERIFY_NO_CACHE=1 node scripts/verify.mts` fails at
  `tests/integrations/scripts/verify.test.mts:393` (pre-existing: the spawned turn end inherits the flag);
  `waitForTurn` in `ledger.mts` never clears the losing timer.
- Head review (opus, owner instruction "Use Opus for review."). Round 1: 0 critical, 1 high, 3 low. High:
  `repo-search-first.md` took exponential time on repeated `$(…)`; fixed in 269e4340 with `$` branches that
  cannot overlap, which drops values ending in a lone `$`. Lows fixed there too. Round 2: 0 critical,
  0 high, 2 low (spec wording; backreferences in the shape check), both fixed after the round.
- Merge despite a full test run about 4.5 s slower than `main`: the owner's answer "Approve. Merge it."

## Open Questions

None.
- Full test run time (owner: "Please compare time to run all tests before and after the changes ...
  Merge the PR only it decreases the number."): the branch is slower, so the pull request is not merged.
  Same 6-core machine, unloaded, Node 26.15.0, `pnpm run test:unit` then `pnpm run test:integration`,
  three alternating rounds, `main` at 7f2fe95a against the branch at a01c1845:
  | wall seconds | round 1 | round 2 | round 3 | median |
  |---|---|---|---|---|
  | `main` unit + integration | 148.9 | 151.2 | 146.3 | 148.9 |
  | branch unit + integration | 161.2 | 159.5 | 153.0 | 159.5 |
  Integration alone: `main` 138.9 / 146.9 / 142.0, branch 156.9 / 156.1 / 148.9. The branch runs 1382
  unit and 1370 integration tests, `main` 1356 and 1359. Slowest branch tests: one of 29 s (the +30 s
  host deadline of D5) and four of 13 to 17 s (silent or stalled receivers on a 15 s send budget).

