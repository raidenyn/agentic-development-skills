## Why

The agent-stats report cannot tell how long verification takes, how often it fails before the first
pass, or how many turn ends it blocks: the harness sends only `harness.versions` today. The verify gate
is the only place that knows when a verify run happened and how it ended, so it must produce the
`harness.verify_run` event and the Verify phase report that the agent-stats task and the Guidance
milestone consume.

## What Changes

**Verify gate**
- From: a run is not timed on the hook path and nothing is sent.
- To: every run that started the command from a hook (`edit`, `task`, `turn-end`) sends one
  `harness.verify_run` record with `trigger`, `status`, `exit_kind`, `duration_ms`, the turn-end block
  fields and, when the command wrote valid lines, `phases`. Skipped, contended and `cli.mjs run` runs
  send nothing. The gate sets `VERIFY_PHASES_FILE` for each hook run.
- Reason: the RFC's Harness event and Verify phase report contracts.
- Impact: non-breaking. Results, messages, blocks, the pass record and the `verify-pass` proof are
  unchanged; without a receiver address behavior is as today.

**Shared sender**
- From: every field is a `stringValue`; the record time is the send time; one record per request.
- To: number fields are `intValue`; a record can carry its own time; several records go in one request.
- Impact: non-breaking; `harness.versions` keeps its shape.

**Hook runtime**
- From: handlers do not see when the triggering event happened and cannot report harness events.
- To: handlers receive the receipt time and, when the host gives one, the host's creation time, and can
  hand records to the runtime with `report(records)`. The runtime sends them only after the hook's result
  was delivered: on Claude Code from a detached sender started after the output is written, on OpenCode
  from the plugin process. Both are bounded by 1 second.
- Impact: additive handler-context fields; workers still start no process.

**This repository's verify command**
- `scripts/verify.mts` writes one phase line per check it runs and one `cached` line per phase whose
  checks the pass record skipped, when `VERIFY_PHASES_FILE` is set.

Contract roles: produces `harness.verify_run` (provisional) and the Verify phase report (provisional);
consumes the Harness event common fields and the frozen Settings file.

## Design constraints

- **RFC:** https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md · **Milestone:** Verify runs
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/107
- **Decisions this task implements:** [Transport](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve) (direct post, 1 second limit, failures ignored), [Phase report](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve) (optional phases, total time recorded separately), [Metrics to measure](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve), [Additions from the report](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve) (`cached` flag; no manual-run event)
- **Contracts:** [Harness event](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#harness-event) (provisional), `harness.verify_run` produced, common fields consumed · [Verify phase report](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#verify-phase-report) (provisional), produced · [Settings file](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#settings-file) (frozen), consumed
- **Conditions:** events hold no content: no command, file name or output (RFC, Cross-cutting concerns). Every send failure is silent and never changes a hook's result.
- **Rule:** Follow the frozen contracts and agreed decisions as written. If one turns out wrong, stop and propose a follow-up RFC. Do not diverge in this change's own design.

## Capabilities

### New Capabilities
- `verify-run-events`: the `harness.verify_run` record the gate sends after each hook run, its fields,
  record time, phases encoding, what sends nothing, and the reporting budget.

### Modified Capabilities
- `verify-gate-triggers`: the command handover adds `VERIFY_PHASES_FILE`, empty at the start of each
  hook run and not set by `cli.mjs run`.
- `agent-hook-runtime`: the handler context adds the trigger's receipt time, host creation time and
  `report(records)`; reports are sent after delivery (only when a receiver is set); the versions scenario and "Reporting never
  fails or blocks a hook" are scoped so handler reports are sent after the output, not beside the handlers.
- `code-quality-checks`: this repository's verify command writes phase lines when
  `VERIFY_PHASES_FILE` is set.

## Impact

- Code: `src/verify-gate/handler.mts`, `src/verify-gate/lib/gate.mts`, new
  `src/verify-gate/lib/phases.mts` and `src/verify-gate/lib/report.mts`; `src/shared/lib/telemetry.mts`
  and its types; `src/shared/lib/handler.types.mts`; `src/hook-runtime/lib/runtime.mts`,
  `runtime.types.mts`, `supervisor.mts`, `worker-entry.mts`, `opencode-dispatch.mts`, `opencode-hooks.mts`,
  `claude.mts`, new
  `src/hook-runtime/lib/send-start.mts` and `src/hook-runtime/send.mts`; `scripts/verify.mts`, new
  `scripts/verify-phases.mts`; `scripts/affected.mts` (`RUNTIME_EDGES`).
- Docs: `skills/agent-harness-verify-gate/SKILL.md` (command environment) and
  `skills/agent-harness-hook-runtime/SKILL.md` (handler context).
- Tools: `hook-runtime`, `hooked-rules`, `verify-gate` each bump once (shared module); `pnpm run
  harness:update` refreshes `.agents/harness/`.
- Tests: new unit tests and integration tests under `tests/integrations/verify-gate/`, hook-runtime
  tests, and `tests/integrations/scripts/verify.test.mts`.
- Dependencies: none.
