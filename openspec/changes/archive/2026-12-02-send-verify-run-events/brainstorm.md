## Design Summary

Input: task [#107](https://github.com/raidenyn/agentic-development-skills/issues/107) of the accepted RFC
"Report harness versions and verify runs to the agent telemetry receiver", milestone Verify runs. The task
file is the design approval; this brainstorm settles only the choices it leaves open, by
`openspec/decision-policy.md`.

After every verify run that ran its command from a hook, the verify gate sends one `harness.verify_run`
OTLP log record to the receiver named in `~/.config/agent-harness/telemetry.json`. The record carries the
common fields, `trigger`, `status`, `exit_kind`, `duration_ms`, the turn-end block fields and, when the
command reported them, `phases`. This repository's `scripts/verify.mts` writes the phase lines. Nothing is
sent without a receiver address, for skipped or contended runs, or for `cli.mjs run`. Reporting never
changes or delays a hook's result and is bounded by 1 second.

How the code works today (reconciled against `main` at 405b6415):

- `runGate` (`src/verify-gate/lib/gate.mts`) waits for the gate lock, computes the content key and the
  changed list, and calls `runCommand`. It does not time the command. An aborted run returns
  `{status: 'failed', aborted: true}` without `exitKind`; other failures carry `failure.exitKind`.
- `chargeBlock` returns `{charged, n, id}`, `{charged: false, limit}` (limit = `maxBlocks` or
  `SESSION_BLOCKS`), or `{charged: false, limit: max, busy: true}` when the ledger lock was not won.
- `HandlerContext` carries no trigger time. OpenCode records `receivedAt`/`hostCreatedAt` per queued
  turn end (`opencode-hooks.mts`) but they reach only the trace line in `opencode-dispatch.mts` `run`.
  The supervisor passes the worker only `repoRoot, host, sessionId, agentId, deadline, stateDir, config`
  (`supervisor.mts` `contextData`).
- The worker posts its result when `handle` returns (`worker-entry.mts`). The Claude Code entry calls
  `process.exit(0)` right after it writes the output and runs the ack (`claude.mts` `runAsScript`), so
  nothing still running in that process outlives delivery.
- `logRecord` in `src/shared/lib/telemetry.mts` turns every field into `stringValue` and stamps
  `timeUnixNano` with the send time. `postEvent` bounds one fetch.

## Alternatives Considered

### Alternative A: Send in the handler, awaited before returning
- **Approach**: after the gate run, `await postEvent(...)` with the remaining budget, then return.
- **Pros**: smallest code; same process; reuses `postEvent` as is.
- **Cons**: a stalled receiver delays the hook's result by up to 1 second, which breaks the Reporting
  budget assumption ("the result is handed to the runtime no later than it would be with no receiver")
  and the stalled-receiver criterion.
- **Why not chosen**: violates the task's acceptance criteria.

### Alternative B: Hand the records to the runtime inside the handler result
- **Approach**: add a `reports` field to `HandlerResult`; the runtime posts them after the host output.
- **Pros**: one sending place; the runtime knows when delivery happened.
- **Cons**: changes the result shape every handler is validated against (`validate` in `runtime.mts`)
  and that the hooked-rules handler and third-party handlers return.
- **Why not chosen**: a separate `report(records)` context function gives the same runtime-side sending
  without touching the result contract.

### Alternative C: Fire-and-forget fetch, or a detached child, from the worker
- **Approach**: schedule `postEvent` with `setImmediate` after `handle` resolves.
- **Pros**: no extra process.
- **Cons**: on Claude Code the process exits as soon as the output is written and the ack ran, killing
  the request; a detached child started by the worker breaks the rule that a worker never starts a
  process, and `process.execPath` is not Node on OpenCode (Bun).
- **Why not chosen**: events lost on Claude Code, or a contract change and a broken OpenCode path.

## Agreed Approach

The gate produces, the handler reports, the hook runtime sends after delivery.

1. `runGate` gains an optional `phasesFile` and returns `durationMs` (wall time around `runCommand` only)
   and `exitKind` on every run that started the command, including an aborted run (`exit_kind` =
   `aborted`). The handler alone passes `phasesFile`; `cli.mjs run` never does.
2. The phase file is `<gate state dir>/phases.jsonl`, truncated to empty under the gate lock just before
   the command starts and read right after it ends, still under the lock, so concurrent runs never share
   it. The reader (`src/verify-gate/lib/phases.mts`) builds the `phases` string exactly as the contract
   says.
3. The handler builds one record per run that ran (`passed`/`failed`) in a hook call and, once, just
   before it returns, hands them to the runtime with a new handler-context function `report(records)`.
   In a worker this is a `report` message to the supervisor, posted before the result message, so it
   follows the Worker messages rules (late messages of an ended event are dropped). The handler never
   reads the settings file, opens a socket or starts a process.
4. The runtime collects the reports of one dispatch into `DispatchResult.reports` with an absolute
   `deadlineAt = min(reportedAt + 1000, handler deadline)` and sends them only after the hook's result
   was handed over:
   - Claude Code: after `claude.mjs` writes its output, and before it exits, it starts one detached Node
     child (`process.execPath` is Node there) on the hook runtime's `send.mjs`, passing only the records
     and `deadlineAt` as one JSON argument. The child reads the settings file itself (the endpoint, which
     may carry a token in its query, is never on a command line), posts all records in one request, and
     exits at `deadlineAt` at the latest, also when it starts too late.
   - OpenCode (Bun): the plugin process lives on, so the dispatcher sends from its own thread, deferred one
     turn after it returned the result (as `reportSessionStart` does), with `AbortSignal.timeout` up to
     `deadlineAt`; no process is started.
5. The shared sender (`src/shared/lib/telemetry.mts`) gains: number fields carried as `intValue`, an
   explicit record time (finite, truncated), and a multi-record post `postRecords`.
6. The runtime passes the trigger time to handlers: optional `HandlerContext.receivedAt` and
   `HandlerContext.hostCreatedAt`, carried through the supervisor's `contextData`. Claude Code sets
   `receivedAt` to the runtime's receipt time of the hook input; OpenCode passes the `Received` it already
   records for a queued turn end, and its tool hooks (`opencode-hooks.mts`) pass their entry time. The handler derives `time_source`: `host` when `hostCreatedAt` is set,
   `receipt-late` for an OpenCode turn end without it, otherwise `receipt`.
7. `scripts/verify.mts` appends one line per check invocation it runs (phase by argv: `VALIDATE`,
   install checks, `POINTERS`, `pnpm run check` → `other`; Biome → `lint`; `TYPECHECK` → `typecheck`;
   `BUILD`, `BUILD_CHECK` → `build`; test runs → `test`) plus one `cached` line per phase where the pass
   record skipped a unit from a usable record. Every write is in a `try`; nothing is written without
   `VERIFY_PHASES_FILE`, and the checks it starts do not inherit the variable.

Why: it keeps the existing rule that a worker never starts a process (`agent-hook-runtime`, "Handlers in
workers under a supervisor"), works on Bun, sends only after delivery on both hosts, and keeps the gate's
results, messages, blocks, pass record and proof unchanged.

## Key Decisions

- Time the run in `attempt` (gate), around `runCommand` only, so lock wait, content key and changed list
  are excluded (assumption Run duration).
- Build records in the handler, not the gate: the gate is shared with `cli.mjs run`, which must not send.
- Send in the runtime, after delivery: one request per hook call; one budget per hook call.
- `cli.mjs run` does not set `VERIFY_PHASES_FILE`.
- `pnpm run check` (the no-record fallback in `scripts/verify.mts`) reports one `other` line.
- `block_n` from a charged block, `block_limit` from an uncharged, non-busy charge; neither when the
  charge was busy, when subagents ran, or on other triggers.
- An aborted run is reported only when the handler still gets to call `report`; at the real worker
  deadline the supervisor retires the worker, and nothing is sent (assumption Aborted runs).
- Version bumps: `hook-runtime` (runtime and sender), `verify-gate` (handler) and `hooked-rules` (the
  shared telemetry module is built into it) each bump once; then `pnpm run harness:update`.

## Decided without you

- Additive extension of the Hook handler interface: optional `HandlerContext.receivedAt`,
  `HandlerContext.hostCreatedAt` and `HandlerContext.report(records)`, a `report` worker message, and
  `DispatchResult.reports` (policy: additive contract extension → decide, list in the PR).
- Additive extension of the shared sender: numeric fields as `intValue`, explicit record time,
  multi-record post (policy: additive extension → decide, list in the PR). `harness.versions` output is
  unchanged.
- The Claude Code hook process starts a detached sender after writing its output. It is started by the
  main thread, not a worker, does one bounded post and is not owned by the supervisor (it must outlive the
  hook process). Listed in the PR.
- No new dependency.

## Open Questions

None that block. The issue's open choices are settled above.
