# Tests Without Wall-Clock Time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No test in this repository decides pass or fail from elapsed wall-clock time, and the integration suite passes 10 times in a row with every core busy (issue #183).

**Architecture:** In-process deadline code takes an optional injected clock (`{ now, setTimer, clearTimer }`, the hook runtime's `Clock` shape) and its tests drive `tests/support/clock.mts`. Cross-process tests assert outcomes and order, and their waits become a 30 s hang guard. Regex speed checks become a V8 backtrack counter plus a static shape check, after every separator-anchored rule pattern is rewritten so that no repeat crosses a command separator. Hand-written matchers get step meters.

**Tech Stack:** Node 26 (CI also Node 24.0.0), strict TypeScript `.mts` with erasable syntax only, `node:test`, Biome, pnpm.

**Spec:** `openspec/changes/tests-without-wall-clock/` — `design.md` (decisions D1–D6 and the Inventory), `specs/node-test-suites/spec.md`, `specs/agent-hook-runtime/spec.md`, `specs/verify-run-events/spec.md`, `specs/hooked-rules-delivery/spec.md`, and `tasks.md` (the checklist this plan expands; tick it as you go). `brainstorm.md` records the owner's decisions.

## Global Constraints

- Hang guard: `HANG_GUARD_MS = 30_000`; any wait or child timeout whose expiry fails a test is at least this.
- Test send budget: `AGENT_HARNESS_SEND_BUDGET_MS`, a positive integer of ms; integration tests 20 000, silent or stalled receivers 15 000, unit tests unset. Defaults unchanged: report budget 1 000 ms, session-start send 900 ms.
- Real defaults everywhere a clock is optional: `Date.now`, `setTimeout`, `clearTimeout`; `elapsedNow` defaults to `performance.now`. Read a default clock per call.
- Rule patterns keep compiling with the `u` flag on the backtracking engine in production (`src/hooked-rules/lib/rules.mts:196`).
- Counter: K starts at 300 000; control `^(a+)+$` on `'a'.repeat(30) + 'b'` must fall back; only lines starting `Experimental execution (oneshot) of regexp` count.
- Shape check's only allowed branch: `\$\([^;&|\n()`]*\)`. No backtick substitution branch (owner's choice).
- Owner decisions: the counter plus strict shape check, all patterns rewritten; the backtick branch dropped; the head-review gap for computed `-R` values accepted; shipped code may be rewritten wherever a test cannot otherwise avoid the wall clock.
- Repository rules: never edit `skills/*/assets/` or `.agents/harness/` by hand; bump each tool's `tool.json` once (hook-runtime 0.9.0, hooked-rules 0.13.0, verify-gate 0.7.0) and run `pnpm run harness:update`; Biome limits (cognitive complexity 15, 80 lines per function) are never raised; type-only declarations go in `*.types.mts`; Conventional Commits.
- Run a single integration file with `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>` (the isolate-home preload sets HOME and the send budget); unit files with `pnpm run test:unit` or `node --import ./tests/support/unit-preload.mts --test <file>`.
- PR-bound items (dropped and gained matches, the head-review gap, contract acknowledgements, `AGENT_HARNESS_SEND_BUDGET_MS`, the deadline classification, proof commands and output, follow-ups) go under "Decided without you" in `brainstorm.md`, which finalize copies into the pull request.
- Every tick runs verify: keep assets refreshed (`pnpm run harness:update`) and acknowledge the harness contract (Task 9) before ticking a task that changes a fingerprinted file.

## Review Focus

1. A fake clock advanced before the real work it races has reached its checkpoint: the test passes or hangs for the wrong reason. Every advance in Tasks 10–14 follows an observed checkpoint (`clock.pending()`, a marker file, a promise).
2. A rewritten rule pattern that stops matching a command it should gate (for example `git -C "$(git rev-parse --show-toplevel)" commit`, `gh -R "$(cat r)" pr merge 5`, `(git commit)`, `x=$(git commit)`): Task 7's must-match table pins each one.
3. `AGENT_HARNESS_SEND_BUDGET_MS` leaking into unit tests, or missing from an in-process `main({ env })` that sends to a receiver: Task 2 and Task 3 assert both.
4. A real deadline reading left on a path a fake-clock test drives (mixed fake and real time): Tasks 3–5 add each clock route, and Tasks 10–14 drive them end to end with a fake clock started at `Date.now()`.
5. The counter passing because the trace stopped printing on another Node: the control in Task 8 fails the test, and Task 15 runs it on Node 24.0.0.

---

### Task 1: Hang guard and test-failing timeouts (tasks 1.1, 1.2)

**Files:**
- Modify: `tests/support/process.mts:135` (`until`)
- Modify: the callers and limits listed in `tasks.md` 1.2
- Test: `tests/integrations/build/support.test.mts` (`until` polls with real timers, so its test is an integration test)

**Interfaces:**
- Produces: `export const HANG_GUARD_MS = 30_000` and `until(fn, ms = HANG_GUARD_MS, what)` in `tests/support/process.mts`.

- [ ] **Step 0: Add** to `tests/support/clock.mts` `untilPending(clock, n, turns = 1000)`, which polls `setImmediate` until `clock.pending() === n` and throws after `turns` turns, so a fake-clock checkpoint fails instead of hanging; unit test it in `tests/support/clock.test.mts`. Tests in Tasks 3–14 use it for every `pending()` checkpoint, check a `settled` flag after each advance instead of awaiting a promise that may never settle, and give a test that can still hang `{ timeout: HANG_GUARD_MS }` (design D4), including the silent-receiver test at `hook-runtime/telemetry.test.mts:802`.
- [ ] **Step 1: Write the failing test** `until raises a short limit to the hang guard`: with a condition that turns true after 3 polls, `await until(fn, 1, 'x')` resolves (today it throws at 1 ms); and `HANG_GUARD_MS === 30_000`. Poll counting, no real wait asserted.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/build/support.test.mts` — expect FAIL (`HANG_GUARD_MS` undefined).
- [ ] **Step 3: Implement** `HANG_GUARD_MS` and `const limit = Math.max(ms, HANG_GUARD_MS)` in `until`.
- [ ] **Step 4: Run** it again — PASS.
- [ ] **Step 5: Raise the other limits** from `tasks.md` 1.2 (the `waitForRecords` defaults and callers, `groupsAliveAfter`, `spawnSync`/`execFileSync` timeouts, `runBounded`/`runInstalledClaudeBounded`), drop short `ms` arguments to `until`, and rewrite `tests/support/opencode.test.mts:9` (`await iterator.next()` with no timer) and `:45` (three `setImmediate` turns). Run the two greps of 1.2; fix the hits this task owns and note each other hit as "deferred to Task N" (the task that rewrites its file). Tick 1.1 now and 1.2 only after Task 14, when every hit is handled.
- [ ] **Step 6: Contract.** `verify-gate/contract.test.mts` changed: do Task 9 before ticking.
- [ ] **Step 7: Run** `pnpm run test:unit` and the touched integration files — PASS. Tick 1.1.
- [ ] **Step 8: Commit** `test: make waits a 30 s hang guard`.

### Task 2: Test send budget in test setup; EXEMPT moved (tasks 1.3, 1.4)

**Files:**
- Modify: `tests/support/isolate-home.mts` (after the `if (!process.env[MARKER])` block)
- Modify: `tests/support/unit-preload.mts`, `tests/support/unit-preload.test.mts`
- Create: `tests/integrations/build/isolate-home.test.mts`
- Modify: `tests/support/head-review-gate.mts`, `src/hooked-rules/head-review-gate.test.mts:27`

**Interfaces:**
- Produces: `export const EXEMPT: string[]` in `tests/support/head-review-gate.mts` (same values as today's constant).

- [ ] **Step 1: Write the failing tests**: `isolate-home sets the test send budget` asserts `process.env.AGENT_HARNESS_SEND_BUDGET_MS === '20000'`; in `unit-preload.test.mts`, `unit tests run without the test send budget` asserts it is `undefined`.
- [ ] **Step 2: Run** both — FAIL.
- [ ] **Step 3: Implement**: set the variable unconditionally in `isolate-home.mts`; `delete process.env.AGENT_HARNESS_SEND_BUDGET_MS` in `unit-preload.mts` after its import. Move `EXEMPT` and import it in `head-review-gate.test.mts`.
- [ ] **Step 4: Run** `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/build/isolate-home.test.mts`, `pnpm run test:unit` — PASS. Tick 1.4 now; tick 1.3 together with Task 3 (the variable takes effect only once the runtime reads it).
- [ ] **Step 5: Commit** `test: set the test send budget for integration tests`.

### Task 3: Hook runtime clocks, test send budget and version (tasks 2.1–2.3, with the window-dependent rows of 6.5 and 6.7)

**Files:**
- Modify: `src/hook-runtime/tool.json` (`0.9.0`) — first
- Modify: `src/hook-runtime/lib/versions.types.mts` (`SessionStartReport` gains `clock`)
- Create: `src/hook-runtime/lib/send-budget.mts` with `sendBudgetMs(env: NodeJS.ProcessEnv, fallback: number): number`
- Modify: `src/hook-runtime/lib/runtime.mts` (`RuntimeOptions` at 44 gains `env?: NodeJS.ProcessEnv`; `recordReport` at 145 gains a trailing `budgetMs: number` parameter; `Env` in `runtime.types.mts` gains `processEnv?: NodeJS.ProcessEnv`, set from `RuntimeOptions.env` in `createRuntime` (614), and the caller at 365 passes `sendBudgetMs(env.processEnv ?? process.env, REPORT_BUDGET_MS)` per call; `loadHandlers` at 637), `src/hook-runtime/claude.mts` (419 passes `opts.env` to `createRuntime`; `onSignal` at 146), `src/hook-runtime/lib/versions.mts` (120-140), `src/hook-runtime/lib/supervisor.mts` (`killGroups` at 227, module `sleep` at 187, 234-241, 318, 593, 755; `WorkerRecord`'s `killGroups` calls at 594 and 637; 464, 566, 568 stay real)
- Modify (same tick, so verify keeps passing once the budget is live): `tests/integrations/verify-gate/telemetry.test.mts` (Claude stalled receiver at 476, OpenCode stalled receivers at 528 and 603) and the OpenCode silent receiver in `tests/integrations/hook-runtime/telemetry.test.mts` — each sets 15 000 and drops its ≤ 1 s bound as the Inventory says. The in-process `runClaude` rows (802, 826) stay for Task 11, which also adds `runClaude`'s variable and `silentReceiver().closed()`
- Test: `src/hook-runtime/lib/send-budget.test.mts`, `versions.test.mts`, `runtime.test.mts` (the five positional `recordReport` calls at 725-770 gain the budget argument), `src/hook-runtime/claude.test.mts` or the nearest `main` test

**Interfaces:**
- Produces: `sendBudgetMs(env, fallback)` returns `Number(env.AGENT_HARNESS_SEND_BUDGET_MS)` when it is a positive safe integer, else `fallback`. `RuntimeOptions.env`. `reportSessionStart(report)` whose `report` gains `clock?: Clock` (its send timer and `now`; the 0 ms yield at 124 stays real). `killGroups(pgids, { cleanupDeadline?, confirmUntil?, clock?: Clock })`; `loadHandlers(repoRoot, { loadBudgetMs?, clock? })`; `startWorker(dir, { loadBudgetMs?, tool?, createWorker?, clock? })`; `onSignal({ pending, closeAll, exit, clock? })`. `Clock` from `runtime.types.mts`.

- [ ] **Step 1: Bump** `tool.json` to `0.9.0`; run `pnpm run harness:update`.
- [ ] **Step 2: Write the failing tests**:
  - `sendBudgetMs` → `fallback` for unset, `'0'`, `'-5'`, `'abc'`, `'1.5'`; `20000` for `'20000'`.
  - `recordReport` with budget 20 000 at `t` gives `deadlineAt = min(t + 20000, deadline)`; with `REPORT_BUDGET_MS`, `t + 1000`.
  - `reportSessionStart` built with `reportAt(repo.dir, home.dir, …)` from `homeWithEndpoint()` (so an endpoint exists), the variable added to that env, `clock: fakeClock(Date.now())` and a never-settling send (the clock's `now` wins over `report.now`, which wins over `Date.now`); the send runs exactly once; poll `setImmediate` until `clock.pending() === 1`, then it is still pending after `advance(19_999)` and resolves after `advance(1)`; without the variable the same at 900.
  - `main({ env })` with the variable only in `env` passes it to the runtime: on the `Stop` payload with a fixed injected `now` and an inline fixture handler for `turn.end` that reports, `result.reports[0].deadlineAt === now + 20000`.
  - With the budget set, a session-start whose preparation spends 1 000 ms of fake time still starts its send, and the send's abort timeout is the remaining budget: both `versions.mts:131` (the timer) and `:140` (`startedAt + budget - now()`) use the budget, read from the report's `env` before the timer at 131 is created.
  - An OpenCode-style runtime with no `env` reads `process.env` per call: set the variable after creation, and the next report uses it; delete it again in a `finally` (unit files share one process).
  - `onSignal` with a never-settling release and `clock` resolves only after `advance(1000)`.
- [ ] **Step 3: Run** `pnpm run test:unit` — FAIL.
- [ ] **Step 4: Implement** the options with real defaults read per call; wrap value-carrying timers as `setTimer(() => resolve(value), ms)`.
- [ ] **Step 5: Rewrite** the window-dependent telemetry rows listed under Files; run `pnpm run harness:update`, `pnpm run test:unit` and `pnpm run test:integration` — PASS (any other test that races a 1 s window shows up here, not at the tick). The `killGroups`, `loadHandlers` and `startWorker` clock routes are proven by Task 11's supervisor rows.
- [ ] **Step 6: Tick** 1.3 and 2.1–2.3.
- [ ] **Step 7: Commit** `feat(hook-runtime): take optional clocks and a test send budget`.

### Task 4: Hooked-rules clocks, masker meter, version (tasks 3.1–3.3)

**Files:**
- Modify: `src/hooked-rules/tool.json` (`0.13.0`) first
- Create: `src/hooked-rules/lib/clock.types.mts` (`export type Clock = { now; setTimer; clearTimer }`, same shape as hook-runtime's)
- Modify: `src/hooked-rules/lib/mask.types.mts` (add `StepMeter`; the file already holds the masker's types), `src/hooked-rules/lib/ledger.types.mts` (`LedgerOptions` at 36 and `HoldLockOptions` at 52 gain `clock`)
- Modify: `src/hooked-rules/handler.mts` (55, 84, 236, 349, 361, 474-491, 560, 579, 604), `lib/session.mts:285-291`, `lib/ledger.mts` (60, 175, 238, 241, 362-366, 377-411, 425, 478, 537, 575, 578), `lib/head-review-proof.mts` (52-56, 129-131), `lib/head-review.mts` (95, 302), `lib/mask.mts` (8, 257, 348)
- Test: `src/hooked-rules/lib/mask.test.mts`, `lib/ledger.test.mts` or `lib/session.test.mts`

**Interfaces:**
- Produces: `createHookedRulesHandler({ clock?: Clock, ...existing })`; `HoldLockOptions.clock`, `LedgerOptions.clock`, `withSession` options `clock`; `checkHeadReview` input `now?: () => number`; `maskCommand(command: string, meter?: { steps: number }): string`; `type StepMeter = { steps: number }` in `src/hooked-rules/lib/mask.types.mts` (listed under Files too); verify-gate declares the same shape in `src/verify-gate/lib/triggers.types.mts`.

- [ ] **Step 1: Bump** and `pnpm run harness:update`.
- [ ] **Step 2: Write the failing tests**: `maskCommand` with a meter returns the same string as without and counts `steps <= 4 * command.length` for the long-command and heredoc inputs of `mask.test.mts`; `holdLock` on a held lock with a fake clock gives up only after `advance(WAIT_MS)` (checkpoint: `clock.pending() > 0`).
- [ ] **Step 3: Run** — FAIL.
- [ ] **Step 4: Implement** the clock route exactly as `tasks.md` 3.1 lists (including `writeSessionThenLedger`, `withLedger` and its helpers, `report()`'s own options, `bump`'s check at 575 and 578 on `clock.now()` with `at` at 577 real, `head-review.mts` 125 and 288 real) and the meter (one step per character visit, plus each `indexOf`'s scanned span). The multiple `k` for the mask bound is fixed in the test once measured on the current inputs, at most 4; if the scanner needs more, look for a rescan to fix first, and otherwise record the measured `k` with its reason in the test.
- [ ] **Step 5: Run** unit tests, `pnpm run harness:update` — PASS. Tick 3.1–3.3.
- [ ] **Step 6: Commit** `feat(hooked-rules): take an optional clock and a masker step meter`.

### Task 5: Verify-gate clocks, glob meter, version (tasks 4.1–4.3)

**Files:**
- Modify: `src/verify-gate/tool.json` (`0.7.0`) first
- Create: `src/verify-gate/lib/clock.types.mts`, `src/verify-gate/lib/triggers.types.mts`
- Modify: `src/verify-gate/handler.mts` (295, 514, 534-542), `lib/run.mts` (10-21, 36, 60, 70-76, 101, 109, 114, 140, 168, 172), `lib/gate.mts` (82, 225, 278, 528-539, 556, 617, 636; 352 stays real), `lib/triggers.mts:49`
- Test: `src/verify-gate/lib/triggers.test.mts`, `lib/gate.test.mts` (or the nearest existing unit test)

**Interfaces:**
- Produces: `createVerifyHandler({ clock?, ...existing })`; `runGate({ ..., clock?, elapsedNow?: () => number })`; `RunOptions.clock`; `verifyPass({ ..., clock? })`; `matchesPathGlob(pattern, relPath, meter?: { steps: number }): boolean`.

- [ ] **Step 1: Bump** and `pnpm run harness:update`.
- [ ] **Step 2: Write the failing tests**: `matchesPathGlob` with a meter returns the same result and, for the repeated-globstar case of `triggers.test.mts`, `steps <= (patternSegments + 1) * (pathSegments + 1)` (memo misses only); `runGate` with a fake `runCommand` that resolves when the clock passes 500 ms, `now`/`elapsedNow` from `fakeClock(Date.now())`, the lock held while advancing 2000 ms first, reports `durationMs === 500`.
- [ ] **Step 3: Run** — FAIL.
- [ ] **Step 4: Implement** the route of `tasks.md` 4.1 (through `attempt` into `RunOptions`, `verifyPass` from the handler's proof call, `detect`'s `waitLock`) and the meter.
- [ ] **Step 5: Run** unit tests, `pnpm run harness:update` — PASS. Tick 4.1–4.3.
- [ ] **Step 6: Commit** `feat(verify-gate): take an optional clock and a glob step meter`.

### Task 6: Shape check helper (task 5.1)

**Files:**
- Create: `tests/support/regex-shape.mts`, `tests/support/regex-shape.test.mts`

**Interfaces:**
- Produces: `shapeReports(source: string): { repeat: string; index: number }[]` — empty when the pattern has no command-position anchor `(?:^|[…])` or no offending repeat.

- [ ] **Step 1: Write the failing tests** (every case after an anchor, so none passes by having no anchor):
  - reported: `(?:^|[;&|\n(`])(?:\S*/)?gh\b`; `(?:^|[;&|\n])\s*rg\b`; `(?:^|[;&|\n(`])git(?:[^\S\n]+--?\w[\w-]*(?:=\S+)?)*[^\S\n]+commit\b`; a value with a backtick branch `(?:^|[;&|\n(`])git[^\S\n]+-C[^\S\n]+(?:[^\s;&|()`]|`[^;&|\n()`]*`)*`; near-miss `$(…)` branches in the same value group: `\$\([^)]*\)`, `\$\(.*\)`, `\$\([^;&|()`]*\)` (no `\n` in its class).
  - not reported: `(?:^|[;&|\n(`])[^\S\n]*(?:[^\s;&|()`]*/)?gh\b`; the value group `(?:^|[;&|\n(`])git[^\S\n]+-C[^\S\n]+(?:[^\s;&|()`]|\$\([^;&|\n()`]*\))*`; `^\s*git\b` (no separator anchor, returns `[]`).
- [ ] **Step 2: Run** `node --import ./tests/support/unit-preload.mts --test tests/support/regex-shape.test.mts` — FAIL.
- [ ] **Step 3: Implement** a small recursive-descent parser over the source (groups, `|`, classes with negation and ranges, escapes `\s \S \w \W \d \D .`, quantifiers `* + ? {n} {n,} {n,m}`); compute each atom's character set against the anchor's separator set plus `\n`; skip the exact `SUB` branch; keep each function under Biome's limits.
- [ ] **Step 4: Run** — PASS. Tick 5.1.
- [ ] **Step 5: Commit** `test: add the regex shape check`.

### Task 7: Rewrite the rule patterns and their copies (tasks 5.2–5.4)

**Files:**
- Modify: `tests/integrations/hooked-rules/delivery.test.mts` (new table test `rewritten patterns match the same commands`)
- Modify: `.agents/hooked-rules/repo-commit-types.md`, `repo-harness-event-contract.md`, `repo-harness-tools.md`, `repo-head-review-ready.md`, `repo-search-first.md`, `superspec-reminder.md`
- Modify: `skills/superspec-setup/references/superspec-reminder.md`, `skills/agent-harness-hooked-rules/references/head-review.md`, `skills/agent-harness-hooked-rules/SKILL.md` (examples near 49-50, prefix near 331, speed sentence, "These commands stay unseen" near 338), `tests/support/head-review-gate.mts`

**Interfaces:**
- Consumes: `maskCommand` (Task 4), `EXEMPT`/`GATE_SOURCE` (Task 2).

- [ ] **Step 1: Write the table test** on the current sources: for each rewritten pattern, a list of `[command, expected]` rows — every command in `specs/hooked-rules-delivery/spec.md` scenarios, design D2's must-still-match rows (`git -C "$(…)" commit`, `git -C $(pwd) commit`, `git -c x=$(y) push`, `gh -R "$(cat r)" pr merge 5`, `(git commit)`, `x=$(git commit)`, `echo; git commit`), `-Rowner/repo`, `-R=owner/repo`, quoted values, `--undo` at the end and before `)` or a backtick, `grep -rn`/`grep --recursive`, `repo-search-first.md`'s paths and assignments with and without a separator, and D2's dropped and gained rows marked `changes: true`. Commands go through `maskCommand` first; `requires` gates (head-review) are tested per segment as `requiredRules` splits them at `[;&|\n]`, every other gate and command on the whole masked command (design D2). On the old sources, assert `expected` for unchanged rows and `!expected` for changed rows.
- [ ] **Step 2: Run** it — PASS on the old sources (it documents today's behaviour).
- [ ] **Step 3: Rewrite** the 9 patterns by design D2 (per-anchor `P`, `[^\S\n]`, `SUB` in every value position, quoted forms, lookahead rewrites; push exempt unchanged) and, in the same change, every copy listed above. Flip the changed rows' expectation.
- [ ] **Step 4: Run** the table test, `tests/integrations/superspec-setup/reminder.test.mts`, `delivery.test.mts` (existing `GATE_SOURCE` comparison at 529), `selector.test.mts`, `head-review-gate.test.mts` — PASS. Every changed row appears under "Decided without you" in `brainstorm.md` (dropped, gained, the head-review gap). Tick 5.2–5.4 together.
- [ ] **Step 5: Commit** `fix(hooked-rules): keep rule pattern repeats inside one command`.

### Task 8: Counter, shape and drift checks replace the timing (task 5.5)

**Files:**
- Modify: `tests/integrations/hooked-rules/delivery.test.mts` ("gate pattern has no backtracking blow-up", "shipped patterns have no backtracking blow-up")
- Create: `tests/integrations/hooked-rules/regex-counter-child.mts` (the spawned child)

**Interfaces:**
- Consumes: `shapeReports` (Task 6), the rewritten sources (Task 7).
- Produces: `PINNED = new Map([[pushExemptSource, 'tempered token stops at the first push; every lookahead-free form is quadratic on many pushes']])`.

- [ ] **Step 1: Write the tests**:
  - `backtrack counter finds no fallback`: spawn `process.execPath` with `--disable-warning=ExperimentalWarning --enable-experimental-regexp-engine --enable-experimental-regexp-engine-on-excessive-backtracks --regexp-backtracks-before-fallback=300000 --trace-experimental-regexp-engine regex-counter-child.mts` with `{ patterns, inputs }` on stdin; the child first compiles each non-pinned pattern with `l` (reports failures), then for each pattern×input prints `MARK <i> <j>`, runs `new RegExp(p).test(input)` and prints `RESULT <i> <j> <bool>`. The parent fails on any line starting `Experimental execution (oneshot) of regexp`, naming the pattern and input from the last marker, and checks every result: false everywhere except the many-pushes input for the push-gating sources: every source equal to `repo-push-verified.md`'s gate (`REPO_PUSH_GATE` included) or to `superspec-reminder.md`'s `git push` command (its template included). The counter runs every rule-file pattern and every copy.
  - `the counter control falls back`: the same child on `^(a+)+$` and `'a'.repeat(30) + 'b'` prints a fallback line, after the control's `MARK` line (so a reordered trace fails instead of naming the wrong pattern).
  - `shipped anchored patterns pass the shape check`: `shapeReports` is empty for every anchored gate and command of the rule files, the template, `head-review.md`, the SKILL.md example lines and the guide prefix.
  - `copies stay identical`: `GATE_SOURCE`, `EXEMPT`, `REPO_PUSH_GATE`, `REPO_PUSH_EXEMPT`, the head-review example and the reminder template equal their rule files; the SKILL.md guide prefix equals its example rules' prefix.
  - Inputs: design D2's full list (existing ones plus newlines, `'\n '`, `'env\n'`, `' timeout ;env'`, `';git -C x'`, `';git -a=x'`, `';gh -R x'`, `';gh pr -R x'`, `` '`git -C `' ``, `` '`A=`' ``, 60 000 spaces then `x`).
- [ ] **Step 2: Run** — expect PASS on the rewritten sources; if a pattern needs K above 300 000, raise K with margin and note the measured maximum in a comment.
- [ ] **Step 3: Remove** the old elapsed-time assertions from both tests.
- [ ] **Step 4: Run** `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts` — PASS. Tick 5.5.
- [ ] **Step 5: Commit** `test(hooked-rules): prove rule patterns linear without timing`.

### Task 9: Harness contract acknowledgement (task 6.10, repeated)

**Files:**
- Modify: the contract fingerprint record via the script only

- [ ] **Step 1: Run** `node scripts/harness-contract.mts check` — expect it to report the changed test file.
- [ ] **Step 2: Tell the owner** in the session: "Test-only change to <file>: `contract.json` unchanged, no `eventVersion` bump, stored events and the agent-stats parser unaffected." Wait for the reply as `.agents/hooked-rules/repo-harness-event-contract.md` requires; in a conductor run, where nobody answers, write the note under "Decided without you" in `brainstorm.md` instead, as that rule says.
- [ ] **Step 3: Run** `node scripts/harness-contract.mts acknowledge --note "<that note>"`, then `check` again — PASS. Record it under "Decided without you" in `brainstorm.md`, replacing the earlier contract entry so that one current entry matches the latest `--note`. Repeat this task each time a fingerprinted file changes (Tasks 1, 11, 12, 14).

### Task 10: Unit tests onto the fake clock (tasks 6.1–6.3)

**Files:**
- Modify: `src/hook-runtime/lib/versions.test.mts`, `src/hooked-rules/handler.test.mts`, `src/hooked-rules/lib/session.test.mts`, `src/hooked-rules/head-review-gate.test.mts`, `src/hooked-rules/lib/mask.test.mts`, `src/verify-gate/lib/triggers.test.mts`

**Interfaces:**
- Consumes: the clock options of Tasks 3–5, `fakeClock(Date.now())`.

- [ ] **Step 1: Rewrite each Inventory row** of these files as its "New assertion" column says. Checkpoints use `setImmediate` polling until `clock.pending()` reaches the expected count, never a real timer. Remove every `assert` on a `Date.now()` difference and every real `setTimeout` sleep, including the 5 ms timer in a fake acquire at `src/hooked-rules/lib/session.test.mts:190`.
- [ ] **Step 2: Prove each still guards**: for each rewritten test, temporarily remove the timeout or window it covers and confirm it fails, then restore.
- [ ] **Step 3: Run** `pnpm run test:unit` — PASS. Tick 6.1–6.3.
- [ ] **Step 4: Commit** `test: drive unit deadline tests with the fake clock`.

### Task 11: Hook-runtime integration tests (tasks 6.4–6.6)

**Files:**
- Modify: `tests/integrations/hook-runtime/supervisor.test.mts`, `telemetry.test.mts`, `session-timing.test.mts`, `claude-signals.test.mts`, `opencode-process.test.mts`, `opencode-adapter.test.mts`, `claude-checkout.test.mts`, `contract.test.mts`, `failure.test.mts`
- Modify: `tests/support/fixtures/report-handler/handler.mjs`, `tests/support/fixtures/bad-report-handler/handler.mjs` (`events: ['session.start', 'turn.end']`; the bad handler writes a marker file)

- [ ] **Step 1: Rewrite each Inventory row** of these files as its "New assertion" column says: the import loop with the `clock.pending() === 1` checkpoint; `killGroups` advanced until settled, then the group gone under the hang guard; `runClaude` passes `AGENT_HARNESS_SEND_BUDGET_MS` (15 000 for silent receivers); `silentReceiver` gains `closed()`; lines 329, 352, 381 drive the `Stop` payload, and 352 asserts the bad handler's marker; `contract.test.mts:154`'s sleep removed.
- [ ] **Step 2: Do Task 9** for `hook-runtime/contract.test.mts`.
- [ ] **Step 3: Run** `pnpm run harness:update` then `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test` on each file — PASS. Tick 6.4–6.6.
- [ ] **Step 4: Commit** `test(hook-runtime): assert outcomes instead of elapsed time`.

### Task 12: Verify-gate integration tests (tasks 6.7, 6.8)

**Files:**
- Modify: `tests/integrations/verify-gate/telemetry.test.mts`, `contract.test.mts`, `verify-handler.test.mts`, `run.test.mts`, `verify-hosts.test.mts`

- [ ] **Step 1: Rewrite each Inventory row** of these files as its "New assertion" column says (lock-wait duration as outcome only, `duration_ms` a non-negative integer, stalled receivers with 15 000 and `closed >= bodyAt`, `createVerifyHandler({ clock })` with the `pending() > 0` release checkpoint, fake `runCommand` for the exact `durationMs`, `verify-hosts` reporting `c.deadline` with `before + 5000 <= deadline <= after + 5000`).
- [ ] **Step 2: Do Task 9** for `verify-gate/contract.test.mts`.
- [ ] **Step 3: Run** each file with `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test` — PASS. Tick 6.7, 6.8.
- [ ] **Step 4: Commit** `test(verify-gate): assert outcomes instead of elapsed time`.

### Task 13: Hooked-rules integration tests (task 6.9)

**Files:**
- Modify: `tests/integrations/hooked-rules/delivery.test.mts` (slow proof, lock skip, contended supervisor lock; `context()` gains `lock`)

- [ ] **Step 1: Rewrite each Inventory row** of this file: the slow proof (line 791) runs through `gatedHandler` → `createHookedRulesHandler({ clock })` (line 577) with the proof's clock and asserts the deny at the cutoff with no unhandled rejection; the lock skip (line 1207) asserts only the outcome (the call returned while the lock was held, no acquire was attempted, nothing was written); the contended lock test calls `createHookedRulesHandler({ clock })` in-process with a fake `ctx.lock` whose `acquire` returns `null` until released; advance by `RETRY_MS` once `clock.pending() > 0`; release; expect `{ deny: 'Commit types.' }` and ledger state `pending`; a second command after release is allowed.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts` — PASS. Tick 6.9.
- [ ] **Step 3: Commit** `test(hooked-rules): drive the gate's lock retry with the fake clock`.

### Task 14: Deadline classification (task 6.11)

- [ ] **Step 1: Grep** test files for `Date.now() +`, `deadline:`, `hostDeadline:`, `workDeadline:`, `cleanupDeadline:`.
- [ ] **Step 2: Classify** each hit under "Decided without you" in `brainstorm.md` as must-beat, expected-to-expire or expired; raise every must-beat one to at least `HANG_GUARD_MS` or move it onto the fake clock (including `supervisor.test.mts:236`, `:1014-1121`, `hook-runtime/failure.test.mts:157`, `delivery.test.mts:1477`, `:1615`, `:1624`).
- [ ] **Step 3: Contract.** If a contract test changed, do Task 9 before ticking.
- [ ] **Step 4: Run** the touched files with the preload — PASS. Tick 6.11, then 1.2.
- [ ] **Step 5: Commit** `test: give must-beat deadlines the hang guard`.

### Task 15: Docs, build and proof (tasks 7.1–7.6)

**Files:**
- Modify: `AGENTS.md` (one or two lines), `skills/agent-harness-hook-runtime/SKILL.md` (near 224)

- [ ] **Step 1: Docs**: add to `AGENTS.md` "Tests never assert on wall-clock time: inject the clock (`tests/support/clock.mts`); a per-test timeout or `until` is a hang guard only." Name `AGENT_HARNESS_SEND_BUDGET_MS` as test-only beside `AGENT_HARNESS_TRACE`. Run the instruction-files check (part of `pnpm run check`).
- [ ] **Step 2: Build**: `pnpm run harness:update`.
- [ ] **Step 3: Temporary breaks**, each reverted after it fails its test: a `(?:[^\S\n]+)+` before a gate's command word; a gate prefix `(?:\S*/)?`; a masker that rescans per character; `matchesPathGlob` without its memo; a removed `onSignal` release bound; a hook that awaits its report send. Record each failing test's name and its failure output under "Decided without you" in `brainstorm.md`.
- [ ] **Step 4: Load runs**, as two background commands of 5 runs each (each with an explicit timeout, below the 2 h background limit), each script: `pids=; for i in $(seq "$(nproc)"); do node -e 'for(;;){}' & pids="$pids $!"; done; echo $pids > <scratchpad>/load-pids; trap 'kill $pids' EXIT INT TERM; for n in $(seq 5); do pnpm run test:integration || exit 1; done`. After each, check `pgrep -f 'for\(;;\)'` finds nothing; if it does, kill the PIDs in the scratch file. Record the commands and 10 passes under "Decided without you" in `brainstorm.md`. List every remaining `Date.now()`/`performance.now()` in test files with its reason.
- [ ] **Step 5: Checks**: `pnpm run check`, `node scripts/skills.mts validate`, `claude plugin validate .` — all pass. Rely on CI's `harness-node24` job (`node --run test:tools` on Node 24.0.0) — PASS with the same K. If run locally, put Node 24.0.0 first on `PATH`, set `NODE_OPTIONS=--disable-warning=ExperimentalWarning`, and check `process.version` inside the run.
- [ ] **Step 6: PR items**: "Decided without you" in `brainstorm.md` holds the dropped and gained matches, the head-review gap, the contract acknowledgements, `AGENT_HARNESS_SEND_BUDGET_MS`, the deadline classification, the proof output and the follow-ups (head-review exempts on long segments; installed reminder copies). Tick 7.1–7.6.
- [ ] **Step 7: Commit** `docs: state the no-wall-clock test rule`.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
