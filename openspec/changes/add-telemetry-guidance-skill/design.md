## Context

Telemetry for the harness exists and runs: the hook runtime sends `harness.versions` at a root session start (`src/hook-runtime/lib/versions.mts`), the verify gate sends `harness.verify_run` after each run that ran the command (`src/verify-gate/lib/report.mts`), both through `postRecords` (`src/shared/lib/telemetry.mts`) to the `endpoint` of `~/.config/agent-harness/telemetry.json`. The wire shape is checked in at `contracts/harness-events/contract.json`, which wins over the RFC's field reference. The verify command may write phase lines to `VERIFY_PHASES_FILE` (`src/verify-gate/lib/phases.mts`; this repository's writer is `scripts/verify-phases.mts`). agent-stats (server-config `dev/.config/agent-stats/`) joins both events to sessions and shows them in `agent-stats report --section versions`, `--section verify` and in `agent-stats check` ("Harness versions").

What a person or agent needs to set this up is split over `skills/agent-harness-hook-runtime/SKILL.md` (Telemetry, `hook-runtime.buildFiles`), `skills/agent-harness-verify-gate/SKILL.md` (Telemetry, phase lines), `contracts/harness-events/README.md`, the plan of Verify runs (#102, Assumptions and Questions and answers) and the dev server's host settings (`~/.claude/settings.json` `env`, `~/.config/opencode/opencode.jsonc` plugin `@devtheops/opencode-plugin-otel@2.1.0`).

Constraints: the events, the settings file, the phase report, `src/` and `contracts/harness-events/` do not change. The skill follows the repository's conventions (`AGENTS.md`): `description` starts with "Use when", spec frontmatter keys only, `SKILL.md` under about 500 lines.

## Goals / Non-Goals

**Goals:**
- One skill that lets an agent wire a machine, onboard a repository and confirm it works, without other sources.
- Every event, attribute, type, presence, fixed value, never-sent value and phase name in the skill matches `contract.json`, enforced by a unit test in both directions.
- Each of the seven metrics defined as agent-stats counts it, with the command and section that shows it.
- The skill's test runs on edits of the skill in the verify command, not only in CI.

**Non-Goals:**
- Onboarding line-mcp or another repository (next task).
- Changing events, settings, phase report, tools, contract, agent-stats or the dashboard.
- Rewriting the Telemetry sections of the two tool skills (one pointer line each only).
- Pull request and CI outcomes (follow-up feature of the RFC).

## Decisions

### D1. Skill layout: `SKILL.md` plus two references

`SKILL.md` is what is followed: when to use, the data flow in a few lines, **Host wiring** (per machine), **Onboard a repository** (ordered steps by skill name), **Check it works**, **When nothing is sent** (summary), and links. `references/events.md` and `references/metrics.md` are looked up. Alternative: one file; rejected because the field reference and metrics would push it over the size guide and load on every setup.

**Host wiring** content, from the dev server as it runs:
- Claude Code, in the user's `~/.claude/settings.json` `env`: `CLAUDE_CODE_ENABLE_TELEMETRY` `1`, `OTEL_LOGS_EXPORTER` `otlp`, `OTEL_TRACES_EXPORTER` `otlp`, `OTEL_METRICS_EXPORTER` `none`, `OTEL_EXPORTER_OTLP_PROTOCOL` `http/json`, `OTEL_EXPORTER_OTLP_ENDPOINT` the receiver's base URL, plus the extras the dev server sets (`CLAUDE_CODE_ENHANCED_TELEMETRY_BETA`, `OTEL_LOGS_EXPORT_INTERVAL`, `OTEL_TRACES_EXPORT_INTERVAL`, `OTEL_METRICS_INCLUDE_SESSION_ID`, `OTEL_METRICS_INCLUDE_REPOSITORY`, `OTEL_LOG_TOOL_DETAILS`) with what each does, marked as the receiver's needs where agent-stats requires them. Only keys present in server-config `dev/.claude/settings.json` are named.
- OpenCode, in `~/.config/opencode/opencode.jsonc` `plugins`: `@devtheops/opencode-plugin-otel@2.1.0` pinned, with `enabled`, `endpoint`, `protocol` `http/json`, the capture options pinned to `false`, `disabledTraces` `["llm"]` and `disabledMetrics`, as server-config `dev/.config/opencode/opencode.jsonc` has them.
- The harness: `~/.config/agent-harness/telemetry.json` `{"endpoint": "<same base URL>"}`; created holding `{}` by any harness tool's `install` or `update`; the usable-endpoint rule from `contract.json`.
- Why a file: on OpenCode a hook runs in the background server and sees its environment, not the caller's (RFC appendix spike); there is no environment variable.
- Proxy: OpenCode's plugin runs on Bun, whose `fetch` honours `HTTP_PROXY`/`HTTPS_PROXY`; list the receiver in `NO_PROXY`. Claude Code hooks run on Node, which ignores proxy variables.

**Onboard a repository**, in order: (1) `agent-harness-hook-runtime` Onboard; (2) optionally `agent-harness-verify-gate` Onboard; (3) check the settings file has a usable `endpoint` on each machine; (4) optionally `hook-runtime.buildFiles` in `.agents/harness.json`; (5) optionally phase lines from the verify command; (6) start a new session on each host, then confirm with `agent-stats check --repo <repo>` (Harness versions share) and `agent-stats report --repo <repo> --section versions` (and `--section verify` with the gate).

### D2. `references/events.md` has a fixed, parseable table shape

For each event, a heading `## \`<event name>\`` followed by one table:

```
| Field | Type | Presence | Values | Meaning |
| --- | --- | --- | --- | --- |
| `trigger` | string | always | `edit`, `task`, `turn-end` | What started the gate run. |
| `duration_ms` | int | always | free | ... |
```

`Values` is either `free` (the contract's `values: null`) or backticked values joined by `, `. A `### Never sent` list under each event follows; the values a `notSent` entry names are written as `` `status` never `skipped`, `contended` ``-style lines in a small table `| Field | Never sent values |`. A `## Phase report` section holds a table `| Phase |` with one backticked name per row, plus prose for the line format, `phase:ms:ok[:cached]`, `maxEntries` 32, `maxMs` 86 400 000, `maxBytes` 1 MiB. The Meaning column paraphrases the contract's `rule`; prose is not compared. The file says the contract is authoritative.

Alternative: generate the file from `contract.json` (rejected in brainstorm: more code, and the task asks for a test).

### D3. Comparison module and test in `scripts/skill-tests/`

`scripts/skill-tests/telemetry-events.mts` exports pure functions:
- `parseEvents(markdown)` → `{ events: Map<name, Map<field, {type, presence, values: string[] | null}>>, notSent: Map<event, Map<field, string[]>>, phases: string[] }`, reading only the tables of D2 (rows whose first cell is a backticked name).
- `contractView(contract)` → the same shape from `contract.json` (`events[*].attributes`, `events[*].notSent[*].values`, `phaseReport.names`).
- `compareEvents(expected, actual)` → a sorted list of difference strings (`missing field harness.verify_run trigger`, `extra value ...`, `type differs ...`), empty when equal.

`scripts/skill-tests/agent-harness-telemetry.test.mts` (node:test, Node built-ins only): reads both files and asserts no differences; runs the comparison on the file text with the `trigger` row removed and asserts the difference names it; one on a text with an extra field row and asserts an `extra` difference; one with an extra phase name. Functions stay under Biome's complexity 15 and 80 lines.

Alternative: put the test under `src/shared/lib/` beside `harness-contract.test.mts`; rejected because `src/` is shipped tool source and that test file is fingerprinted by the contract guard.

### D4. Verify planner naming rule

In `scripts/affected.mts`, test selection for a changed path `skills/<name>/<rest>` where `<rest>` does not start with `assets/` adds `scripts/skill-tests/<name>.test.mts` as a unit test when the index has it, like `namedIntegration` does for scripts. The comparison module is imported by the test, so a change to it already selects the test by imports. A change under `contracts/harness-events/` falls back to every check in a full run (turn end, ticked task); an edit run there selects only the contract unit test, so the skill test then runs at the next turn end. `scripts/affected.test.mts` gains a case: `skills/agent-harness-telemetry/references/events.md` plans `node scripts/skills.mts validate` and the unit runner with the skill test; `skills/feature-rfc/SKILL.md` still plans no test.

### D5. Metrics in `references/metrics.md`

One section per metric, each with: what it counts, the decisions recorded in #102, and where it shows:

| Metric | Shows in |
|---|---|
| Any existing statistic by harness version | `agent-stats report --section versions` (tool versions, skill release, config hash tables; filters `--tool`, `--skills`, `--config`); share of sessions with versions in `agent-stats check` ("Harness versions") |
| Verify runs per turn and per branch | `--section verify`: runs per instrumented turn, branch table `runs per turn` |
| First-run pass rate | `--section verify`: first `task` or `turn-end` run of a turn; turns without a full run counted apart |
| Failed runs before the first pass | `--section verify`: branch table `failed before first pass`, "no pass yet" table |
| Blocked turn ends | `--section verify`: "blocked turn ends" (charged blocks) and "turn ends not blocked, limit reached" |
| Verify time | `--section verify`: trigger table (runs, total s, median s, verify s per turn wall s) |
| Verify time by phase | `--section verify`: phase table (runs, total s, runs with cached part), "runs without phases" |

Plus the cohorts (instrumented, older, unknown turns) and the run placement (late, unmatched, pending) as the report's header line shows them.

### D6. Pointers

One sentence in each tool skill's Telemetry section: "For host wiring, onboarding and what each metric means, see the `agent-harness-telemetry` skill." No other edit.

## Risks / Trade-offs

- [The Meaning column drifts from the contract's prose rules] → the contract is named authoritative in the file; types, presence and values are tested.
- [agent-stats output labels change in server-config] → the skill names the section and the metric, quoting labels as of 2026-12-06; the PR table maps each metric to real output.
- [Host wiring drifts from server-config] → the apply phase compares each key with server-config's files and reports it in the PR.
- [A reader takes the verify gate skill's `aborted` wording as a sent value] → the new skill follows the contract; a follow-up to align the old wording is proposed in the PR.

## Migration Plan

None. The skill is published only by a manual release; nothing runs until it is loaded.

## Open Questions

None.
