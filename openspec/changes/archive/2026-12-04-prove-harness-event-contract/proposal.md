## Why

`harness.versions` and `harness.verify_run` ship, and agent-stats stores them, but no single place says
what they contain and 19 field values are proved by no test (coverage check on #108). A refactor, or an
agent rewriting a test to match, could rename a field or drop a value, and the break would show only as a
gap in the metrics report. This change writes the contract down from the code, proves it value by value,
publishes example records for agent-stats' own tests, and makes any later change to it loud.

## What Changes

- Add `contracts/harness-events/`: `contract.json` (both events and the Verify phase report, every
  attribute with its OTLP type, allowed values and presence rule), a `README.md`, one example OTLP body
  per event and value under `examples/`, and `acknowledged.json` (the acknowledged fingerprint).
- Add producer contract tests that assert, for every field and value, the raw body the real sending code
  posts, including the 19 unproved values and the absence of a record for `exit_kind` `aborted`.
- Add `scripts/harness-contract.mts` (`check`, `acknowledge`): fails on an unacknowledged change of the
  contract, examples or contract tests, and on a removal or type change without a raised `event.version`;
  its message tells the agent to tell the user what the change may break for stored data and agent-stats.
  It runs in `pnpm run check` and in the verify command when those files change; a change to the sending
  code runs the contract tests.
- Add the hooked rule `repo-harness-event-contract` (a gate before `acknowledge`) and its `AGENTS.md` pointer.
- `pnpm run check` and the verify command's full units also run the contract check.
- No change to what any tool sends, no new dependency, no tool version bump.

## Capabilities

### New Capabilities

- `harness-event-contract`: the written wire contract of the Harness events and the Verify phase report,
  the shared example records, the producer contract tests and the guard against silent change.

### Modified Capabilities

- `code-quality-checks`: `pnpm run check` also runs the contract check after the tests.
  (`verify-run-events` describes what is sent and does not change.)

## Impact

- New: `contracts/harness-events/**`, `scripts/harness-contract.mts` and its test,
  `src/shared/lib/harness-contract.test.mts`, `tests/integrations/verify-gate/contract.test.mts`,
  `tests/integrations/hook-runtime/contract.test.mts`, `.agents/hooked-rules/repo-harness-event-contract.md`.
- Changed: `package.json` (`check` runs the guard), `scripts/affected.mts` (selects the guard),
  `scripts/verify.mts` (`fullUnits` includes it),
  `AGENTS.md` (pointer block).
- raidenyn/server-config#17 consumes `contracts/harness-events/examples/`.

## Design constraints

- **RFC:** https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md · **Milestone:** Verify runs
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/108
- **Contracts:** [Harness event](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#harness-event) (provisional; its compatibility rule applies: additive only, a changed meaning raises `event.version`) · [Verify phase report](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#verify-phase-report) (provisional)
- **Rule:** Test the contract as the code sends it. Do not change what is sent in this task.
