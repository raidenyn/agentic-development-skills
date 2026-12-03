## Why

The RFC "Report harness versions and verify runs to the agent telemetry receiver" left the Harness event field names provisional until the decider had seen the verify metrics over real sessions, and the Verify phase report provisional until a week of use here. Both events now reach agent-stats from both hosts, and the Guidance milestone documents these names and waits for this freeze. Old and new data are compared by field name, so the names must be fixed before more repositories send them.

## What Changes

- Add the decision record `openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md` beside the RFC. It lists every field of `harness.versions` and `harness.verify_run` with its values, encoding and the metric it serves; names the fields never seen in real data; freezes the names (additive only, a changed meaning raises `event.version`); states the `harness.versions` acceptance rule and how blocked turn ends are counted; states the Verify phase report's stability and the first and last day of use that the evidence supports; and records the decider's acceptance with the date.
- The pull request carries the evidence: the two `agent-stats report --repo raidenyn/agentic-development-skills --section verify` outputs, `--agent claude` and `--agent opencode`, run on the dev server by the implementing session, each with at least one real session and showing verify runs per turn, first-run pass rate and time per trigger and phase; the producer's and receiver's contract tests, mapped to each part of the wire shape and run on each repository's `main`; a counts-only query over agent-stats' store (records per event and host, joins to sessions and turns, unmatched runs, presence of each optional field and value variant, spans of phase use as information, the phase report staying provisional by `design.md` D4); and the results of `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`. State the report's actual first-run pass-rate denominator: instrumented turns with a `task` or `turn-end` run, scored by the first such run. The report excludes `edit`; the RFC says first verify run without that exclusion. If missing wire coverage is confirmed, stop and report it before asking the decider to accept the freeze.
- With both report outputs, ask the decider to accept the field-name freeze and, as part of that question, confirm whether the report's denominator is the agreed milestone interpretation before treating the output as proof of the RFC metric. Ask separately whether to keep the blocked-turn-end meaning (a charged block, a later refund not told apart).
- The Verify phase report stays provisional in this change: the store keeps no per-run command or revision, so a week of use by this repository's verify command cannot be proved (`design.md` D4). Its criterion is marked "not done" and a follow-up task holds the stability statement (rule Work that does not fit). The owner's decision to start on existing data does not change that RFC condition.
- No code, tool, agent-stats or RFC change. A field the decider wants renamed, removed or redefined stops the task and becomes a follow-up RFC.
- By the owner's decision of 2026-12-03, the work starts on the data agent-stats holds now, without the full week the task's "Ready to start when" asks; the record states the span. That decision is permission to start, not a change to the Verify phase report's one-week condition.

## Capabilities

### New Capabilities
- `harness-event-freeze`: what the decision record that freezes the Harness event and records the Verify phase report's provisional status must contain, and the evidence it rests on.

### Modified Capabilities
<!-- none: verify-run-events and agent-hook-runtime already state the shapes; the freeze changes no requirement of either -->

## Impact

- New file under `openspec/design/archive/2026-11-velocity-quality-metrics/`.
- Contracts: the Harness event moves from provisional to frozen. The Verify phase report stays provisional; a follow-up task holds its stability statement. No shape changes.
- The Guidance milestone can document the frozen field names; whether it also waits for the phase report's stability is the follow-up task's dependency, set by the rule Work that does not fit.
- The field-to-test map and the store-query recipe are in `brainstorm.md` (Evidence) and are carried into the design.
- No dependencies, no tool version bump, no `harness:update`.

## Design constraints

- **RFC:** https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md · **Milestone:** Verify runs
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/108
- **Decisions this task implements:** [Harness event](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve) (fields frozen later by a decision record), [Metrics to measure](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve)
- **Contracts:** [Harness event](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#harness-event) (provisional, frozen by this task) · [Verify phase report](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#verify-phase-report) (provisional, stable after one week of use here)
- **Conditions:** the decider has seen the metrics in the report (RFC, Harness event, Stability).
- **Rule:** Follow the frozen contracts and agreed decisions as written. If one turns out wrong, stop and propose a follow-up RFC. Do not diverge in this change's own design.
