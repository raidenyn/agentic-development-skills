# Verify Run Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After every hook-started verify run that ran the command, the verify gate reports one `harness.verify_run` record (with this repository's phases), and the hook runtime sends it to the configured receiver after the hook's result was delivered.

**Architecture:** The gate times the command and reads a per-run phase file under its lock; the handler turns each run into a record and hands the call's records to the runtime through `ctx.report`. The runtime sends after delivery: on Claude Code a detached Node child started by the main thread after the output is written; on OpenCode an in-process deferred post. The runtime also passes the trigger's receipt and host-creation time to handlers. `scripts/verify.mts` writes the phase lines.

**Tech Stack:** Node 24+ ESM TypeScript (erasable syntax), Bun-compatible APIs on the OpenCode path, `node:test`, `node:child_process`, `fetch`, OTLP/HTTP JSON.

**Spec:** `openspec/changes/send-verify-run-events/design.md`, `specs/verify-run-events/spec.md`, `specs/verify-gate-triggers/spec.md`, `specs/agent-hook-runtime/spec.md`, `specs/code-quality-checks/spec.md`; task #107.

## Global Constraints

- Settings file `~/.config/agent-harness/telemetry.json` (frozen); missing/unreadable/no `endpoint` → no request. The endpoint never goes on a command line.
- Records carry no command, file name or output.
- `event.version`, `duration_ms`, `block_n`, `block_limit` are `intValue` (string of an integer); names are `stringValue`.
- Reporting budget: at most 1000 ms per hook call from the report; never awaited by the handler; sent only after the result was handed to the host; failures silent; no retry, queue or file.
- A worker never starts a process (`agent-hook-runtime`, "Handlers in workers under a supervisor").
- `phases`: ≤ 32 entries; `ms` rounded, capped at 86,400,000; phases `build|test|lint|typecheck|other`.
- `harness.versions`, gate results/messages/blocks/pass record/`verify-pass` must not change.
- No new dependencies. Functions ≤ 80 lines and cognitive complexity ≤ 15 (Biome). Shipped-tool tests use only Node built-ins. Integration tests always run with the `isolate-home.mts` preload (as `pnpm run test:integration` does), never bare `node --test`, so no test reads the developer's telemetry settings.
- Every module path built at run time is listed in `RUNTIME_EDGES` (`scripts/affected.mts`).
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; `pnpm run build` / `pnpm run harness:update`.

## Review Focus

1. A phase file holding megabytes or a single huge line → reader stops at 1 MiB and still returns the valid entries before it (test in Task 3).
2. `VERIFY_PHASES_FILE` inherited from the user's shell during `cli.mjs run` → unset for the command (test in Task 3).
3. A host `created` that is NaN, negative or a float → `hostCreatedAt` is left out (or truncated when finite and positive), so the record uses the receipt time and `time_source` `receipt`/`receipt-late`, never `host` with a made-up time (tests in Tasks 1 and 2).
4. A handler that reports after its deadline, or a replaced worker's late `report` message → dropped (test in Task 2).
5. A `turn-end` whose `onFailure` was not called (passed run, subagent notice) → no block fields (test in Task 4).

---

### Task 1: Shared sender — numbers, time, several records

**Files:**
- Modify: `src/shared/lib/telemetry.mts`, `src/shared/lib/telemetry.types.mts`
- Test: `src/shared/lib/telemetry.test.mts`

**Interfaces:**
- Produces:
  - `HarnessEventRecord { name; sessionId; agentId; host; fields: Record<string, string | number | undefined>; timeMs?: number }`
  - `logRecords(events: HarnessEventRecord[], nowMs: number): object` — one resource, one scope, one log record per event; `logRecord(event, nowMs)` = `logRecords([event], nowMs)`.
  - `postRecords(endpoint: string, events: HarnessEventRecord[], send?: typeof fetch, timeoutMs?: number): Promise<void>` — `postEvent` delegates to it.

- [ ] **Step 1: Failing tests** in `telemetry.test.mts`:
  - `numbers are intValue`: `{duration_ms: 1234.7, trigger: 'edit'}` → `duration_ms` = `{intValue: '1234'}`, `trigger` = `{stringValue: 'edit'}`; `{x: NaN}` → no `x` attribute.
  - `timeMs is used when finite and positive`: `1700000000123.9` → `timeUnixNano === '1700000000123000000'`; `NaN`, `-1`, absent → `nowMs`.
  - `several records in one request`: two events → `logRecords.length === 2`, one resource.
  - `harness.versions is unchanged`: the current expected object for a versions record deep-equals the new output.
- [ ] **Step 2: Run** `pnpm run test:unit -- src/shared/lib/telemetry.test.mts` → FAIL.
- [ ] **Step 3: Implement** the interfaces.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(telemetry): carry numbers as intValue and post several records`.

### Task 2: Hook runtime — trigger time, reports, sending after delivery

**Files:**
- Modify: `src/shared/lib/handler.types.mts` — `HandlerContext.receivedAt?: number; hostCreatedAt?: number; report?(records: HarnessEventRecord[]): void`; `DispatchResult.reports?: Report[]` with `type Report = { records: HarnessEventRecord[]; deadlineAt: number }` (type in a `*.types.mts`).
- Modify: `src/hook-runtime/lib/runtime.types.mts` — `RunState` and `DispatchAcc` carry the reports.
- Modify: `src/hook-runtime/lib/runtime.mts` — `DispatchOptions.received?: { receivedAt?: number; hostCreatedAt?: number }`; `handlerContext` sets `receivedAt` (default dispatch start), `hostCreatedAt` (only a finite positive number, truncated), `report` (open run only; ≤ 32 valid records per call; `deadlineAt = min(now + REPORT_BUDGET_MS, deadline)`, `REPORT_BUDGET_MS = 1000`); `mergeResult` sets `reports`; `runProof` sets `report` to a no-op.
- Modify: `src/hook-runtime/lib/supervisor.mts` — `contextData` adds `receivedAt`, `hostCreatedAt`; a `report` message is forwarded to `ctx.report` through `onHandlerSignal` like `trace`.
- Modify: `src/hook-runtime/lib/worker-entry.mts` — `ctx.report = (records) => post({type: 'report', requestId, records})`; `runProof` sets `ctx.report` to a no-op.
- Modify: `src/hook-runtime/claude.mts` — add `start` to `dispatchEvent`'s opts and pass `received: { receivedAt: opts.start }`; `MainResult.reports` (a delegated call returns the delegate's `reports`); `runAsScript` calls `startSender(result.reports)` after `emit` (and when the output is empty) and before `finish`; the signal and crash paths start nothing.
- Modify: `tests/support/opencode.mts` (+ `tests/support/opencode.test.mts`) — `emit` accepts an optional `created` value, or `null` to omit it, for `session.execution.succeeded`.
- Create: `src/hook-runtime/lib/send-start.mts` — `startSender(reports: Report[] | undefined, opts?: { now?: () => number; spawn?: typeof spawn; home?: string }): void` (`home` defaults to `homeFolder()`); merges records, takes the earliest `deadlineAt`, no-op when none, when `deadlineAt <= now`, or when `readEndpoint(homeFolder())` is null; spawns `process.execPath` on `../send${extname(import.meta.url path)}` relative to `send-start` (the entry's folder, next to `claude.mjs`) with `JSON.stringify({records, deadlineAt})`, `{detached: true, stdio: 'ignore', windowsHide: true}`, `unref()`; swallows every error.
- Create: `src/hook-runtime/send.mts` — exit timer at `deadlineAt − Date.now()` (immediate exit when ≤ 0), `readEndpoint(homeFolder())`, `postRecords(...)`, exit.
- Modify: `src/hook-runtime/lib/opencode-hooks.mts` — the tool hooks take `host.now()` on entry, before `dispatch.begin`, and pass it to `dispatch.run` as `received.receivedAt`.
- Modify: `src/hook-runtime/lib/opencode-dispatch.mts` — `run` passes `received` to `host.runtime.dispatch`; after `writeTrace`, `void sendReports(out.reports)` (new, same file or `lib/opencode-send.mts`; signature `sendReports(reports: Report[] | undefined, opts?: { home?: string; send?: typeof fetch; now?: () => number }): Promise<void>`): `await` one `setTimeout(0)`, read endpoint, `postRecords` with `deadlineAt − now`; never throws, never spawns.
- Modify: `scripts/affected.mts` — `RUNTIME_EDGES` adds `['src/hook-runtime/lib/send-start.mts', ['src/hook-runtime/send.mts']]`.
- Test: `src/hook-runtime/lib/runtime.test.mts`, `src/hook-runtime/lib/send-start.test.mts`, `tests/integrations/hook-runtime/supervisor.test.mts`, `tests/integrations/hook-runtime/opencode-adapter.test.mts`, `tests/integrations/hook-runtime/telemetry.test.mts`

**Interfaces:**
- Produces: `ctx.receivedAt: number` (always set by the runtime), `ctx.hostCreatedAt?: number`, `ctx.report(records)`, `DispatchResult.reports`, `startSender`, `sendReports`. Unit tests pass a temp `home` to both (unit tests share one process and one isolated `HOME`).

- [ ] **Step 1: Failing tests:**
  - runtime unit: `received times reach the handler` (`received: {receivedAt: 111, hostCreatedAt: 99}` → 111/99; none → `receivedAt` = injected `now()`, no `hostCreatedAt`); `reports are merged` (two handlers report → `reports.length === 2`, `deadlineAt === min(now+1000, deadline)`); `late report is dropped` (report after the handler timed out → no `reports`); `invalid records dropped` (non-array, 40 records → 32); `proof cannot report` (a proof calling `ctx.report` adds nothing); `hostCreatedAt` NaN, -5 → absent, `1700000000123.9` → `1700000000123`.
  - `send-start.test.mts`: injected spawn sees `argv[0] === process.execPath`, `argv[1]` ends with `send.mts` (from source), `detached: true`, `stdio: 'ignore'`, `unref` called, payload `{records, deadlineAt}` without the endpoint; no spawn when no reports, when `deadlineAt <= now`, or when the settings give no endpoint (missing file, `{}`, a directory at the path); a throwing spawn is swallowed.
  - OpenCode unit: `sendReports never spawns` (stub `node:child_process` is not reachable: inject a `send` fetch stub and assert it is called after the caller's promise resolved).
  - supervisor integration: a worker fixture handler that reports a record and returns context; dispatch result has the record and context; `ctx.receivedAt`/`hostCreatedAt` visible in the worker.
  - OpenCode integration: `queued turn end keeps its completion time` with two `session.execution.succeeded` (`created` T1, T2) while the first run is slow, for delayed receipt (fake clock advanced before delivery) and delayed execution (first handler sleeps); with `created` missing, no `hostCreatedAt`.
  - hook-runtime telemetry integration: a Claude Code hook through the built `claude.mjs` whose fixture handler reports one record → the process exits, then the local receiver gets it; delegated to another worktree's copy (beside the existing delegation tests) → the receiver gets the delegate's record; a FIFO or directory at the settings path → no request, no hang.
  - OpenCode tool hook: `receivedAt` is the hook entry time, earlier than the dispatch start when `dispatch.begin` is slow.
- [ ] **Step 2: Run** `pnpm run test:unit -- src/hook-runtime` → FAIL.
- [ ] **Step 3: Implement** as listed in Files.
- [ ] **Step 4: Run** `pnpm run test:unit -- src/hook-runtime && pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test "tests/integrations/hook-runtime/**/*.test.mts"` → PASS (existing tests unchanged).
- [ ] **Step 5: Commit** `feat(hook-runtime): pass the trigger time and send handler reports after delivery`.

### Task 3: Gate — command timing and the phase file

**Files:**
- Create: `src/verify-gate/lib/phases.mts`, `src/verify-gate/lib/phases.test.mts`
- Modify: `src/verify-gate/lib/gate.mts` (`attempt`, `gateEnv`, `runGate` option `phasesFile?: string`)
- Test: `tests/integrations/verify-gate/run.test.mts`, `tests/integrations/verify-gate/cli-verify.test.mts`

**Interfaces:**
- Produces:
  - `PHASE_MAX_ENTRIES = 32`, `PHASE_MAX_MS = 86_400_000`, `PHASE_MAX_BYTES = 1 << 20`
  - `encodePhases(text: string): string | undefined` — pure, applies the contract.
  - `readPhases(path: string): string | undefined` — reads at most `PHASE_MAX_BYTES`, never throws.
  - `GateResult` gains, when the command started: `durationMs: number`, `exitKind: string`, `phases?: string`.

- [ ] **Step 1: Failing unit tests** (`phases.test.mts`):
  - `mixed lines`: `{"phase":"lint","ms":12.6,"ok":true}`, `not json`, `{"phase":"deploy","ms":3,"ok":false}`, `{"phase":"test","ms":0,"ok":true,"cached":true}` → `'lint:13:1,other:3:0,test:0:1:1'`.
  - `invalid ms or flags are dropped`: `ms: -1`, `ms: "5"`, `ms: 1e999`, `ok: 1`, `cached: "yes"` → `undefined`.
  - `cap`: `ms: 9e9` → `86400000`.
  - `32 entries`: 40 valid lines → the first 32.
  - `empty or missing`: `encodePhases('')`, `readPhases('/nonexistent')` → `undefined`.
  - `byte bound`: one valid line then 2 MiB of `x` → the one entry.
  - `cached false`: `{"phase":"build","ms":5,"ok":true,"cached":false}` → `'build:5:1:0'`.
- [ ] **Step 2: Run** `pnpm run test:unit -- src/verify-gate/lib/phases.test.mts` → FAIL.
- [ ] **Step 3: Implement `phases.mts`.** In `gate.mts`: when `d.phasesFile` is set, `writeFileSync(d.phasesFile, '')` in `try` (on failure treat as unset); `gateEnv` adds `VERIFY_PHASES_FILE` (or `undefined`); `t0 = performance.now()` right before `runCommand`, `durationMs = Math.round(performance.now() - t0)` after; read `phases`, `rmSync` the file; add `durationMs`, `exitKind` (`'aborted'` on the aborted result) and `phases` to the aborted, passed and failed results. Extract helpers to stay under the Biome limits.
- [ ] **Step 4: Integration tests:**
  - `duration excludes lock wait`: hold the gate lock 2000 ms from another holder, command sleeps 500 ms → `500 <= durationMs < 1500`.
  - `phase file is empty per run`: run A appends 3 lines, run B none → B has no `phases`.
  - `cli run unsets VERIFY_PHASES_FILE`: `cli.mjs run` with `VERIFY_PHASES_FILE=/tmp/x` and a stub command that records `${VERIFY_PHASES_FILE-<unset>}` in its log file (as `VERIFY_SH` in `tests/support/verify.mts` records `VERIFY_FILE`) → the log shows `<unset>`.
- [ ] **Step 5: Run** `pnpm run test:unit -- src/verify-gate && pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/verify-gate/run.test.mts tests/integrations/verify-gate/cli-verify.test.mts` → PASS; existing gate tests unchanged.
- [ ] **Step 6: Commit** `feat(verify-gate): time the command and read the phase file`.

### Task 4: Records from the handler, end to end

**Files:**
- Create: `src/verify-gate/lib/report.mts`, `src/verify-gate/lib/report.test.mts`
- Modify: `src/verify-gate/handler.mts` (`gateOptions` adds `phasesFile: join(toolDirOf(ctx), 'phases.jsonl')`; `handle` wraps `afterTool` and `turnEnd` in `withRecords`; they and `editResult`, `taskTickResult` only push records)
- Test: `tests/integrations/verify-gate/telemetry.test.mts` (new)

**Interfaces:**
- Consumes: Task 1 `HarnessEventRecord`; Task 2 `ctx.receivedAt`, `ctx.hostCreatedAt`, `ctx.report`; Task 3 `GateResult.durationMs/exitKind/phases`.
- Produces:
  - `type Charge = { charged?: boolean; busy?: boolean; limit?: number; n?: number }`
  - `runRecord(r: GateResult, trigger: 'edit' | 'task' | 'turn-end', ctx: HandlerContext, charge?: Charge): HarnessEventRecord | null` — null unless `r.status` is `passed`/`failed` and `r.durationMs` is a number.
  - `timeOf(ctx: HandlerContext, trigger: string, fallbackMs: number): { timeMs: number; source: 'host' | 'receipt' | 'receipt-late' }`
  - `withRecords<T>(ctx: HandlerContext, fn: (records: HarnessEventRecord[]) => Promise<T>): Promise<T>` — calls `ctx.report?.(records)` once in a `finally` when `records` is not empty.

- [ ] **Step 1: Failing unit tests** (`report.test.mts`):
  - `passed edit`: `trigger: 'edit'`, `status: 'passed'`, `exit_kind: 'exit'`, `duration_ms: 1500`, `time_source: 'receipt'`, no `block_n`/`block_limit`/`phases`; common fields from ctx; no value contains the repo path or the edited file name.
  - `charged turn end` `{charged: true, n: 1}` → `block_n: 1`; `{charged: false, limit: 3}` → `block_limit: 3`; `{charged: false, limit: 10}` → `block_limit: 10`; `{busy: true, limit: 3}` → neither; no charge → neither.
  - `aborted` result → `status: 'failed'`, `exit_kind: 'aborted'`.
  - `time`: `hostCreatedAt` → `host`; OpenCode `turn-end` without it → `receipt-late`; Claude Code → `receipt` with `timeMs === receivedAt`.
  - `skipped`/`contended` → null.
- [ ] **Step 2: Run** `pnpm run test:unit -- src/verify-gate/lib/report.test.mts` → FAIL.
- [ ] **Step 3: Implement and wire**: `handle` calls `withRecords(ctx, (records) => afterTool(event, ctx, deps, trace, records))` and the same for `turnEnd`; each `runGate` result is pushed through a small `note(records, record)` helper that skips null, so `turnEnd` gains no branch (it is at complexity 14 of 15 today); `turnEnd` passes `r.charge`. A missing `ctx.report` is a no-op. Add a `withRecords` unit test: reports once on resolve and on throw, never when empty.
- [ ] **Step 4: Run** unit tests → PASS.
- [ ] **Step 5: Integration tests** in `tests/integrations/verify-gate/telemetry.test.mts` with a local `node:http` receiver collecting raw bodies, `HOME` at a temp dir with the settings file, driving the built hook entries (follow `tests/integrations/hook-runtime/telemetry.test.mts` and `tests/support/verify.mts`; wait with `until` from `tests/support/process.mts`):
  - `task, edit and turn end each send one record` with `trigger`, `status`, `exit_kind`, and `duration_ms` ≥ the command's 300 ms sleep.
  - `event duration excludes lock wait`: hold the gate lock 2000 ms, then fire a turn end whose command sleeps 300 ms → the record's `300 <= duration_ms < 1300`.
  - `nothing for skipped, contended, cli run and no settings` (wait 1500 ms, count 0).
  - `block fields` for charged, `maxBlocks` reached, session cap reached (pre-seed `blocks.json` with 10 charges), busy (hold the ledger lock), subagents (`background: 1`).
  - `raw request body`: OTLP envelope (`resourceLogs[0].resource.attributes` has `service.name` = `agent-harness`), `stringValue` names, `intValue` for `event.version`, `duration_ms`, `block_n`, `block_limit`; `harness.versions` from a session start through the same entry has `event.version` `intValue` and only string fields; `phases` present only when the command wrote a valid line.
  - `phases end to end`: the command writes the Task 3 mixed lines → `phases === 'lint:13:1,other:3:0,test:0:1:1'`.
- [ ] **Step 6: Host-path tests** with a stalled receiver (accepts, never answers):
  - Claude Code: spawn the built `claude.mjs` with a failing `Stop` payload; the process exits with the same stdout as a run with no settings while the request is still open; the request socket closes within 1000 ms of the report (sender gone).
  - OpenCode: through the built plugin and `fakeOpencodeServer`, the turn-end result is received while the request is open; with a normal receiver, a queued turn end's record has `timeUnixNano` = `created` and `time_source` = `host` (delayed receipt and delayed execution), and without `created`, `receipt-late`.
  - Several-file edit with little deadline slack, through the built OpenCode plugin (only its `patch` tool gives several files; the Claude adapter gives at most one): a `patch` result whose `metadata.files` lists three files, `timeoutSeconds: 5` and a command sleeping about 4.5 s (budget 15 s, gate deadline 14 s, runs end near 13.5 s): the command appends to a counter file → 3 lines; the context text equals the no-receiver run.
  - Worker-path `timeout`: `timeoutSeconds` shorter than the command → record `exit_kind: 'timeout'`.
  - Worker retired at the deadline: keep `timeoutSeconds` large and make the host deadline bind with a hook `timeout` in the fixture repo's `.claude/settings.json` (read by `configuredTimeout` in `claude.mts`, so `workDeadline = hostDeadline − 7 s` caps the handler); the command traps SIGTERM and keeps sleeping, so the 5 s kill wait after the gate's timer crosses the handler deadline and the supervisor retires the worker → no record, the hook result equals the no-receiver run after replacing the millisecond count in the timeout notice (`/after \d+ ms/`), and the call is at most 1000 ms slower. The fixture sets `CLAUDE_PROJECT_DIR`, a hook command containing `claude.mjs`, and a hook timeout above 7 s.
- [ ] **Step 7: Run** `pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test "tests/integrations/verify-gate/**/*.test.mts"` → PASS.
- [ ] **Step 8: Commit** `feat(verify-gate): report a harness.verify_run event per hook run`.

### Task 5: This repository's verify command writes phase lines

**Files:**
- Create: `scripts/verify-phases.mts`, `scripts/verify-phases.test.mts`
- Modify: `scripts/verify.mts` (`run`, `runRecorded`, `recordedPlan`, `plainPlan`, `main`)
- Test: `tests/integrations/scripts/verify.test.mts`

**Interfaces:**
- Produces:
  - `type Phase = 'build' | 'test' | 'lint' | 'typecheck' | 'other'`
  - `phaseOf(argv: readonly string[]): Phase` — `VALIDATE`, `INSTALL_CHECKS`, `POINTERS`, `pnpm run check` → `other`; `argv[0] === BIOME` → `lint`; equal to `TYPECHECK` → `typecheck`; equal to `BUILD` or `BUILD_CHECK` → `build`; `isTestArgv` → `test`; else `other`.
  - `class PhaseLog { constructor(path: string | undefined); executed(argv: readonly string[], ms: number, ok: boolean): void; cached(phase: Phase): void; flushCached(): void }` — `flushCached` writes one `{phase, ms: 0, ok: true, cached: true}` per collected phase; the first failed append disables the log; never throws.

- [ ] **Step 1: Failing unit tests**: `phaseOf` for each constant; `PhaseLog(undefined)` writes nothing; a path in a missing folder does not throw; `cached('lint')` twice + `flushCached()` → one line.
- [ ] **Step 2: Run** `pnpm run test:unit -- scripts/verify-phases.test.mts` → FAIL.
- [ ] **Step 3: Implement**, then wire `scripts/verify.mts`: `spawnCheck` starts every check with `env: { ...process.env, VERIFY_PHASES_FILE: undefined }` so nested verify runs never write the outer file; `main` creates `new PhaseLog(process.env.VERIFY_PHASES_FILE)` and passes it down (no module global); `run` times `spawnCheck` with `performance.now()` and calls `log.executed`; in `recordedPlan`, `keep` wraps the fallback with a flag and calls `log.cached(phaseOf(argv))` when `mustRun` returned false without calling it; `log.flushCached()` before the first check runs.
- [ ] **Step 4: Integration test** in `tests/integrations/scripts/verify.test.mts`: in a temp repo, change test file B first; then record passes at the current snapshot for the full-list lint, `TYPECHECK` and test file A (so they are cached through `id === now.id`); leave B unrecorded and list it in `VERIFY_CHANGED_FILES`; make sure no `other` check is recorded or selected. Run with `VERIFY_TRIGGER=turn-end` → lines: a `test` line for B without `cached` true; one cached line each for `lint`, `typecheck` and `test`; no `other` line. Also: every existing and new `runNode(script, …)` call in the file passes `VERIFY_PHASES_FILE` explicitly (`undefined` or its own path), as it does for `VERIFY_TRIGGER`; `nested run does not write the outer file` (a check that itself runs `scripts/verify.mts` leaves the outer phase file with only the outer lines); `no file without the variable`; `unwritable path keeps exit code and output` (compare with a run without the variable).
- [ ] **Step 5: Run** `pnpm run test:unit -- scripts && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/verify.test.mts` → PASS.
- [ ] **Step 6: Commit** `feat(scripts): report verify phases to the gate`.

### Task 6: Docs, versions, harness copy, checks and the PR report

**Files:**
- Modify: `skills/agent-harness-verify-gate/SKILL.md` (`VERIFY_PHASES_FILE` and `{"phase": "build" | "test" | "lint" | "typecheck" | "other", "ms": <number>, "ok": <boolean>, "cached"?: <boolean>}`; which runs send `harness.verify_run`; `block_n` is a charged block, not proof of delivery)
- Modify: `skills/agent-harness-hook-runtime/SKILL.md` (handler context adds `receivedAt`, `hostCreatedAt`, `report(records)`; reports are sent after delivery; a handler under an older hook-runtime, or a delegated call to an older copy, has its reports dropped)
- Modify: `src/hook-runtime/tool.json` (0.6.0 → 0.7.0), `src/hooked-rules/tool.json` (0.6.0 → 0.7.0), `src/verify-gate/tool.json` (0.4.0 → 0.5.0)
- Generated: `skills/*/assets/`, `.agents/harness/` via `pnpm run harness:update`

- [ ] **Step 1:** Edit both SKILL.md files and the three `tool.json` files.
- [ ] **Step 2:** Run `pnpm run harness:update` → `.agents/harness/lock.json` shows the new versions and `.agents/harness/hook-runtime/send.mjs` exists.
- [ ] **Step 3:** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` → all exit 0.
- [ ] **Step 4: Commit** `chore(harness): bump tools and refresh the installed copy`.
- [ ] **Step 5:** Draft the PR body: each acceptance criterion with its evidence; the producer's contract tests (`src/verify-gate/lib/phases.test.mts`, `src/verify-gate/lib/report.test.mts`, the raw-body test in `tests/integrations/verify-gate/telemetry.test.mts`); contracts and areas changed; "Decided without you" from `brainstorm.md`; differences from the task; size against the estimate (M, ~600 lines); effects on later tasks (#108 freezes these names; agent-stats reads `time_source`); discovered work.

## Self-review notes

- Spec coverage: one event per run / nothing sent (Task 4 Step 5), fields and duration (Tasks 3–4), block fields (Task 4), time source (Tasks 2, 4), phases (Tasks 3, 4), budget and stalled receiver (Task 4 Step 6), worker rule kept (Task 2), late reports (Task 2), phase file handover and manual run (Task 3), trigger time in context (Task 2), verify command phases (Task 5), docs, versions and PR report (Task 6).
- Names used across tasks: `HarnessEventRecord.timeMs`, `logRecords`, `postRecords`, `Report`, `ctx.receivedAt`, `ctx.hostCreatedAt`, `ctx.report`, `DispatchResult.reports`, `startSender`, `sendReports`, `GateResult.durationMs/exitKind/phases`, `runRecord`, `timeOf`, `PhaseLog`, `phaseOf` — consistent with design D3–D6.
