## Why

Harness telemetry is set up and read from facts spread over two tool skills, the event contract, the Verify runs plan and agent-stats. No skill tells an agent, in one place, how to wire a machine, onboard a repository, what each event field means or how each harness metric is counted. The Guidance milestone is proved by onboarding a second repository by following such a skill, so it is needed now, and it must stay in step with `contracts/harness-events/contract.json`.

## What Changes

- New skill `agent-harness-telemetry` in `skills/agent-harness-telemetry/`, with its marketplace entry and README row. `SKILL.md` covers host wiring (Claude Code's OpenTelemetry export, the OpenCode OTel plugin, the settings file `~/.config/agent-harness/telemetry.json`), why a file and not a variable, the OpenCode proxy note, the order of onboarding a repository by skill name, and when no record is sent. `references/events.md` lists both events (`harness.versions`, `harness.verify_run`) with every attribute, its type, presence and fixed values, what is never sent, and the Verify phase report. `references/metrics.md` defines the seven metrics of the RFC and the `agent-stats` command and section that shows each.
- New unit test `scripts/skill-tests/agent-harness-telemetry.test.mts` that fails when `references/events.md` names an event, attribute, type, presence, fixed value, never-sent value or phase name that `contract.json` does not have, or leaves one out.
- **Verify test selection**
  - From: a changed `skills/**` path runs only `node scripts/skills.mts validate`.
  - To: a changed path under `skills/<name>/`, other than `assets/`, also runs `scripts/skill-tests/<name>.test.mts` when it exists.
  - Reason: so the skill's contract test runs on the skill's own edits, not only in CI.
  - Impact: non-breaking; only skills with such a test gain a unit test in their plan.
- One pointer line to the new skill in the Telemetry section of `agent-harness-hook-runtime` and of `agent-harness-verify-gate`.

## Capabilities

### New Capabilities
- `telemetry-guidance`: what the `agent-harness-telemetry` skill must cover (host wiring, settings file, onboarding order, both events in step with the contract, the phase report, the seven metrics with their agent-stats sections) and the test that keeps it in step with `contract.json`.

### Modified Capabilities
- `code-quality-checks`: the requirement "The verify gate runs related tests: Markdown and skill files" adds the skill's content test to the plan for a changed skill file.

## Impact

- New: `skills/agent-harness-telemetry/` (SKILL.md, references), `scripts/skill-tests/` (comparison module and test), marketplace entry, README row.
- Changed: `scripts/affected.mts` and its unit test; one line each in `skills/agent-harness-hook-runtime/SKILL.md` and `skills/agent-harness-verify-gate/SKILL.md`.
- Unchanged: the events, the settings file, the phase report, everything under `src/` and `contracts/harness-events/` (no acknowledgement), agent-stats in server-config. No new dependency.

## Design constraints

- **RFC:** https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md · **Milestone:** Guidance
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/110
- **Decisions this task implements:** [Settings file](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve), [Metrics to measure](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve), [Split of work](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve); one skill, not two ([Left to implementation](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#left-to-implementation), settled by the person on 2026-12-06)
- **Contracts:** [Harness event](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#harness-event) (provisional), consumed · [Settings file](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#settings-file) (frozen), consumed · [Verify phase report](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#verify-phase-report) (provisional), consumed. The checked-in contract `contracts/harness-events/contract.json` is what the code sends; describe that.
- **Conditions:** none
- **Rule:** Follow the frozen contracts and agreed decisions as written. If one turns out wrong, stop and propose a follow-up RFC. Do not diverge in this change's own design.
