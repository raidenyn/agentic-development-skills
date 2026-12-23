## Why

`hooked-rules` exists so that agents do not skip repository rules, but nothing shows how often a rule had to step in. `agent-stats` stores denied tool calls without the rule that denied them, and the rule engine sends no telemetry. Issue #225 asked for a synthetic eval; the owner chose to measure real sessions and PRs instead (`brainstorm.md`, Key Decisions). One record per acting rule makes each rule's denials, passes and deliveries countable per session, branch and harness version.

## What Changes

- The rule engine reports one `harness.rule` record for each rule that acted on a hook event, with the rule's name, the moment and the outcome. It sends no command, path, rule text or proof text.
- The harness event contract gains `harness.rule`, with example bodies and contract tests. This is additive: the envelope does not change and `eventVersion` stays 1.
- The telemetry skill lists the event and defines the rule metrics: what a denial means at each moment, and how to read them per PR and per harness version.
- The rule engine skill says what the engine sends.
- A follow-up issue in `raidenyn/server-config` asks `agent-stats` to store and report the event. Until it is live the records are dropped by the receiver.

Not part of this change: the synthetic eval, the prose-versus-hook comparison, checks of whether an agent followed a delivered rule, and records for plug-in guards that deny without a rule.

## Capabilities

### New Capabilities

- `rule-outcome-events`: which rule outcomes the rule engine reports, with which fields, and what it never sends.

### Modified Capabilities

- `harness-event-contract`: the written contract and its proof cover a third event, `harness.rule`.
- `module-structure`: `rule-engine` also uses `telemetry` and owns the spec `rule-outcome-events`.
- `telemetry-guidance`: the event reference lists all three events, and the metrics reference defines the rule metrics.

## Impact

- Code: `modules/rule-engine/src/rule-engine/` (version 0.2.0), `modules/rule-engine/module.json`, `scripts/harness-contract.mts`, `scripts/affected.mts`.
- Contract: `contracts/harness-events/`, `tests/unit/harness-contract.test.mts`, a new integration contract test in `modules/rule-engine/`.
- Docs: `agent-harness-telemetry`, `agent-harness-rule-engine`, the hooked rule `repo-harness-event-contract.md`.
- Dependencies: none added.
- Other systems: `raidenyn/server-config` needs a parser and a report. This repository's own sessions send the event only after a release and a harness pin.
