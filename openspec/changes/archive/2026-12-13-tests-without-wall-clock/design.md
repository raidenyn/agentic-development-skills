# Design: tests without wall-clock time

## Context

The suite has about 40 assertions that compare an elapsed wall-clock time against a number, plus a polling
helper, `until` in `tests/support/process.mts`, whose callers pass limits of 0.5 to 4 s. Under load (a full
verify runs about five integration files at once on six cores, while other worktrees verify too) these
fail on working code. The issue lists the worst offenders; the inventory below is the full set found by
`grep -rnE "assert\.ok\([^)]*[<>]=? *[0-9_]{2,}"` and `grep -rn "Date.now() - \|performance.now() - "` over
`src/`, `scripts/` and `tests/`.

What exists already:

- The hook runtime takes an injected clock: `RuntimeOptions` has `now`, `setTimer` and `clearTimer`
  (`src/hook-runtime/lib/runtime.mts`, `runtime.types.mts`), and so does the OpenCode adapter
  (`src/hook-runtime/lib/opencode-adapter.mts`, `setTimer = setTimeout`).
- `tests/support/clock.mts` is a fake clock typed against `RuntimeOptions`: `now`, `setTimer`,
  `clearTimer`, `advance(ms)` and `run(promise)`. `runtime.test.mts`, `children-state.test.mts`,
  `failure.test.mts` and `opencode-adapter.test.mts` already use it.
- `src/hooked-rules/lib/children-state.mts` and `src/hook-runtime/claude.mts` take a `now` function.
- The spec `node-test-suites` already says unit tests use "timers through the fake clock".

What does not, and gets an optional clock (D1): `src/hook-runtime/lib/versions.mts` (send timeout),
`src/hook-runtime/lib/supervisor.mts` (`killGroups`, load budget, cleanup deadline),
`src/hook-runtime/claude.mts` (`onSignal` 1 s release bound; the git call cut-off is tested only across processes and gets no clock),
`src/hooked-rules/handler.mts` (release window, proof reserve, `expired`),
`src/hooked-rules/lib/ledger.mts` (`holdLock`: `WAIT_MS`, `RETRY_MS`, its `sleep` and `Date.now()`
readings; `session.mts` only calls it), `src/hooked-rules/lib/head-review-proof.mts` (`spawnRunner`'s timer
and the proof cutoff, "head-review: proof timed out"; the module `head-review-gate.test.mts` imports),
`src/verify-gate/lib/run.mts` (run limit, kill escalation), `src/verify-gate/lib/gate.mts` (lock wait,
`durationMs` from `performance.now()`) and `src/verify-gate/handler.mts`. `head-review.mts` is driven
in-process by the proof (`head-review-proof.mts` imports `checkHeadReview`) and its `bounded()` reads
`state.input.deadline - Date.now()` (line 95): `checkHeadReview`'s input takes an optional `now`, which
the proof fills from its clock. `exec-runner.mts` is used only by the CLI and stays as it is.

What stays without a clock because it runs in another thread or process, where an injected object cannot
reach (D3): `src/hook-runtime/lib/worker-entry.mts:106` (`data.deadline - Date.now()` in the worker),
`src/hook-runtime/send.mts` (the detached sender, which exits at `deadlineAt`),
`src/verify-gate/lib/report.mts:39` (the record time, read in the handler's worker) and the report budget
`REPORT_BUDGET_MS = 1000` in `src/hook-runtime/lib/runtime.mts`, which sets that `deadlineAt`.

## Goals / Non-Goals

**Goals:**
- No test decides pass or fail from elapsed wall-clock time.
- Each rewritten test still fails when the behaviour it guards breaks.
- The integration suite passes 10 times in a row with every core busy.

**Non-Goals:**
- Changing any real deadline, timeout or budget of the tools.
- Retries, skips or "flaky" markers.
- A lint or scanner that forbids timing assertions (the `AGENTS.md` line and review carry the rule).
- Changing the rule-file contract of hooked-rules.

## Decisions

### D1. One clock shape, injected as optional options

Code that waits or measures takes `{ now, setTimer, clearTimer }` (the `Clock` type in
`src/hook-runtime/lib/runtime.types.mts`; a module outside the hook runtime declares the same shape in its
own `*.types.mts`, since tools share code only through `src/shared/` and `src/build.json`). Each is an
optional field of the function's existing options object, defaulting to `Date.now`, `setTimeout` and
`clearTimeout`. A duration (`durationMs` in `gate.mts`) is read from a separate optional `elapsedNow`
field that defaults to `performance.now`, so production keeps its monotonic reading; a test passes the
fake clock's `now` to both. Defaults keep production behaviour byte-for-byte except for the extra
indirection.

The two handlers already have factories, `createVerifyHandler` (`src/verify-gate/handler.mts:514`) and
`createHookedRulesHandler` (`src/hooked-rules/handler.mts:604`), whose default exports call them with no
arguments. The clock enters there: each factory takes an optional `clock` and passes it down to the
functions above; the default export stays `create…Handler()`. A test builds its own handler with
`create…Handler({ clock })` and calls it through the existing `fire`/`call` helpers. Other modules take
the clock in their existing options objects.

A fake clock reaches only the process and thread it was created in. Where its times also reach a worker
or a child (a deadline passed in a message, `deadlineAt` of a report), the fake clock starts at the real
`Date.now()` reading, and the test treats those parts as cross-process (D3).

Why: one fake clock (`tests/support/clock.mts`) then drives every in-process test, and, for tests that
import `src/`, the type check catches a fake that drifts from the interface (the existing "Tests are
strictly typed" requirement). Integration tests that import the built `skills/*/assets/` copies
(`tests/support/assets.mts`) see a source change only after `pnpm run build`, so the implementer builds
before running them, not only at the end (D6).
Alternative: `node:test` mock timers. Rejected as the main tool: they do not mock `performance.now()`, and
they interleave badly with the real file-system and child-process awaits the code makes between timers.
They stay allowed for a test that touches only global timers.

A unit test waits for a checkpoint without a real timer: it awaits a promise the code under test exposes,
or polls on `setImmediate` until the checkpoint holds (`clock.pending()`, a file written); an `until` with
the hang guard is for integration tests. The clock options go only to the modules named in Context; other
deadline readings stay on the real clock because no rewritten test drives them: `claude.mts` `bounded()`
against `cleanupDeadline` and the `onSignal` 4.5 s cleanup deadline (tested across processes),
`children-state.mts:43` `expired` (it already takes `now`), the `src/shared/lib/state.mts` prune and
`staleGroups` age windows, `AbortSignal.timeout` in `src/shared/lib/telemetry.mts`, and `pruneCalls` in
`src/verify-gate/handler.mts`.

A sleep-poll loop (`run.mts` kill escalation, `supervisor.mts` `killGroups`) keeps polling the real
process state but takes its timers and `now` from the clock, so a test can move past the kill point
without waiting. Because the loop's next poll sleep is on the fake clock too, the test, after it has seen
the real outcome, keeps advancing in poll steps (or straight to the give-up time) until the call settles.

Every rewritten test starts its fake clock at the real time, `fakeClock(Date.now())`, not at the default
1 000 000: helpers such as `fire` and `context` still set `deadline: Date.now() + …`, and some readings on
the path stay real, so a clock far from the real time would make those deadlines look long past.

The owner allows rewriting shipped code wherever a test cannot otherwise run without the wall clock
(owner's call after the design check round); this design uses that for the clock options above and the
`checkHeadReview` `now`, and needs no deeper rewrite.

The fake clock never races real work. `fakeClock().advance()` and `run()` wait only a few `setImmediate`
turns before firing the next timer, while the code may still be loading a worker, writing a file or
waiting for a signal to land. So a test advances only after it has observed a real checkpoint with `until`
under the hang guard (D4): the worker loaded, the marker file written, the child started, the lock held.
It never uses `run()` across real I/O. For a poll loop that ends a process group (`killGroups`, the
`run.mts` escalation), the test advances to the kill point, then waits under the hang guard for the real
outcome (the group gone, SIGKILL observed) instead of asserting the state at the moment the call returns.

### D2. Speed checks measure work

- **Regex patterns: two deterministic checks (the owner's choice).** Production compiles every rule pattern
  with `u` (`src/hooked-rules/lib/rules.mts:196`) and runs it on V8's backtracking engine; the rule dialect
  ("compiled with the `u` flag", `skills/agent-harness-hooked-rules/SKILL.md`, Regex dialect) is a contract
  and does not change. A pattern blows up in one of two ways, and each gets its own check in
  `tests/integrations/hooked-rules/delivery.test.mts`, replacing the timing in "gate pattern has no
  backtracking blow-up" and "shipped patterns have no backtracking blow-up":
  - **Exponential (nested quantifiers): the backtrack counter.** One spawned `node` (allowed in integration
    tests) runs with `--enable-experimental-regexp-engine
    --enable-experimental-regexp-engine-on-excessive-backtracks --regexp-backtracks-before-fallback=<K>
    --trace-experimental-regexp-engine`. It reads the patterns and the adversarial inputs (JSON on stdin or
    a temp file), compiles each pattern with flag `l` and reports one the linear engine rejects, then runs
    each `test()` without `u` on the backtracking engine, printing a marker line before each run and the
    result after it. When one execution exceeds K counted backtracks, V8 falls back to the linear engine
    and prints `Experimental execution (oneshot) of regexp …`; the parent fails on any line with exactly
    that prefix and names the pattern and input from the marker before it. The trace prints other lines
    too (checked on Node 26.15: `Pattern not supported by experimental engine` for `u` and lookaheads, and
    `Initializing/Compiling/Executing experimental regexp` when a pattern is compiled or run with `l`), so
    the `l` compile check runs before the first marker, outside the marked runs, and only the oneshot prefix
    counts as a fallback. Every pattern returns false on every input except the
    many-pushes input, on which the push-gating patterns (`repo-push-verified.md`'s gate, the `git push`
    command of `superspec-reminder.md` and its template) match; that the push rule still applies after its
    pinned exempt stays checked outside the counter, as today.
    - What the counter sees (checked on Node 26.15): `^(a+)+$` on 30 `a`s and a `b` trips it at K = 1 000;
      every linear pattern of this repository stays under K = 300 000 on the existing inputs (up to 400 000
      characters). It does not count greedy single-class loops, and it counts per start position, so it
      does not see the quadratic case below. The implementer sets K from a run on the current patterns
      with a margin (start at 300 000) and adds a control: the child must print the fallback line for
      `^(a+)+$`, so a Node that drops or changes the flags fails the test instead of passing it.
    - The fallback exists only for patterns the linear engine accepts, so a pattern that does not compile
      with `l` fails the test unless its exact source is in the reviewed list (below). The count runs
      without `u` (the linear engine rejects `l` with `u`); for these ASCII patterns on ASCII inputs `u`
      changes neither the result nor the backtracking, and the test comment says so.
    - The flags exist since V8 8.8; the CI run on Node 24.0.0 checks that they behave the same there.
  - **Quadratic across start positions: a strict static shape check.** A gate or command pattern that
    starts with a command-position anchor, `(?:^|[<separators>])` (today `[;&|\n(`]` or `[;&|\n]`), is
    tried at every separator of the command. If any repeat after the anchor can match a separator, each
    start scans on through the following separators, and the whole match grows with the square of the
    input. V8's counter does not see this (`(?:\S*/)?gh` took 2.4 s on `';a'.repeat(30000)` with no
    fallback). It happens in the prefix (`\s*` across newlines, `timeout\s+\S+` across `;`) and equally in
    the option loops after the command word (`git(?:\s+(?:-[Cc]\s+…|--?\w[\w-]*(?:=\S+)?))*` on
    `';git -C x'.repeat(n)`: 144 ms at 18 000 characters, 576 ms at 36 000, found by review round 4).
    A test helper, `tests/support/regex-shape.mts` with its unit test, parses the pattern source far
    enough for this (groups, alternatives, character classes with negation and ranges, escapes such as
    `\s`, `\S`, `\w`, `\d`, `.`, quantifiers including `{n,}`), takes the anchor's separator set from its
    class and reports every `*`, `+` or `{n,}` repeat anywhere after the anchor whose atom can match a
    separator character, `\n` included. The one allowed form is a substitution branch inside a value
    (below): a literal `$(`, then a class that excludes every separator and `)`, then the closing `)`. It
    cannot run past the next `(` or `)`, so it cannot reach another start; the helper recognises exactly
    that shape and nothing looser. There is no backtick branch: a backtick is itself an anchor separator,
    so a closing backtick can open the next substitution and the match crosses starts again
    (`` '`git -C `'.repeat(8000) `` took about 3.4 s with such a branch and passed both checks; proposal
    check round). The delivery test fails on any report,
    naming the rule and the repeat. A pattern anchored at `^` with no separator class (the push gate) is
    tried at one start only and is not checked. Exempt patterns are not shape-checked (follow-up below).
  - **Inputs (for the counter's result checks; the shape check reads none).** The existing ones (`;a`,
    `;a=`, `(`, `-c a=b`, quoted `-c`, `-R x`, `--git-dir`, `-C -C`, 60 000 spaces then `x`, the many
    pushes) plus `'\n'.repeat(20000)`, `'\n '.repeat(20000)`, `'env\n'.repeat(5000)`,
    `' timeout ;env'.repeat(5000)`, `';git -C x'.repeat(4000)`, `';git -a=x'.repeat(4000)`,
    `';gh -R x'.repeat(4000)`, `';gh pr -R x'.repeat(4000)`, `` '`git -C `'.repeat(8000) `` and
    `` '`A=`'.repeat(8000) ``.
  - **What the strict check finds today, and the rewrite.** Every separator-anchored pattern fails it:
    `repo-commit-types.md` (2 gates), `repo-harness-event-contract.md` (gate), `repo-harness-tools.md`
    (command), `repo-head-review-ready.md` (gate), `repo-search-first.md` (gate) and `superspec-reminder.md`
    (gate and 2 commands). The owner chose to rewrite all of them. After the anchor, the rewrite is:
    - **Separator classes.** For an anchor `(?:^|[;&|\n(`])` the value class is `P = [^\s;&|()`]` (the
      anchor's separators plus `)`, which closes a subshell; `\n` is covered by `\s`), the class the other
      gates already use for assignments and paths. For `repo-search-first.md`'s anchor `(?:^|[;&|\n])`
      it is `P = [^\s;&|]`, and its quoted values are `"[^"\n;&|]*"` and `'[^'\n;&|]*'`: that anchor has no `(` or
      backtick, so a backtick, `(` or `)` in its values cannot start another try and stays allowed.
    - **Whitespace.** `\s` outside a class becomes horizontal whitespace `[^\S\n]`.
    - **Values accept `$(…)` substitutions.** `maskCommand` keeps `$(…)` and backticks, also inside double
      quotes (`skills/agent-harness-hooked-rules/SKILL.md`, "Kept."), so values such as
      `git -C "$(git rev-parse --show-toplevel)"` or `git -C $(pwd)` must still match. Let
      `SUB = \$\([^;&|\n()`]*\)`. Backtick substitutions are not accepted (owner's choice after the
      proposal check round): no linear form exists, because the backtick is an anchor separator. Every value position accepts `SUB` wherever it accepts a
      plain character: `\S` and a negated value class `[^…]` (with `P`'s excluded characters added to it)
      become `(?:P'|SUB)` and their repeats `(?:P'|SUB)*` or `+`, the first-character class of a value
      included (`[^-\s"'=][^\s"'=]*` becomes `(?:[^-\s"'=;&|()`]|SUB)(?:[^\s"'=;&|()`]|SUB)*`). A
      double-quoted value `"[^"]*"` becomes `"(?:[^"\n;&|()`]|\$\([^;&|\n()`]*\))*"`: the handler masks
      quoted text to spaces but keeps substitutions in it. A
      single-quoted value `'[^']*'` becomes `'[^'\n;&|()`]*'` (no substitution runs inside single quotes).
      `maskCommand` keeps newlines inside quotes, so a quoted value that spans a newline no longer matches
      (`git -c x="a⏎b" commit`); it is a dropped row below.
    - **Lookaheads** are removed as described below.
    A prototype of this rewrite on the `repo-commit-types.md` gate (Node 26.15) ran in at most 2 ms of CPU
    on every input above and on `'(git -C $(x)'.repeat(3000)`, `';git -C $(git -C $(x'.repeat(2000)`,
    backtick chains (`` '`git -C `x`' ``, `` '`git -C `' ``, `` '`A=`' ``) and unclosed `"$(` runs. It kept `git -C "$(git rev-parse --show-toplevel)" commit`,
    `git -c x=$(y) commit`, `(git commit)`, `x=$(git commit)` and `echo; git commit`, and still rejected
    `git log --grep commit`. Its first version wrapped only repeated classes, so it lost
    `git -C $(pwd) commit`; handling the first-character class as above keeps it. The counter and the
    shape check run on the rewritten sources; the implementer extends the prototype to all 9 patterns and
    their copies.
  - **Copies that get the identical rewrite**, so each stays byte-identical to its rule file:
    `skills/superspec-setup/references/superspec-reminder.md` (the template superspec-setup installs in
    other repositories; `tests/integrations/superspec-setup/reminder.test.mts:97` requires it to equal
    `.agents/hooked-rules/superspec-reminder.md`), `skills/agent-harness-hooked-rules/references/head-review.md`,
    `tests/support/head-review-gate.mts` (`GATE_SOURCE`) and `src/hooked-rules/head-review-gate.test.mts`
    (`EXEMPT`, which moves into `tests/support/head-review-gate.mts` beside `GATE_SOURCE` so that the regex
    test can import it). `skills/agent-harness-hooked-rules/SKILL.md` gets the rewritten command-position prefix
    (section "Match where the command runs"), the rewritten example rules near its top, and a corrected
    sentence: today it says the separator-free assignment and path classes keep "a long command fast",
    which is not true while `\s` and the argument classes still cross separators; it now says every
    repeat after the anchor excludes the separators and `\n`, and why.
  - **Matches the rewrite changes.** `requires` gates (head-review) run on each segment split at
    `[;&|\n]` (`requiredRules` in `src/hooked-rules/lib/deliver.mts`); deny-once gates and `commands` run on
    the whole masked command. Expected differences, the only rows of each old-versus-new table that may
    differ:
    - dropped, in whole-command rules: a prefix word or option value with an unquoted `;`, `&` or `|`,
      which the shell splits there (`nice -n 1;x git commit`, `A=x;y rg`, `timeout 5;x gh pr create`,
      `git -C a;b commit`);
    - dropped, in whole-command rules: words of the command separated by whitespace that contains a
      newline (`git\ncommit`, `git -C x\ncommit`, `gh pr\ncreate`, `pnpm\nrun build`), which the shell runs
      as separate commands;
    - dropped, in every rule: a value holding a substitution that itself contains a separator, `(`, `)` or
      a nested substitution (`git -C "$(a; b)" commit`, `gh -R "$(echo $(x))" pr merge`);
    - head-review in particular: `gh -R <backtick or nested $(…)> pr merge|ready` was matched and then
      denied by the fail-closed reader; after the rewrite it is not gated at all. The owner accepted this
      gap (specs review round 2); the PR lists it;
    - dropped, in every rule: a quoted value that spans a newline (`git -c x="a⏎b" commit`), or a value
      holding a plain `(` or `)`;
    - dropped, in every rule: a value holding a backtick substitution (`` git -C `pwd` commit ``,
      `` gh -R `cat r` pr merge ``); `$(…)` covers the same use;
    - gained: a value holding a substitution where the old class excluded `(` (`env A=$(b) git commit`).
    Must-still-match rows include `git -C "$(…)" commit`, `git -C $(pwd) commit`, `git -c x=$(y) push`, `gh -R "$(cat r)" pr merge`, `(git commit)`, `x=$(git commit)` and
    `echo; git commit`. A command after a newline still matches from the `\n` anchor. The PR lists every
    change.
  - **The guide's prefix.** The command-position prefix in `skills/agent-harness-hooked-rules/SKILL.md`
    (section "Match where the command runs", a `text` fence) is read by the test too: it is shape-checked and
    must equal the prefix of the example rules near the top of that file. The guide's "These commands stay
    unseen" list gains the forms the rewrite drops (an unquoted `;&|` in a prefix word or value, a newline
    between the command's words, a backtick value, a `$(…)` value holding a separator or a nested
    substitution).
  - **Push-rule test copies.** `REPO_PUSH_GATE` and `REPO_PUSH_EXEMPT` (`delivery.test.mts:76-77`) are
    copies of `repo-push-verified.md`'s patterns and join the byte-identical check.
  - **Reading the copies.** The test reads rule files and the reminder template by their frontmatter
    (`gates:`, `commands:`, `exempt:` as JSON arrays, as the handler parses them), the head-review example
    the same way, and from `skills/agent-harness-hooked-rules/SKILL.md` every line inside a fenced code
    block that starts with `gates:` or `commands:`, parsing the rest of the line as a JSON array. A fence
    with no such line is skipped; a line that does not parse fails the test.
  - **Copies already installed elsewhere.** superspec-setup keeps an existing
    `.agents/hooked-rules/superspec-reminder.md` (it writes the template only when the file is missing),
    so repositories onboarded before this change keep the old, quadratic reminder gate. This change does
    not alter that flow; the PR lists it as a follow-up (an update path for the reminder).
  - **Follow-up, not fixed here.** The head-review exempts `\bready\b.*\s--undo…` and
    `\bmerge\b.*\s--disable-auto…` are unanchored and quadratic on a segment of many `ready` or `merge`
    words (about 130 ms of CPU at 4 000 words). It predates this change, the rewrite below does not worsen
    it, and real segments are short; the PR lists it as a follow-up. Their counter check runs on all the
    adversarial inputs, like every other pattern; none of them is a long run of `ready` or `merge` words.
- **Lookahead rewrites.** The linear engine rejects lookarounds (and bounded repeats `{n,m}`, which no
  rule uses). The lookaheads, and their rewrites:
  - `repo-head-review-ready.md` gate, twice (the `-R`/`--repo` option before and after `pr`):
    `(?:=|\s+|(?=[^\s=]))(?:"[^"]*"|'[^']*'|\S+)` becomes
    `(?:(?:=|\s+)(?:"[^"]*"|'[^']*'|\S+)|"[^"]*"|'[^']*'|[^\s=]\S*)`: the empty branch only admits a value
    that starts with neither space nor `=`, and the quoted forms already start that way. It keeps matching
    `-Rowner/repo` with no separator.
  - `repo-head-review-ready.md` exempts: `--undo(?=[\s)\`]|$)` and `--disable-auto(?=[\s)\`]|$)` become
    `(?:[\s)\`]|$)` groups: they end the pattern and are used with `test()`, so the result is the same.
  - `repo-harness-tools.md` command: the trailing `(?=\s|$)` becomes `(?:\s|$)`, same reason.
  - `repo-search-first.md` gate: `grep\b(?=[^;&|\n]*(?:\s-[A-Za-z]*[rR][A-Za-z]*\b|\s--recursive\b))`
    ends the pattern, so it becomes the consuming `grep\b[^;&|\n]*(?:…)`.
  - The same head-review gate and exempts in `skills/agent-harness-hooked-rules/references/head-review.md`,
    the test constant `GATE_SOURCE` (`tests/support/head-review-gate.mts`, which `delivery.test.mts:529`
    compares with the rule file and `selector.test.mts` and `head-review-gate.test.mts` compile) and the
    test constant `EXEMPT` (`src/hooked-rules/head-review-gate.test.mts`) get the same rewrites, so every
    copy stays byte-identical to its rule file. `REPO_PUSH_GATE` (`delivery.test.mts`) has no lookahead
    and is only checked.
  - `repo-push-verified.md` exempt (and `REPO_PUSH_EXEMPT`): `^(?:(?!\bpush\b).)*\bpush\b.*\s(?:--dry-run|-n)(?:\s|=|$)`
    stays. Its tempered token stops the loop at the first `push`, which keeps it linear on the
    backtracking engine; every lookahead-free form found (`^.*\bpush\b.*…`, `^.*?\bpush\b.*…`) retries
    each later `push` on failure and is quadratic on the many-pushes input. It is listed in the test by
    its exact source, with that reason, as the one pattern not counted; an edit to it fails the test until
    it is reviewed again. Its existing non-timing tests (the dry-run scenarios and the many-pushes result)
    stay.
  Each rewritten pattern gets a table test of the commands it must and must not match (including
  `-Rowner/repo`, `-R=owner/repo`, quoted values, `--undo` at the end and before `)` or a backtick, and
  `grep -rn`/`grep --recursive`; for `repo-search-first.md` also paths and assignments with and without a
  separator), run on the old and the new source; it passes on both before the old
  source is deleted (except the dropped matches listed above), and the existing delivery and
  head-review-gate tests pass unchanged. No test reads the
  shipped example today; the new pattern test reads it, so the copies cannot drift unnoticed.
- **Hand-written matchers.** `maskCommand` (`src/hooked-rules/lib/mask.mts`, a scanner) and
  `matchesPathGlob` (`src/verify-gate/lib/triggers.mts`, a memoised recursion) take an optional step meter,
  an object with a `steps` count the code increments once per character visit (mask; an `indexOf` scan adds
  the length of the span it scanned, `mask.mts:257` and `:348`) or per evaluated
  `(i, j)` state (glob), counted on a memo miss only, so a memo hit costs no step. The tests "a heredoc body with unclosed substitutions masks quickly", "a long
  command masks quickly" and "matchesPathGlob: repeated globstars stay fast" assert
  `steps <= k * input size` with a fixed small `k` (mask: input length; glob: `(pattern segments + 1) *
  (path segments + 1)`), and the default call passes no meter. The meter is an optional trailing argument
  and does not change any return value.

### D3. Cross-process tests assert outcomes

When the behaviour lives in another process (a spawned `claude.mjs` hook, the OpenCode plugin process, a
stalled telemetry receiver, a process group that traps SIGTERM), the test asserts what happened and drops
the elapsed bound: the hook exited with the expected code and output, the sender closed the connection,
no record was written, the group is gone, the lock file was released, the reported `exit_kind` or notice
is present. A lower bound that proved a wait happened (e.g. "the run waited for the lock",
`>= 2000`) becomes an order-of-events assertion: the waiting side's observable step (a log line, a record,
the lock holder's release) happened after the holder released, read from timestamps the test records at
the events or from the order of records, not from a duration.

Where an out-of-process bound is the very behaviour under test (for example "SIGTERM kills a group that
traps SIGTERM, and the process exits within 5 s", "a git call that hangs in cwd is cut off at about 2 s"),
the bound comes from the code's configured value, which the test can lower through an existing
environment or option override if one exists; otherwise the test asserts the outcome (the git call was cut
off: the hook finished while the hanging git still ran, and `CLAUDE_PROJECT_DIR` was kept) and lets the
hang guard catch a hang. No new environment variable is added for tests only unless the test has no other
way to reach the outcome; any such variable is listed in the PR.

Order checks are not timing assertions: `a <= b` (optionally plus the code's configured window, as in `before + 5000 <= deadline`) between timestamps the test or the records carry, or the
order of records, proves sequence without a duration or a slack value, and is allowed.

**The telemetry send windows.** Two real windows decide whether a record reaches a test's receiver:
the session-start `harness.versions` send, posted in-process by `reportSessionStart` within
`SEND_TIMEOUT_MS = 900` (`src/hook-runtime/lib/versions.mts:131`, `src/shared/lib/telemetry.mts:6`), and
every handler report (each `verify_run` record included), posted by a detached sender (Claude Code) or
in-process by `opencode-send.mts` (OpenCode) until `deadlineAt = min(now + REPORT_BUDGET_MS, hook
deadline)` (`runtime.mts:155`). Every integration test that waits for a record races one of them: the
`waitForRecords` callers in `tests/integrations/verify-gate/telemetry.test.mts` and `contract.test.mts`,
the `harness.versions` and report waits in `tests/integrations/hook-runtime/telemetry.test.mts`, and
`tests/integrations/hook-runtime/contract.test.mts` "a real SessionStart-startup sends build.config and
harness.config" (line 126), which every spawned hook covers through the inherited default. A report is
also capped by its handler's work deadline (`runtime.mts:155`, `:481`); a test that waits for a report
uses an event whose host deadline leaves room (Stop or PostToolUse, not SessionStart's 10 s minus the 7 s
margin). On a
loaded machine a slow start passes the window before the post, so the record never arrives however long
the test waits. No existing option reaches a spawned hook or its sender, so this is the case D3 allows a
test-only override for: `AGENT_HARNESS_SEND_BUDGET_MS`, a positive integer of milliseconds that replaces
both `REPORT_BUDGET_MS` (still capped by the hook deadline) and the session-start `SEND_TIMEOUT_MS`;
anything else is ignored. It is read when each report is recorded and when each session-start send
starts, never at module load, so an in-process OpenCode test that sets `process.env` sees it. The
`SEND_TIMEOUT_MS` default of the shared `postEvent`/`postRecords` stays. Both read it from the
environment the entry got: for Claude Code the `env` option of `main()` (default `process.env`), passed
to `reportSessionStart` and to the runtime's report recording; for OpenCode `process.env`. The unit tests
that prove the 900 ms and 1 000 ms defaults pass an `env` without the variable or delete it from
`process.env` for the test and restore it; in-process OpenCode tests that need 15 000 (hook-runtime
telemetry line 850; verify-gate telemetry lines 528 and 603) set `process.env` and restore it in a
`finally`.

Integration tests set it to 20 000 once (below the 30 s hang guard, so a hook that waits out the window still ends before the guard), in `tests/support/isolate-home.mts`, which every integration
test command loads with `--import` and whose environment spawned hooks inherit. A hook called
in-process with its own `env` object does not inherit it: `runClaude` in
`tests/integrations/hook-runtime/telemetry.test.mts:156` calls the built `main` with
`env: { HOME, CLAUDE_PROJECT_DIR }`, which replaces `process.env` (`claude.mts:532`) and reaches
`reportSessionStart` (`claude.mts:411`). Every such helper adds `AGENT_HARNESS_SEND_BUDGET_MS` to the
`env` it passes: the inherited value by default, or the test's own value (15 000 for a silent receiver). `unit-preload.mts` also
imports `isolate-home.mts`, so it deletes the variable again after that import: unit tests keep the real
defaults (`runtime.test.mts:718` asserts `at + 1000`; `versions.test.mts:264` and `:279` the 900 ms
send). Tests whose receiver is
silent or stalled set 15 000 instead: below the 30 s hang guard, so the window still ends the send and the
test can observe that end, while a slow start still posts. 15 s is large enough that a test's check of
"still open" or "still pending" at the hook's exit cannot lose the race on a loaded machine (the hook
exits within moments of recording the report), and small enough that a silent-receiver test, whose hook
waits out the window, ends well before the hang guard. The session-start send is awaited inside the
Claude Code hook (`claude.mts:436-438`, `finally { if (report) await report; }`): with a silent receiver the
hook itself cancels the request at the window and then exits, so the test checks that the hook closed the
connection. A handler report is posted by the detached sender after the hook exited, so there the
connection is still open at the hook's exit and closes later.
The exact default values are proved in unit tests on the fake clock (`versions.test.mts`, the runtime's
report tests). Production without the variable is unchanged. The variable is listed in the PR and in the
hook-runtime skill's settings list if that list names environment variables.

### D4. Hang guard

`until(fn, ms, what)` in `tests/support/process.mts` stays as a polling wait but its limit becomes a hang
guard: one constant, `HANG_GUARD_MS = 30_000`, used as the default; a smaller `ms` is raised to it
(`Math.max(ms, HANG_GUARD_MS)`); a short `ms` at a call site stays harmless, since the middle argument
cannot be dropped without moving `what` (task 1 review round 1). A limit is never used to prove that something happened fast. Tests that sleep and then assert
that something did not happen keep their sleeps (they cannot fail on a loaded machine, only pass late).
No per-test `timeout` option is added unless a rewritten test can hang; then it is 30 s.
The same floor applies to the other waits and child timeouts that fail a test when they run out: the
`ms = 8000` default of `waitForRecords` (`tests/integrations/verify-gate/telemetry.test.mts:164`,
`contract.test.mts:175`) and its callers' 8 to 15 s values, `spawnSync` with `timeout: 5000`
(`tests/integrations/hook-runtime/supervisor.test.mts:353`) and `execFileSync` with `timeout: 10000`
(`tests/integrations/hooked-rules/delivery.test.mts:1384`) are raised to the 30 s hang guard or removed,
and so is the `ms = 8000` default of `groupsAliveAfter` (`tests/integrations/verify-gate/contract.test.mts:320`).
So do the `runBounded` and `runInstalledClaudeBounded` helpers of
`tests/integrations/hook-runtime/telemetry.test.mts` (their `timeoutMs = 3000` defaults at lines 177 and
208, and the explicit `timeoutMs: 3000` at lines 692, 736 and 772): their callers assert
`timedOut === false`, so the limit decides pass or fail; it becomes `HANG_GUARD_MS`. The implementer finds
any other such limit with a case-insensitive grep of the test files for `timeout[A-Za-z]*\s*[:=]` and
`Ms\s*=`, and reads each hit.

### D5. What remains

`Date.now()` stays in tests where it is not a timing assertion: unique folder names, `at` fields of
fixture lock and ledger records, record ages (`Date.now() - 2 * 3600e3`) and deadlines passed in, classified as:
- a deadline the work must beat (the test expects the work to finish first): at least `HANG_GUARD_MS`
  ahead (`Date.now() + HANG_GUARD_MS` or more), or on the fake clock. Today's `+1000` to `+20000`
  deadlines of this kind are raised or moved onto the fake clock, for example `supervisor.test.mts:236`
  (proof deadline 2 s ahead) and `:1014-1121` (host deadlines 2 to 4 s ahead with a real worker that must
  load and arm), `failure.test.mts:157` (+1500), `delivery.test.mts:1477`, `:1615` and `:1624` (+5000);
- a near deadline the test expects to expire before the work ends (a held lock gives `contended`, a spin times out) may stay,
  since load only makes it expire sooner; `supervisor.test.mts:961` (`workDeadline: start + 300`) is
  checked against this and otherwise moved onto the fake clock;
- an already expired deadline (`Date.now() - 1`) stays.
The implementer greps test files for `Date.now() +`, `hostDeadline:`, `workDeadline:`, `deadline:` and
`cleanupDeadline:`, classifies every hit by these three kinds and lists the classification in the PR. The acceptance proof lists every remaining `Date.now()` and
`performance.now()` in test files with its reason; for example the fake-clock readings in
`failure.test.mts:145` and `:316` (`clock.now() - start < 1500`, not wall-clock) and the benchmark
`tests/integrations/bench/no-change.mts`, which measures on purpose and asserts nothing. Two more stay
with a reason: `hook-runtime/contract.test.mts:154` sleeps 1 200 ms to pass the session-start send
window before asserting that nothing more arrives (a sleep before a negative check, D4); its comment is
updated, since that window is now `AGENT_HARNESS_SEND_BUDGET_MS`, and the sleep goes: the hook is a spawned
process that awaits the session-start send before it exits (`claude.mts:436-438`), so no request can
arrive after its exit and the test asserts right after the exit. `hook-runtime/telemetry.test.mts:40` passes
`closeAll({ cleanupDeadline: Date.now() + 1000 })` in teardown, which asserts nothing. The proof search is wider than the one in Context,
whose `[^)]*` stops at the first `)` of an assertion: it also greps `assert\.ok\(.*[<>]=? *[0-9_]{2,}`
and `duration_ms` and reads each hit (for example `verify-gate/telemetry.test.mts:210`,
`Number(valueText(…, 'duration_ms')) >= 300`, a lower bound on a real duration, which becomes a check that
`duration_ms` is a non-negative integer).

### D6. Versions and build

Every tool whose `src/<tool>/` changes gets one `version` bump in `src/<tool>/tool.json` (expected:
`hook-runtime`, `hooked-rules`, `verify-gate`; `src/shared/` is not expected to change) and
`pnpm run harness:update` runs once at the end, so `skills/*/assets/` and `.agents/harness/` are rebuilt,
never edited by hand. `pnpm run build` also runs before the integration tests that import the built assets,
whenever their source changed (D1).

### D7. Budgets no test can pass in: a test clock preload

Some budgets have no route from a test: the 2 s handler load budget (`LOAD_BUDGET_MS`), the Claude Code
entry's work budget (`min(event, settings) - 7 s`, 3 s at several events), declared handler budgets and
the 5 s default itself. The owner chose to mock the clock inside the hooks from the test side rather than
change shipped code or add budget variables (owner's call). `tests/support/test-clock.mts` is loaded into
a spawned hook through `NODE_OPTIONS=--import=…`, set only on the tests that need it; its worker threads
and child `node` processes inherit it and share one epoch. It patches `Date.now`, `setTimeout`,
`clearTimeout` and the `timeout` option of `child_process`; a timer or limit under 500 ms keeps its
length, so poll loops keep their pace. `performance.now`, `AbortSignal.timeout` (the send has its own
test budget, D3), `new Date()`, `setInterval` and `node:timers` are not patched.

The `child_process` limits are enforced by the system, so the preload stretches them 100 times in both
modes, on the real functions followed by `syncBuiltinESMExports()`. The shipped ones are:

- `src/shared/lib/state.mts` `gitCommonDir` (throws) and `showToplevel` (falls back to the folder
  itself), `execFileSync` with 2 s. `gitCommonDir` runs in every verify-gate hook that reads its block
  ledger, so a loaded machine could fail a test.
- `src/hook-runtime/lib/supervisor.mts` `libraryPath`, `spawnSync` of `getconf` with 2 s (falls back to
  the same default path on Linux, so no test can fail by it).
- `src/hooked-rules/lib/exec-runner.mts` `execFile` with the caller's limit (the `head-review` CLI: the
  time left of 60 s, and 500 ms for the ref cleanup, whose failure the CLI does not report).

Every other limit on a child is a `setTimeout`, which the clock already covers. The limits are
reached three ways:

- A spawned hook on the slow or held clock gets them from the preload.
- A test that runs shipped code in its own process calls `stretchChildTimeouts()` at the top of its
  file. It also gives every worker started afterwards the preload for the limits only, added to the
  `execArgv` the worker would have inherited (cut to the flags a worker accepts); `env` is left as
  given, `SHARE_ENV` included.
- A spawned program that keeps its own clock (the `commits` and `instruction-files` lint CLI, the
  contended `verify-gate` run) takes `childLimitsEnv()`. A child a test writes itself that hosts the
  OpenCode plugin runs on the slow clock.

Completeness was checked by a recorder outside the repository, not by reading: preloaded before the
test clock, it wraps the six `child_process` functions and logs every call from shipped code with a
`timeout` under 30 s, and every `claude.mjs` started without the clock. A second run cut each such
limit of 500 ms or more to 1 ms. Over the whole integration suite two entries remain, both wanted:
the 200 ms `execRunner` expiry test and the contended `verify-gate` run.

- **slow**: time runs 100 times slower, for a budget that must not expire before real work ends.
- **held**: time stands still and long timers wait for the test, which writes a file after it has
  observed a checkpoint: `advance(ms)` jumps and stays held, so a deadline of exactly that budget is
  what expires; `release(ms)` jumps and lets time run, for a path whose cleanup needs it. No advance
  depends on elapsed time. A run that would hang when broken is killed by the test's signal.
- A test whose handlers load in its own process stretches only that thread's long timers
  (`withStretchedTimers`): workers started there get the limits only, not the clock, so `Date.now`
  stays real in both.

Shipped timers the clock does not stretch, all of them real time in the tests named:

- the telemetry send budget, set by the test (D3);
- the 2 s load budget of a replacement worker that is started after set-up was stretched, or after a
  held clock was released, and in the contended `verify-gate` run; no assertion waits for that worker;
- in-process `opencode-adapter`, `telemetry` and `cli-runtime` rows: the plugin's 1 to 6 s lookup and
  dispose timers, against a fake context that answers in microtasks;
- the default 5 s and declared budgets of in-process handler objects, and the worker abort timers of
  those rows and of spawned hooks on the real clock;
- the `claude-signals` exit timers that start after the clock was released.

This replaces, for the rows it covers, the D1/D5 approach of a longer fixture timeout.

## Inventory

Kind: S speed check (D2), I in-process clock (D1), X cross-process outcome (D3).

| File | Test | Kind | New assertion |
|---|---|---|---|
| `src/hook-runtime/lib/versions.test.mts` | reportSessionStart returns when a send never settles | I | with the fake clock the report resolves after `advance(SEND_TIMEOUT_MS)` and not before; one send |
| same | reportSessionStart starts no request when preparation spent the budget | I | no send; drop the elapsed bound (the `now` readings already drive it) |
| `src/verify-gate/lib/triggers.test.mts` | matchesPathGlob: repeated globstars stay fast | S | step meter bound |
| `src/hooked-rules/lib/mask.test.mts` | a heredoc body with unclosed substitutions masks quickly; a long command masks quickly | S | step meter bound |
| `src/hooked-rules/handler.test.mts` | a release held past its own window keeps the record | I | release resolves after the clock passes `RELEASE_MS` while the lock is held; record kept |
| `src/hooked-rules/lib/session.test.mts` | a runtime lock that resolves late is released and the wait gives up | I | `live` and the late `acquire` run on the fake clock; `locked: false`, late handle released |
| `src/hooked-rules/head-review-gate.test.mts` | spawn runner settles on its own timer | I | runner timer on the fake clock: `timedOut: true` after advancing past the timeout |
| same | a check past the cutoff is proof timed out | I | deny text `head-review: proof timed out`; the deadline and `checkHeadReview`'s `now` on the fake clock, started at the real time (D1) |
| same | slow fetch denies with own text (line 199) | I | the fake runner resolves when the test advances the fake clock past `timeoutMs`, with the deadline and the proof's `now` on the same clock started at the real time; the deny text is the fetch's own and not `proof timed out` (the `CHECK_RESERVE_MS` gap is then exact) |
| `src/hooked-rules/handler.test.mts` | an expired turn end passes without a block (line 240) | I | the deadline comes from the fake clock (`deadline: clock.now() + 50`); the test advances 120 ms instead of sleeping; no block |
| same | the test around line 231 that sleeps 100 ms before a negative check | I | the sleep becomes an `advance(100)` on the fake clock |
| `src/hooked-rules/lib/session.test.mts` | the test around line 225 that sleeps 250 ms before a negative check | I | the 50 ms rejection timer and the 250 ms wait run on the fake clock |
| `tests/integrations/hook-runtime/session-timing.test.mts` | a second holdLock in one process waits its turn no longer than the lock wait | I | the second holder gives up when the clock passes the lock wait, not before |
| `tests/integrations/hook-runtime/claude-signals.test.mts` | onSignal bounds a release that never settles at about 1 s | I | `onSignal` takes the clock; resolves after advancing 1 s, not before |
| same | SIGTERM kills a group that traps SIGTERM, and the process exits within 5 s | X | process exited; group gone |
| `tests/integrations/hook-runtime/opencode-process.test.mts` | dispose during an active run returns within 1 s, and the gate lock is released only after the run's process group is gone | X | dispose resolved; lock released only after the group is gone (order); polling under the hang guard |
| `tests/integrations/hook-runtime/opencode-adapter.test.mts` | a worker handler that runs while(true){} during execute.before: the command still runs | I/X | the command ran and the notice is present; no elapsed bound |
| same | dispose resolves within the bound | I | fake clock: dispose resolves after the bound is advanced, not before |
| `tests/integrations/hook-runtime/claude-checkout.test.mts` | a git call that hangs in cwd is cut off at about 2 s and keeps CLAUDE_PROJECT_DIR | X | hook finished while git still hung; `CLAUDE_PROJECT_DIR` kept |
| `tests/integrations/hook-runtime/supervisor.test.mts` | a handler that loops synchronously in its import is skipped after 2 s | I | `loadHandlers` (`runtime.mts:637`) and `startWorker` (`supervisor.mts:834`) gain the optional `clock` and pass it to `HandlerPool` and `WorkerRecord`, whose load timer (`supervisor.mts:318`) runs on it; both load timers start together, so the test advances past the budget only once `clock.pending() === 1` (`bgood` has really loaded and only `aloop`'s load timer is left, checkpoint D1); `aloop` skipped with its notice, `handlers` is `['bgood']` |
| same | a handler that loops synchronously in handle before its first await: notice at the deadline, then a fresh worker | I | notice present; next dispatch uses a new worker |
| same | a deadline that passes while the event waits for a worker to load | I | on the fake clock the test advances only past `workDeadline`; the dispatch settles (no post, no leak, lock free) without the clock ever reaching the cleanup deadline |
| same | the near `workDeadline: start + 300` (line 961) | I | the deadline is taken from the fake clock, or only the outcome is asserted (D5) |
| same | killGroups with confirmUntil sends SIGKILL before it returns | I | `killGroups` on the fake clock, advanced past the confirm point after the group is seen alive (checkpoint); SIGKILL was sent before it returned, then the group is gone under the hang guard (D1); SIGTERM alone did not end it |
| same | a vanished group is skipped without delay | I | the lock is `'held'` and the dispatch settles without the test advancing the clock (`onLockAcquire` filters the dead pid before `killGroups`) |
| same | runtime.close with a cleanup deadline kills a TERM-trapping group while its spawn is in flight | I/X | close resolves; group gone (hang guard wait) |
| `tests/integrations/hook-runtime/telemetry.test.mts` | the tests that call `runBounded`/`runInstalledClaudeBounded` with a 3 s limit and assert `timedOut === false`: the tests at lines 660, 703 and 748 (their options at 692, 736 and 772) and every caller of the 3 s defaults | X | the limit is the hang guard (D4); the outcome assertions stay |
| `tests/integrations/hook-runtime/telemetry.test.mts` | claude: a directory / a FIFO at the settings path makes no request and no hang; a FIFO does not block the hook; opencode: a FIFO lets the prompt hook finish | X | the hook exited with its normal output; no request |
| same | silent receiver: the hook returns within 1 s of the connection (an in-process `main` call through `runClaude`) | X | `AGENT_HARNESS_SEND_BUDGET_MS=15000`; the hook exits with the baseline text, the request reached the receiver, and the hook closed the connection (`silentReceiver` gains `closed()`, waited for under the hang guard); a 30 s per-test hang guard makes a removed send bound fail by hanging |
| same | silent receiver, opencode: the prompt hook does not wait for the send | X | the hook resolved while the send is still pending |
| same | claude: a handler report reaches the receiver after the hook exits (line 329), a malformed record does not lose another handler's record (line 352), a delegated handler report is sent by the delegating entry (line 381) | X | a report's `deadlineAt` is also capped by the handler's work deadline, which for SessionStart is only about 3 s after the process start (10 s host deadline - 7 s margin). The report fixture (`tests/support/fixtures/report-handler`) and `tests/support/fixtures/bad-report-handler` therefore also handle `turn.end` (the line-352 test also asserts that the bad handler ran), and these three tests drive the `Stop` payload (host deadline 1 800 s), adjusting their `trigger` assertion; the send window then comes from `AGENT_HARNESS_SEND_BUDGET_MS` (D3) and the record arrives under the hang guard after the hook exited |
| same | refused connection (line 882) and a 500 answer (line 897), both through `runClaude` | X | the send window comes from `AGENT_HARNESS_SEND_BUDGET_MS` passed in `runClaude`'s env (D3), so "one request" holds when the send's preparation is slow; the outcome assertions stay |
| same | silent receiver with a handler (line 826, an in-process `main` call through `runClaude`) and the other `harness.versions` waits (lines 456, 493, 629, 740, 819, 843, 869) | X | the session-start send window comes from `AGENT_HARNESS_SEND_BUDGET_MS` (15 000 for the silent receiver, D3); the request arrives under the hang guard |
| `tests/integrations/verify-gate/telemetry.test.mts` | the run duration excludes the gate lock wait | X | the run is a spawned hook with the gate in a supervisor worker, so the fake clock cannot reach it, and the record carries no run start time (`timeMs` is the event's receipt, `report.mts:24-27`): assert exit 0 and that `duration_ms` is a non-negative integer; the exact exclusion is proved in-process in `run.test.mts` |
| same | the `duration_ms >= 300` check at line 210 | X | `duration_ms` is a non-negative integer |
| same | claude, stalled receiver: the same output, and the sender ends within the budget | X | `AGENT_HARNESS_SEND_BUDGET_MS=15000`; same output; when the hook has exited the connection is not yet closed (`stalled.closed() === undefined`); then, under the hang guard, the body arrives and the connection closes after it (`closed >= bodyAt`) |
| same | opencode: a queued turn end keeps its completion time | X | the handler and `report.mts` run in a worker: the reported time lies between the test's readings taken just before the turn end completed and just after (order, no slack) |
| same | opencode, stalled receiver: … (line 528) and opencode: a three-file patch runs all three with a stalled receiver (line 603) | X | `AGENT_HARNESS_SEND_BUDGET_MS=15000` (stalled receiver, D3); the positive control waits under the hang guard |
| same and `contract.test.mts` | every other `waitForRecords` caller (e.g. telemetry lines 203, 234, 249, 330, 355, 377, 394, 464, 470, 656; contract lines 204 to 294) | X | the 20 000 default of `AGENT_HARNESS_SEND_BUDGET_MS` (D3); the wait is a hang guard (D4) |
| same | a command that outlives its timeout reports exit_kind timeout | X | `exit_kind: timeout`; drop duration bounds |
| same | worker retired at the hook deadline: no record, and the same result as without a receiver | X | no record; same result; drop the comparison of durations |
| `tests/integrations/verify-gate/contract.test.mts` | aborted: a worker retired at the hook deadline sends no record | X | no record; the hook returned while the 300 s command was still running |
| `tests/integrations/verify-gate/verify-handler.test.mts` | an edit during another run waits for the lock and its failure reaches the model | I | in-process: the test builds `createVerifyHandler({ clock })` instead of the default handler and calls it through `fire`; instead of a real 700 ms `setTimeout`, it releases the lock once the gate's lock wait sleeps (`pending() > 0`, checkpoint, D1) and `r.log()` is still empty at the release (order), then advances one poll step; failure in the output |
| same | a timed-out handler (signal aborted) writes no pass record | I | the test's own `AbortController` aborts once the run's child has started (checkpoint); the test then advances the fake clock past the kill escalation and waits for the group to end under the hang guard; no pass record |
| same | runGate: a run whose deadline passes while waiting reports contended | I | the lock is held; once the fake clock's `pending()` is above 0 (the lock wait is sleeping, checkpoint), the test advances past the deadline; `contended` |
| `tests/integrations/verify-gate/run.test.mts` | timeout kills the process group; a group member that ignores SIGTERM gets SIGKILL before the cleanup deadline | I/X | run limit and escalation on the fake clock; group gone; SIGKILL sent |
| same | durationMs excludes the gate lock wait; an aborted run still reports durationMs and exitKind aborted | I | the gate's existing `runCommand` dependency is a fake that resolves when the test advances the clock, with `now` and `elapsedNow` from the fake clock: `durationMs` equals the advanced run time exactly; the lock wait before it is not counted |
| same | a FIFO at the phase path does not block the reader; … is replaced before the run | X | the call returned and the FIFO was not written through |
| `tests/integrations/hooked-rules/delivery.test.mts` | gate pattern / shipped patterns have no backtracking blow-up | S | backtrack counter in a spawned `node` (with `l` compile and control) plus the strict shape check |
| same | a slow proof denies at the cutoff and leaves no unhandled rejection | I | deny after the clock passes the cutoff; no unhandled rejection |
| same | a shell event that matches no rule skips the lock instead of waiting for it | I | the decision returned while the lock is still held; no lock acquire attempted |
| same | a contended supervisor lock is retried so the gate still denies within the wait | I | today both sides run in worker threads, with a real 500 ms hold against the real `WAIT_MS = 1000`. Rewritten in-process: the test passes a fake `ctx.lock` (the file's `context()` helper, around line 123, gains a `lock` option) whose `acquire` returns null until the test releases it, so `acquireRuntimeLock`'s retry loop (`ledger.mts:400-411`) is what is exercised; it calls `createHookedRulesHandler({ clock })` with the fake clock (D1), advances by `RETRY_MS` steps once the retry sleeps (`pending() > 0`), releases, and the gate denies; the ledger entry is `pending`; a second command after the release is allowed as today. The cross-thread lock itself stays covered by the session-timing tests |
| `tests/integrations/verify-gate/verify-hosts.test.mts` | an OpenCode handler that spawns with default settings gets 5 s of work (lines 452-453) | X | the plugin runs in a child process on the slow clock (D7); the handler reports `c.deadline - Date.now()` and its child exits at once (accepted loss: the test no longer shows that `c.spawn` is not cut before the window ends); the test asserts `4000 < left <= 5000`, code 0 and no "timed out" text; `took` is dropped |
| `tests/integrations/verify-gate/verify-hosts.test.mts` | the two tests that call `unchanged(read, 500)` and then assert one logged run (lines 300 and 378) | X | `until` the count reaches 1 (hang guard), then the quiet window only checks that no second run follows |

Plus every `until(…, ms)` call (D4).

## Risks / Trade-offs

- [A clock option changes production timing by mistake] → defaults are the real functions; the existing
  integration tests that run the real hooks stay; the head review reads each default.
- [A rewritten pattern matches differently] → old-versus-new table tests per pattern before the old one is
  removed; the existing delivery tests pass unchanged.
- [The V8 fallback flags are experimental] → they only run in tests; a Node that drops them makes the child
  exit with an error, which fails the test, never passes it. The `^(a+)+$` control fails the test if a
  Node keeps the flags but stops tracing.
- [The shape check only knows the shapes it was written for] → it targets the regression the existing
  inputs were made for (a separator-crossing repeat in the command prefix); the counter covers nested
  quantifiers; other quadratic shapes are not proved. The owner chose this trade-off over a CPU-time bound.
- [The tempered push exempt is not counted] → pinned by exact source with its reason; its result on the
  many-pushes input stays asserted.
- [An outcome assertion is weaker than the bound it replaces] → each kind gets a temporary break (acceptance
  criterion 2) showing the new assertion fails: a pattern with a nested quantifier exceeding K, a gate prefix changed to `(?:\S*/)?` caught by the shape
  check, a meter bound exceeded
  by a quadratic loop, a removed timeout, a hook that waits for the send.
- [Hidden timing dependence beyond assertions, e.g. a sleep that must be long enough] → the 10 runs under
  full load (acceptance criterion 3) surface it.
- [#182 still open] → only ordering; this change does not depend on its code.

## Migration Plan

None: tests and optional options only. Rollback is a revert.

## Open Questions

None.
