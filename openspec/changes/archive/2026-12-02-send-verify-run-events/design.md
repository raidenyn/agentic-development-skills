## Context

Task #107 of the RFC "Report harness versions and verify runs to the agent telemetry receiver" (milestone
Verify runs). Versions on sessions already shipped the settings file, `readEndpoint`, `logRecord` and
`postEvent` (`src/shared/lib/telemetry.mts`, built into all three tools) and `reportSessionStart`
(`src/hook-runtime/lib/versions.mts`).

Current state that shapes the design (from `main` at 405b6415):

- `runGate`/`attempt` (`src/verify-gate/lib/gate.mts`) holds the gate lock across content key, changed
  list, `runCommand` and the pass record. It does not time the command. An aborted run returns
  `{status: 'failed', aborted: true}` with no exit kind.
- `turnEnd` in `src/verify-gate/handler.mts` gets the block charge through `onFailure`; `chargeBlock`
  answers `{charged, n}`, `{charged: false, limit}` (`maxBlocks` or `SESSION_BLOCKS` = 10), or
  `{busy: true}`.
- Handlers run in worker threads; the supervisor passes only `repoRoot, host, sessionId, agentId,
  deadline, stateDir, config` (`contextData`). The worker posts the result when `handle` resolves.
- The Claude Code entry (`src/hook-runtime/claude.mts`) calls `process.exit(0)` once it wrote the output
  and ran the ack. The OpenCode plugin process lives on.
- OpenCode records `{receivedAt, hostCreatedAt}` for a queued turn end and passes them to
  `opencode-dispatch.mts` `run`, which uses them only for the trace line.

## Goals / Non-Goals

**Goals:**
- One `harness.verify_run` record per hook run that started the command, with every field of the
  contract, posted to `<endpoint>/v1/logs`.
- `VERIFY_PHASES_FILE` for hook runs, read back into `phases`.
- This repository's `scripts/verify.mts` writes phase lines as the Cached phase assumption counts them.
- With a stalled receiver, the same hook result is delivered no later than with no receiver; reporting
  adds at most 1 second and never outlives its budget.

**Non-Goals:**
- Storing or reporting events (agent-stats), freezing field names (#108), onboarding guidance.
- Any change to `harness.versions`, the settings file, gate results, messages, blocks, pass record or the
  `verify-pass` proof.
- An event for `cli.mjs run` or the proof; retries, queues or a local event file; delaying a turn-end
  event until its block is delivered or refunded.

## Decisions

### D1. The gate times the command and reports how it ended

`attempt` takes `t0` immediately before `runCommand` and `t1` when it returns, and adds `durationMs =
round(t1 - t0)` and `exitKind` to every result that started the command, including the aborted result
(`exitKind: 'aborted'`). Lock wait, content key and changed list stay outside the window (assumption Run
duration). Gate results gain fields only; existing fields and texts do not change.

Alternative: time in the handler around `runGate` — rejected, it would include the lock wait.

### D2. The phase file is a fixed file in the gate state folder, emptied under the lock

`runGate` takes an optional `phasesFile`. When set, `attempt` writes it empty right before the command,
passes it as `VERIFY_PHASES_FILE`, and after the command reads it into `phases` (via
`src/verify-gate/lib/phases.mts`) and removes it, all under the gate lock, so no two runs share it. When
not set, `VERIFY_PHASES_FILE` is unset (`undefined` unsets an inherited value, as `VERIFY_FILE` does).
The handler passes `<gate state dir>/phases.jsonl`; `cli.mjs run` passes nothing. If the file cannot be
created, the run goes on without the variable.

The reader applies the contract: split lines, `JSON.parse` each, keep objects whose `ms` is a finite
number ≥ 0 and `ok` a boolean (`cached`, when present, a boolean); unknown or non-string phase names
become `other`; `ms` is rounded and capped at 86,400,000; at most 32 entries; entries joined by `,` as
`<phase>:<ms>:<ok>[:<cached>]`. No valid line → no `phases`. It reads at most a bounded number of bytes
(1 MiB) so a runaway command cannot stall the hook.

### D3. The handler builds the records and hands them to the runtime

`src/verify-gate/lib/report.mts` exports `runRecord(result, trigger, ctx, charge?)` and
`withRecords(ctx, fn)`, which gives `fn` a records array and calls `ctx.report?.(records)` once when `fn`
settles and the array is not empty. `handle` wraps `afterTool` and `turnEnd` in it; they and
`editResult`/`taskTickResult` only push a record for each `runGate` result whose status is `passed` or
`failed`. This keeps `turnEnd` (cognitive complexity 14 today) under the Biome limit, and keeps report
bookkeeping out of `awaitHandler` in the runtime. Nothing is awaited between the runs of an edit with several files, and the handler
reads no settings, opens no socket and starts no process.

Alternatives: awaiting `postEvent` in the handler (delays the result), a detached child started from the
worker (breaks "A worker SHALL NOT spawn processes", and `process.execPath` is Bun's binary on OpenCode),
a `reports` field in the handler result (changes the validated result shape). See `brainstorm.md`.

### D3a. The runtime sends after delivery

- `HandlerContext.report?(records: HarnessEventRecord[]): void` is set by `handlerContext` in
  `runtime.mts`. While the run is open it validates the records (array of objects with string `name`, at
  most 32 per call) and appends `{records, deadlineAt: min(now + REPORT_BUDGET_MS, deadline)}` to the
  dispatch; after the run ended it drops them. `REPORT_BUDGET_MS` = 1000.
- In a worker, `ctx.report` posts `{type: 'report', requestId, records}`; the supervisor forwards it like
  `trace` (dropped for an ended event or a replaced worker). The worker posts it before the result
  message, so ordering holds.
- `DispatchResult.reports?: {records, deadlineAt}[]` merges every handler's reports.
- Proof contexts (`runProof` in `runtime.mts`, `runProof` in `worker-entry.mts`) set `report` to a no-op.
- Claude Code: `runAsScript` in `claude.mts`, after `emit` (or with an empty output) and before
  `finish`'s exit, calls `startSender(reports)` (`src/hook-runtime/lib/send-start.mts`): when there is a
  report, `deadlineAt > now` and `readEndpoint(homeFolder())` gives an address, it spawns `process.execPath` on `send.<ext>` next to the entry (extension
  from `import.meta.url`, as `supervisor.mts` does for `worker-entry`) with one JSON argument
  `{records, deadlineAt}`, `detached: true`, `stdio: 'ignore'`, `windowsHide`, and `unref()`; every error
  is swallowed. The detached payload is capped at 24 KiB: records are dropped from the end until the
  serialized payload fits, so a large record set cannot exceed the OS command-line limit (the budget
  rule drops what does not fit silently). The signal and crash paths start nothing. `main()` in process (tests) returns `reports` and
  starts nothing; a delegated call returns the delegate copy's `reports`, so the delegating entry sends
  them (both copies need this version; with an older copy the reports are dropped, which the hook-runtime
  skill notes).
- `src/hook-runtime/send.mts`: sets a hard `setTimeout(exit, deadlineAt − Date.now())`, exits at once when
  that is not positive, reads `readEndpoint(homeFolder())`, and calls `postRecords(endpoint, records,
  undefined, deadlineAt − Date.now())`. The endpoint never appears on a command line.
- OpenCode: `run` in `opencode-dispatch.mts`, after it wrote the trace, calls `void sendReports(reports)`,
  which yields one timer turn (so the result is returned first, as `reportSessionStart` does), reads the
  endpoint, and posts with the remaining time to `deadlineAt`. No process is started, so Bun is not an
  issue. A dispatch that `run` drops because the session turned foreign (`null`) drops its reports too.
  The send may precede the host effect the result causes (a synthetic turn-end message, a queued
  system text); it may not precede the dispatch result, and it never delays the hook: waiting for a
  queued prompt or session text would outlast the 1-second budget and lose the report.
- `scripts/affected.mts` `RUNTIME_EDGES` gains `['src/hook-runtime/lib/send-start.mts',
  ['src/hook-runtime/send.mts']]`.

Why a detached child on Claude Code: the hook process exits once it wrote its decision; an in-process
request would be killed, and awaiting it would delay the exit, which the host waits for. The child is
started by the main thread after delivery, so the worker rule is untouched; the supervisor does not own it
because it must outlive the hook process, and it is bounded by `deadlineAt`.

### D4. Record fields

Common fields as `harness.versions` sends them (`event.name`, `event.version` = 1, `session.id`,
`agent.id`, `agent.host`). Own fields:

- `trigger`, `status` (`passed`/`failed`), `exit_kind` — strings.
- `duration_ms` — integer.
- `block_n` — integer, turn end with a charged block (`charge.n`).
- `block_limit` — integer, turn end whose charge was refused for a limit and not busy (`charge.limit`).
- Neither when the charge was busy, when the root turn end had running subagents (no charge is made),
  on an aborted turn end (no charge), or on other triggers.
- `phases` — string, only when D2 produced one.
- `time_source` — `host` when `ctx.hostCreatedAt` is set; `receipt-late` for an OpenCode `turn.end`
  without it; otherwise `receipt`. `timeUnixNano` is `hostCreatedAt ?? receivedAt` in nanoseconds; when
  the runtime gave neither (handler called directly by tests), the handler's call time. `logRecords`
  writes a time only when it is a finite positive number, truncated to an integer, else the send time.

No field carries a command, file name or output.

### D5. The shared sender carries numbers as `intValue`

`HarnessEventRecord.fields` widens to `string | number | undefined` and gains optional `timeMs`. A
non-finite number field is left out.
`logRecord` writes a number as `{intValue: String(Math.trunc(n))}` and a string as `stringValue`;
`timeUnixNano` is `timeMs ?? nowMs`. `harness.versions` passes only strings and no time, so its request is
the same shape. `logRecords(events, nowMs)` builds one request for several records, and
`postRecords(endpoint, events, send?, timeoutMs?)` posts it; `postEvent` delegates to it.

### D6. The runtime passes the trigger time to handlers

`DispatchOptions` gains optional `received: {receivedAt?: number; hostCreatedAt?: number}`;
`handlerContext` sets `ctx.receivedAt` (default: the dispatch start) and `ctx.hostCreatedAt` (only a
finite positive number, truncated to an integer; anything else is left out, so the record falls back to
receipt time and source); the supervisor's `contextData` carries both to the worker. `HandlerContext` gains both as
optional fields (additive extension of the Hook handler interface; listed in the PR). Claude Code passes
`{receivedAt: opts.start}`, the runtime's receipt time of the hook input (after stdin was read; the trace
keeps `processStart` separately). OpenCode `run` passes the `Received` it already gets for a turn end;
the tool hooks (`toolBefore`, `toolAfter` in `src/hook-runtime/lib/opencode-hooks.mts`) take `host.now()` on entry, before
`dispatch.begin`, and pass it as `received.receivedAt`. A turn end whose gate run was queued keeps its
completion's `hostCreatedAt`, so the record time is the completion's time, not the run's.

### D7. This repository's verify command writes phase lines

`scripts/verify.mts` gets a `PhaseLog` (`scripts/verify-phases.mts`) opened from `VERIFY_PHASES_FILE`;
without it every call is a no-op. Each executed check invocation appends `{phase, ms, ok}` with the
check's wall time; the phase comes from the argv: `VALIDATE`, `INSTALL_CHECKS`, `POINTERS` and the
`pnpm run check` fallback → `other`; Biome → `lint`; `TYPECHECK` → `typecheck`; `BUILD`, `BUILD_CHECK` →
`build`; test runs → `test`. In `recordedPlan`, `keep` notes, per phase, a unit that `PassFilter.mustRun`
dropped without calling its fallback (a usable record decided); after planning, one `{phase, ms: 0, ok:
true, cached: true}` line per such phase. Units the fallback rejected (not selected) are not reported.
Every append is inside `try`; a failed append disables further writes and never changes output or exit
code. Checks are started without `VERIFY_PHASES_FILE`, so a check that runs `scripts/verify.mts` again (the
verify integration suite) never writes into the outer file. Executed lines are written as checks finish; cached lines before the first check runs.

### D8. Versions and docs

`hook-runtime` (runtime, entries, sender), `verify-gate` (handler, gate) and `hooked-rules` (the shared
telemetry module is built into it) each bump their minor version once, then `pnpm run harness:update`.
`skills/agent-harness-verify-gate/SKILL.md` documents `VERIFY_PHASES_FILE`, its line format, which runs
send `harness.verify_run`, and that `block_n` marks a charged block, not a delivered one.
`skills/agent-harness-hook-runtime/SKILL.md` adds `receivedAt`, `hostCreatedAt` and `report` to the
handler context and says that reports are sent after delivery.

## Risks / Trade-offs

- [The detached child lives past the Claude Code hook process] → It does one post, exits at `deadlineAt`
  (≤ 1 s after the report, start-up included), and inherits no stdio, so it cannot hold the host's pipes.
- [Starting a Node process per Claude Code hook call that ran the command costs ~30–50 ms of CPU] → Only
  when a run reported something, and after the decision was written; runs take seconds.
- [An `aborted` record is never sent through a host] → The gate's own timer ends a long command as
  `timeout` 1 second before the handler deadline (`handler.mts` `RUN_MARGIN_MS`), and `ctx.signal` fires
  only after the run closed, when reports are dropped and `deadlineAt` has passed. `aborted` records are
  built and unit-tested; the receiver sees `timeout`. Accepted by the task (assumption Aborted runs).
- [`block_n` does not prove delivery] → Accepted (assumption Blocked turn end); documented in the skill.
- [The sender path is wrong in a built tool or from source] → Extension taken from the running module;
  the integration tests run the built entry against a local receiver; `RUNTIME_EDGES` selects them when
  `send.mts` changes.
- [The OpenCode path is tested on Node, not Bun] → The OpenCode path starts no process and uses only
  `fetch` and timers, which Bun provides; a unit test asserts it never calls `spawn`.

## Migration Plan

Additive. Machines without an endpoint behave as today. Rollback is reverting the PR and re-running
`pnpm run harness:update`.

## Open Questions

None.
