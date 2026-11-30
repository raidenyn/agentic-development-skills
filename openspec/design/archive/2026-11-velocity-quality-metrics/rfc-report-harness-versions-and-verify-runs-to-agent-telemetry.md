# RFC: Report harness versions and verify runs to the agent telemetry receiver

| Field | Value |
|---|---|
| Status | Accepted |
| Author | Claude, drafted with the decider |
| Decider | Repository owner (raidenyn) |
| Review by | 2026-12-07 |
| Created / Updated | 2026-11-30 / 2026-11-30 |
| Links | Builds on the [agent harness RFC](../2026-11-agent-harness/rfc-split-agent-harness-into-node-skills.md). Receiver: `agent-stats` in [raidenyn/server-config](https://github.com/raidenyn/server-config) (`dev/.config/agent-stats/`, design in `openspec/changes/archive/2026-11-22-add-agent-telemetry-stats/`). |

Reading order: [Summary](#summary) and [What changes](#what-changes) (2 min) · add [How it works today](#how-it-works-today), [Proposal](#proposal), [Contracts](#contracts), [Milestones](#milestones), [Drawbacks and risks](#drawbacks-and-risks) (10 min) · [Decisions to approve](#decisions-to-approve) last.

## Summary

The harness tools of this repository start sending two small events to the telemetry receiver that already collects Claude Code and OpenCode usage: which harness versions a session ran with, and the result of every verify run. They are sent as the hosts send theirs, by a direct HTTP call. The existing time, token and cost statistics can then be compared across harness versions, and verify retries become a quality signal. Storage and analysis stay in `agent-stats`, in the server-config repository. Every decision is agreed.

## Problem and context

This repository ships changes meant to make agentic development faster and cheaper, and nothing shows whether they do.

- **No statistic carries a harness version.** `agent-stats` holds 1,236 turns in 369 sessions for this repository, costing $913.37 (measured with `agent-stats report --days 14`, 2026-11-30). None records the tool or skill version.
- **Verify runs are invisible.** The verify gate runs a repository's verify command on edits, ticked tasks and turn ends. The statistics show only shell time under a program name such as `pnpm`.
- **Quality has no measure.** Nothing records how often a change passes its checks the first time, or links a session to its pull request.

So money goes into harness changes whose effect is unknown, and one that speeds agents up but breaks more builds would go unnoticed.

## How it works today

Diagram 1 shows the current flow.

```mermaid
---
title: "Diagram 1. Telemetry today"
---
flowchart LR
  subgraph machine["Dev server"]
    cc["Claude Code"]
    oc["OpenCode + OTel plugin"]
    subgraph repo["Onboarded repository"]
      rt["hook runtime"]
      vg["verify gate"]
    end
    as["agent-stats receiver"]
  end
  gr["Grafana dashboard"]
  cc -- "OTLP logs and traces" --> as
  oc -- "OTLP logs and traces" --> as
  cc -- "hook calls" --> rt
  oc -- "plugin calls" --> rt
  rt -- "dispatches events" --> vg
  as -- "batch files via Alloy" --> gr
```

Legend: boxes are processes or tools; arrows show what flows.

- **Host telemetry.** Claude Code exports OpenTelemetry (OTLP) logs and traces to `agent-stats`, and OpenCode does so through `@devtheops/opencode-plugin-otel@2.1.0` (server-config `dev/.claude/settings.json`, `dev/.config/opencode/opencode.jsonc`).
- **agent-stats.** It stores no content, splits each turn into model, tool, ask, permission and idle time, and records tokens, cost, repository and branch per session. Records from an unknown source are dropped (server-config `CLAUDE.md`).
- **Hook runtime.** It gives each handler the session id and agent id (`src/shared/lib/handler.types.mts`). `.agents/harness/lock.json` holds each installed tool's version.
- **Verify gate.** For each run it knows the trigger, the status, the exit kind and, at a turn end, the block count (`src/verify-gate/handler.mts`, `src/verify-gate/lib/run.mts`). It records none of it.

Prior art, and why each is not enough:

- **Claude Code's own hook telemetry.** Its hook records (33,992 received and dropped, measured 2026-11-30) give a hook's duration, not that it was a verify run, its trigger or its result.
- **OpenCode's telemetry plugin.** It emits ten fixed event names and none for plugin work ([Appendix](#appendix)).

## Goals and non-goals

**Goals**

- Every session in an onboarded repository reports its harness versions. Baseline: 0 of 369 sessions (measured). Target: at least 95% of sessions started after milestone 1, as counted by `agent-stats check`.
- Every verify run is recorded with its trigger, result and duration, on both hosts.
- A repository gets both by installing the harness tools.
- A machine with no receiver configured behaves exactly as today.
- Counter-metric: reporting never fails or blocks a hook, and adds at most 1 second to a hook call.

**Metrics this RFC must make measurable** <a id="metrics"></a>

Each is per repository and over time. The event fields exist only to serve this list.

| Metric | Meaning | Comes from |
|---|---|---|
| Any existing statistic by harness version | Turn time and its split, tokens, cost, cache hit and tool failures, grouped by tool versions, skill release and config hash | `harness.versions` joined to agent-stats sessions |
| Verify runs per turn and per branch | How many times verification ran before a turn, or a task, was done | `harness.verify_run` |
| First-run pass rate | Share of turns whose first verify run passed | `harness.verify_run` |
| Failed runs before the first pass | How much rework a change needed before it was green | `harness.verify_run` |
| Blocked turn ends | How often a turn end was held back by a failing verify, and how often the limit was reached | `harness.verify_run` |
| Verify time | Total and typical duration of a run, by trigger, and its share of the turn | `harness.verify_run` |
| Verify time by phase | Build, test, lint and typecheck time, where a repository reports phases | `harness.verify_run`, [Verify phase report](#verify-phase-report) |

Later, with the follow-up feature: totals per pull request, first CI result, lead time and rework after merge.

The list was checked against the metrics report of 2026-11-30 ([Appendix](#appendix)): most of its metrics exist in agent-stats or are in the table above.

Two optional fields come from that check: a hash of the build files a repository lists, sent with the versions, and a `cached` flag per phase. A verify run started by hand sends no event, because without a session it joins to nothing.

**Non-goals**

- A storage, shipping or analysis service in this repository.
- A replay benchmark of frozen tasks; the trend between pull requests is the measure.
- Pull request and CI outcomes from GitHub, T3 thread lineage, and a statistics summary or comment per merged pull request. A follow-up feature, not planned here. It stays possible because every harness event carries the session id and agent-stats records each session's branch.
- Correct counts for a session that changes branch midway.
- Keeping harness events through a receiver outage.

## What changes

| Component | Today | Proposed | Change | Decision / milestone |
|---|---|---|---|---|
| Hook runtime | Sends nothing | Sends one `harness.versions` event per session | CHANGED | [Harness event](#harness-event), [Versions on sessions](#milestones) |
| Verify gate | Sends nothing | Sends one `harness.verify_run` event per run | CHANGED | [Harness event](#harness-event), [Verify runs](#milestones) |
| Verify command of this repository | Reports only an exit code | Also reports its phases | CHANGED | [Phase report](#verify-phase-report), [Verify runs](#milestones) |
| agent-stats receiver, report and dashboard (server-config) | Drops harness records | Joins both events to sessions; shows statistics by harness version, verify runs per turn and first-run pass rate | CHANGED | [Versions on sessions](#milestones), [Verify runs](#milestones) |
| Telemetry guidance skill | None | Explains host wiring, the settings file, the events and the metric definitions | NEW | [Guidance](#milestones) |
| Host telemetry wiring | Set once per machine | Same | UNCHANGED | |
| Tool install | Copies the tools into the repository | Also creates the user-level settings file when it is missing | CHANGED | [Settings file](#settings-file), [Versions on sessions](#milestones) |
| Skill release step | Published skills carry no release number | Writes the release into each published skill's `metadata` | CHANGED | [Versions on sessions](#milestones) |

```mermaid
---
title: "Diagram 2. Telemetry after this RFC"
---
flowchart LR
  subgraph machine["Dev server"]
    cc["Claude Code"]
    oc["OpenCode + OTel plugin"]
    subgraph repo["Onboarded repository"]
      rt["hook runtime"]
      vg["verify gate"]
    end
    as["agent-stats receiver"]
  end
  gr["Grafana dashboard"]
  cc -- "OTLP logs and traces" --> as
  oc -- "OTLP logs and traces" --> as
  cc -- "hook calls" --> rt
  oc -- "plugin calls" --> rt
  rt -- "dispatches events" --> vg
  rt -- "harness.versions" --> as
  vg -- "harness.verify_run" --> as
  as -- "batch files via Alloy" --> gr
  classDef changed stroke-width:3px,stroke-dasharray: 5 5
  class rt,vg,as changed
  linkStyle 5,6 stroke-width:3px
```

Legend: dashed boxes are new or changed components; thick arrows are new flows.

## Proposal

The harness reports only what no host can know, and sends it the way the hosts do.

**Two events.** At `session.start` the hook runtime sends `harness.versions`: the installed tool versions from `lock.json`, the release of the installed skill set, and a hash of `.agents/harness.json`. After each verify run that actually ran, the gate sends `harness.verify_run`: trigger, status, exit kind, total duration and block count. A skipped or contended run sends nothing. Both carry the session id, by which the receiver joins them to its turns. Neither carries a command, a file name or output.

**Transport.** The tool posts one OTLP/HTTP JSON log record to `<endpoint>/v1/logs`, waits at most 1 second and ignores every failure. agent-stats receives everything this way today. An event sent during a receiver outage is lost, together with the hosts' own data for that time, which the decider prefers to keeping half the data.

**Settings.** One user-level file, `~/.config/agent-harness/telemetry.json`, holds the receiver's address. Tool install creates it, without an address, when it is missing; without an address nothing is sent. It is a file because on OpenCode a hook sees the background server's environment, not the caller's ([Appendix](#appendix)).

**Skill release.** On OpenCode the installed skills carry no release number ([Appendix](#appendix)), so the release step writes it into each published skill's `metadata`.

**Build system.** The gate times the verify command, one argument list in `.agents/harness.json`, as one unit, so every repository gets verify timing without work. A repository may also report phases ([Verify phase report](#verify-phase-report)); this repository's `scripts/verify.mts` is the first user. Phases may overlap, so the total duration is recorded separately, which allows a later list of parallel verify commands.

## Contracts

### Harness event

- **What it is:** an event, as an OTLP log record.
- **Shape:**

  ```
  resource:   service.name = "agent-harness"
  all events: event.name, event.version = 1, session.id (root session, as the host reports it),
              agent.id ("main" or the subagent id), agent.host (claude-code | opencode)
  harness.versions:   harness.tools ("hook-runtime@0.4.1,verify-gate@0.3.1"),
                      harness.skills (release of the skill set, absent when unknown),
                      harness.config (first 12 hex digits of the sha256 of .agents/harness.json),
                      build.config (optional hash of the build files the repository lists)
  harness.verify_run: trigger (edit | task | turn-end), status (passed | failed),
                      exit_kind, duration_ms (wall time of the whole run), block_n and block_limit
                      (turn end only), phases (optional)
  ```

  Every value is a version, a number, a hash or a name from a fixed set.
- **Produced by:** Versions on sessions. **Consumed by:** Verify runs, Guidance.
- **Compatibility:** additive only. A new field or event name needs no version change; a changed meaning raises `event.version`.
- **Stability:** provisional. Field names may change while milestones land, as long as every metric in [Metrics](#metrics) stays computable. They are frozen by a decision record after Verify runs, when the decider has seen the metrics in the report.
- **Needs your call:** no. The decider approves the [metric list](#metrics), not the field names. Each field, with its values and its source in the code, is in the [field reference](#field-reference).

### Settings file

- **What it is:** configuration.
- **Shape:** `~/.config/agent-harness/telemetry.json` holds `{"endpoint": <base URL of an OTLP/HTTP receiver, or absent>}`. A missing file, a missing address or an unreadable file means no sending.
- **Produced by:** Versions on sessions. **Consumed by:** Verify runs, Guidance.
- **Compatibility:** additive only.
- **Stability:** frozen.

### Verify phase report

- **What it is:** an interface between the verify gate and a repository's verify command.
- **Shape:** the gate sets `VERIFY_PHASES_FILE`. The command may append one JSON line per phase: `{"phase": "build" | "test" | "lint" | "typecheck" | "other", "ms": <number>, "ok": <boolean>, "cached"?: <boolean>}`. Phases may run at the same time. A missing file, or an invalid line, is ignored.
- **Produced by:** Verify runs. **Consumed by:** Guidance.
- **Compatibility:** additive only; unknown phase names count as `other`.
- **Stability:** provisional until this repository's verify command has used it for one week.

### Left to implementation

- Where the shared sending code lives, and how each tool's version is bumped.
- How the receiver stores and displays the events.
- How the two PRs of Versions on sessions are cut.
- Whether guidance is one skill or two.

## Alternatives

| Criterion | Proposed: two events for the existing receiver | Recorder and importers in this repository | Do nothing |
|---|---|---|---|
| Statistics by harness version | Yes | Yes | No |
| Work in this repository (estimated) | About 4 PRs | 15 to 25 PRs | 0 |
| Duplicates existing service | No | Yes, most of agent-stats | No |

The deciding trade-off is duplication: a recorder here would rebuild time splitting, token accounting and repository naming that already run on real data, and it could not see model requests.

### Abandoned ideas

- **A collector with a local warehouse:** agent-stats fills that role.
- **Commit trailers naming the session:** the branch join gives the same link.
- **Moving agent-stats here:** it is Python, which this repository just dropped.
- **Replay benchmark:** rejected by the decider.
- **A local event file with a shipper, or a retry file in the tools:** they keep harness events through an outage in which the hosts' data is lost anyway ([Appendix](#appendix)).
- **An endpoint variable:** it does not reach OpenCode hooks.

## Drawbacks and risks

- **Lost events.** When the receiver is down or slow, the event is dropped after 1 second. agent-stats records its uptime, so the gap is visible; it had none from 2026-11-20 to 2026-11-30 (measured).
- **Two repositories.** A milestone shows its outcome only when both sides have landed.
- **Frozen names.** Hard to reverse once the decision record freezes them: old and new data are compared by these field names.

## Cross-cutting concerns

- **Security and privacy:** events hold no content, and the address is never committed.
- **Failure behavior:** every send failure is silent and never changes a hook's result.
- **Observability:** `agent-stats check` shows the share of sessions with versions.
- **Migration and rollback:** nothing to migrate; removing the address stops reporting.
- **Cost:** about 4 PRs here and 2 changes in server-config (estimated); one request of about 800 bytes per session and per verify run (measured).

## Milestones

| Milestone | Outcome (what works when done) | Produces | Consumes | Depends on | Size |
|---|---|---|---|---|---|
| Versions on sessions | A session here, on each host, appears in `agent-stats report` under its tool versions and skill release | Harness event, Settings file | | | 2 PRs here, 1 change in server-config |
| Verify runs | The report shows verify runs per turn, first-run pass rate and time per trigger and phase | Verify phase report | Harness event, Settings file | Versions on sessions | 1 PR here, 1 change in server-config |
| Guidance | A second repository is onboarded by following the skill, and its sessions appear with versions | | Harness event, Settings file, Verify phase report | Verify runs | 1 PR here |

The milestones run in order and are deliberately smaller than the usual 3 to 6 PRs, as the decider asked. The riskiest assumptions were checked before review ([Appendix](#appendix)).

## Decisions to approve

| Decision | In one sentence | Needs your call? | Status | Reason (once agreed) | Argued in |
|---|---|---|---|---|---|
| Metrics to measure | The seven metrics the events must make measurable | yes | agreed | "yes"; no rationale given | [Metrics](#metrics) |
| Additions from the report | Optional build configuration hash and cached flag; no manual-run event | yes | agreed | "yes"; no rationale given | [Metrics](#metrics) |
| Harness event | Two OTLP log events; fields provisional, frozen later by a decision record | routine (follows from Metrics to measure) | agreed | The decider settles metrics, not field names | [Harness event](#harness-event) |
| Transport | Direct post with a 1 second limit, failures ignored | yes | agreed | "It's better to lose the entire stats for a time window rather than have only half of it." | [Proposal](#proposal) |
| Settings file | `~/.config/agent-harness/telemetry.json` with the receiver's address, created by tool install | yes | agreed | "File is fine", created at onboarding | [Settings file](#settings-file) |
| Release stamp | The release step writes the release into each published skill | yes | agreed | "Good to have" | [Proposal](#proposal) |
| Versions content | Tool versions, skill set release, config hash | yes | agreed | "OK"; no rationale given | [Proposal](#proposal) |
| Phase report | Optional phases from the verify command; total time recorded separately | yes | agreed | "OK." | [Verify phase report](#verify-phase-report) |
| Receiver | Extend agent-stats; no second service | routine (review log) | agreed | "It does the job and we don't need to duplicate the service." | [Alternatives](#alternatives) |
| Split of work | Two emitters here; the rest in server-config | routine (review log) | agreed | The decider accepted the split. | [What changes](#what-changes) |
| No replay benchmark | The pull request trend is the measure | routine (review log) | agreed | "PR to PR trend should be good enough." | [Non-goals](#goals-and-non-goals) |
| Latest branch per session | A session counts on its last branch | routine (review log) | agreed | "It almost never happens." | [Non-goals](#goals-and-non-goals) |
| PR outcomes as a follow-up | GitHub and T3 importers and the per-PR summary are not planned here | routine (review log) | agreed | "Treat it as follow up feature." | [Non-goals](#goals-and-non-goals) |

## Open questions

| Question (short name) | Needs your call? | Blocks the decision? | Owner | Needed by | How it is checked |
|---|---|---|---|---|---|
| None open | | | | | The three points checked before review are in the [Appendix](#appendix) |

## Decision outcome

**Accepted** on 2026-11-30 by the repository owner (raidenyn), without conditions. Results: the companion changes in server-config are specified there. The field names of [Harness event](#harness-event) are frozen later by a decision record in this folder, after the Verify runs milestone. Follow-up feature, not part of this RFC: pull request and CI outcomes with a per-PR summary.

## Review log

- **2026-11-30, direction.** The decider asked for velocity and quality statistics mapped to skill and tool versions, per repository, with collection in this repository. First outline: a hook-native recorder here. The decider asked which direction is cheaper; host telemetry was. The decider then pointed to the running `agent-stats` service. Decided: extend agent-stats and keep only two emitters here, because the service already does the job.
- **2026-11-30, scope.** Decided by the decider: importers live in agent-stats; no replay benchmark; the two-branch session case is ignored; a statistics comment per merged pull request is a follow-up that this design must not block. Asked to double-check OpenCode hook reporting: confirmed absent ([Appendix](#appendix)).
- **2026-11-30, checks.** The decider asked to verify the three unverified points before review. Results are in the [Appendix](#appendix). Changed: **Endpoint setting** now recommends a user-level file instead of an environment variable, because OpenCode hooks do not see the caller's environment. The open questions Hook environment, Session id match and Subagent sessions on OpenCode are answered and removed; Skill release on OpenCode became the question **Release stamp in published skills** and a risk. The decider confirmed the diagrams render.
- **2026-11-30, inline comments.** The decider agreed **Versions content** and **Phase report**. **Transport** changed from a direct post to a local event file, written on every machine, because no statistic may be lost; this added the contract **Event file** and `event.id`. **Endpoint setting** was renamed **Settings file**: it is created by tool install and holds no endpoint. I read "use the file instead of endpoints" as "tools write the file and know no endpoint"; to be confirmed. Asked for existing shippers instead of a custom one: four are compared in the Proposal, and **Shipper for the dev server** is a new decision. Asked how the verify command is defined: one argument list in `.agents/harness.json`. A list of commands run in parallel is noted as a later change, and `duration_ms` is defined as the run's wall time so that it stays correct then.
- **2026-11-30, transport reverted.** The decider asked how agent-stats receives data today and wanted one way for the repository tools and server-config. It receives everything by direct HTTP calls. Decided: **Transport** is a direct post again, because during an outage the hosts' data is lost anyway and a complete gap is better than half the data. Removed: the contract Event file, `event.id`, the decision Shipper for the dev server. **Settings file** holds the receiver's address again. The decider asked to check the event fields before designing further: both events were built from real data and posted ([Appendix](#appendix)). **Release stamp** agreed as good to have and added to the first milestone.
- **2026-11-30, milestones.** The decider made **PR outcomes** a follow-up feature: its milestone, the importers row and the PR join paragraph were removed, and it is a non-goal. Asked whether the milestones fit in fewer PRs: Versions on sessions is now 2 PRs, Verify runs 1 and Guidance 1.
- **2026-11-30, metrics instead of fields.** Asked to approve the event field list, the decider answered that the RFC should settle the metrics it must eventually measure, not the fields. Added the metric list under Goals and the decision **Metrics to measure**. **Harness event** is now routine and provisional; its fields are frozen by a decision record after Verify runs.
- **2026-11-30, cross-check.** The decider asked to check the metric list against the metrics report and to list the field names for the implementation sessions. Added: the cross-check table and the field reference in the Appendix, the decision **Additions from the report**, and `block_limit`, which the metric Blocked turn ends needs. Found: `runGate` does not measure a run's duration today.
- **2026-11-30, acceptance.** The decider agreed the metric list and my recommendation on the additions (build configuration hash and cached flag in, manual-run event out), asked for the body to be cut to the word cap, and accepted the RFC. The folder was archived.

## Appendix

**Inline spike: does host telemetry already report hook or verify work?** Read-only, on the dev server, 2026-11-30.

- Tested: the record names in agent-stats' `shapes` table, and the event names in the installed `@devtheops/opencode-plugin-otel@2.1.0` (`dist/index.js`).
- Claude Code: `hook_execution_start` (33,997) and `hook_execution_complete` (33,992) arrive and are dropped.
- OpenCode: the plugin emits `api_request`, `api_error`, `commit`, `session.created`, `session.error`, `session.idle`, `subtask_invoked`, `tool_decision`, `tool_result` and `user_prompt`. None concerns plugin or hook work.
- Not tested: other OpenCode plugins, and OpenCode's native OTLP export.

**Inline spike: can a hook report, and will its events join?** Dev server, 2026-11-30. A scratch repository with the hook runtime 0.4.1 and the verify gate 0.3.1, whose verify command wrote down its environment; one session per host (OpenCode 2.4.3 with `ollama-cloud/deepseek-v4.1-flash:1017`, Claude Code 2.1.332 with Haiku).

- **Receiver reachable from a hook:** yes on both hosts (`/healthz` answered 200 from inside the verify command).
- **Environment on Claude Code:** a variable from the settings `env` block and a variable of the calling process both reached the hook. No `OTEL_*` variable did (count 0).
- **Environment on OpenCode:** neither variable set on the `opencode run` command reached the hook. The run was served by the background server (`opencode serve --service`), and the hook saw that server's environment. Three OpenCode servers run on this machine.
- **Session id match:** all 46 session ids in this repository's harness state (`<git dir>/agent-harness/*/sessions/`), from both hosts, match a session in agent-stats by its hash (sha256, first 24 hex digits).
- **Subagents on OpenCode:** all 28 subagent ids in that state match a session in agent-stats.
- **Skill release:** on Claude Code it is in `~/.claude/plugins/installed_plugins.json` (0.8.0 for all nine skills). On OpenCode the skills are cached under `~/.cache/opencode/skills/<sha1 of the source URL>/` with no release number; only the published `index.json` has it.
- Not tested: an OpenCode session started by T3, and sending an actual event, which no tool does yet.

### Field reference

For the implementation sessions. Names are provisional (see [Harness event](#harness-event)). The record is an OTLP log record posted to `<endpoint>/v1/logs`; the resource attribute `service.name` is `agent-harness`, and the fields below are log record attributes.

| Field | Events | Values | Source in the code | Serves metric |
|---|---|---|---|---|
| `event.name` | both | `harness.versions`, `harness.verify_run` | fixed | all |
| `event.version` | both | `1` | fixed | all |
| `session.id` | both | root session id as the host reports it | `HandlerContext.sessionId`, `src/shared/lib/handler.types.mts` | the join to agent-stats sessions |
| `agent.id` | both | `main` or the subagent id | `HandlerContext.agentId` | split of main agent and subagents |
| `agent.host` | both | `claude-code`, `opencode` | `HandlerContext.host` | per host |
| `harness.tools` | versions | `name@version`, comma separated, sorted by name | `.agents/harness/lock.json` (`LockFile`, `src/shared/lib/lock.types.mts`) | by harness version |
| `harness.skills` | versions | release of the skill set; absent when unknown | Claude Code: `~/.claude/plugins/installed_plugins.json`. OpenCode: the `metadata` release stamp of the cached skills, added in Versions on sessions | by harness version |
| `harness.config` | versions | first 12 hex digits of the sha256 of `.agents/harness.json` | file content | by harness version |
| `trigger` | verify_run | `edit`, `task`, `turn-end` | the `trigger` passed to `runGate`, `src/verify-gate/handler.mts` | verify time by trigger |
| `status` | verify_run | `passed`, `failed` (`skipped` and `contended` send nothing) | `runGate` result, `src/verify-gate/lib/gate.mts` | pass rate, failed runs before the first pass |
| `exit_kind` | verify_run | `exit`, `timeout`, `signal`, `aborted`, `spawn-error` | `RunResult.exitKind`, `src/verify-gate/lib/run.mts` | tells a timeout from a real failure |
| `duration_ms` | verify_run | wall time of the whole run | not measured in `runGate` today; only `cli.mts` times a run. To be added | verify time |
| `block_n` | verify_run | number of this block for the failure; turn end only | `chargeBlock` result `n`, `src/verify-gate/lib/gate.mts` | blocked turn ends |
| `block_limit` | verify_run | present when the block limit was reached | `chargeBlock` result `limit` | blocked turn ends |
| `phases` | verify_run | compact list of `phase:ms:ok` from the phase file | [Verify phase report](#verify-phase-report) | verify time by phase |

Agreed additions: `build.config` on `harness.versions` (hash of the build files a repository lists in `.agents/harness.json`; absent when it lists none) and an optional `cached` flag per phase, carried in `phases`.

### Cross-check against the metrics report

Report: `comprehensive-report-2026-11-30.md`, sections 3.1 to 3.3. "Existing" was checked in agent-stats' source and report output on 2026-11-30.

| Report metric | Status |
|---|---|
| 1. Tool time by tool, shell time by command | Existing in agent-stats |
| 2. Model time, time to first token, reasoning tokens | Existing |
| 3. Local build time | Existing as shell time by program for ad hoc builds; in this RFC for builds inside verify (phases). Cold or warm: the `cached` flag. Builds run by hand: not covered |
| 4. Test and verification time, cycles per task, first-run pass rate | In this RFC |
| 5. Waiting for the user: permission wait, idle and away | Existing |
| 6. Round trip per model request, requests per task | Existing |
| 7. Tokens per request and session, cache-hit ratio, cost | Existing. Cost per merged pull request and tokens per unit of change: follow-up |
| 8. Lead time to merge | Follow-up |
| 9. Commit to CI feedback time | Follow-up |
| 10. Review feedback time, as time from agent done to merge | Follow-up |
| Harness fingerprint | In this RFC |
| Build configuration fingerprint | In this RFC, optional |
| First-pass CI rate, 14-day rework rate | Follow-up |
| Local verification retries | In this RFC |
| Human interventions per task: prompts, rejected and interrupted tool calls | Existing per session and branch; per pull request is follow-up |
| Build cache-hit ratio | In this RFC, as the `cached` flag |
| Usage-limit pauses, from T3 | Not covered and not planned; agent-stats records API errors only |
| Replay benchmark | Rejected by the decider |

**Inline spike: do the event fields exist, and does the receiver take them?** Dev server, 2026-11-30. Both events were built from this repository's real data and posted to `http://agent-stats:4318/v1/logs`.

- Every field was available: `harness.tools` = `hook-runtime@0.4.1,hooked-rules@0.4.1,verify-gate@0.3.1`, `harness.skills` = `0.8.0`, the config hash, the session id, and the verify run's trigger, status, exit kind and duration.
- The receiver answered 200 in 36 ms and dropped both records as an unknown source; its `unknown_source` counter went from 3 to 5. Two events were 1,577 bytes.
- Receiver uptime: 14,311 minutes recorded in the 14,310 minutes from 2026-11-20 17:07 to 2026-11-30 15:37 (UTC).

**Shipper research, for the abandoned event file.** Documentation only, 2026-11-30; no shipper was run.

| Option | Reads the format | Remembers its position | Fit for the dev server |
|---|---|---|---|
| OpenTelemetry Collector (contrib): `otlp_json_file` receiver, `otlphttp` exporter | Yes, natively | Yes, with a storage extension | One new small container; the receiver is marked alpha |
| Vector: `file` source, `http` sink posting each line unchanged | As plain lines, which is enough here | Yes, checkpoints and acknowledgements | One new container; the exact sink settings are untested |
| Grafana Alloy, already on the host: `otelcol.receiver.filelog`, `otelcol.exporter.otlphttp` | As plain lines; the receiver must unwrap the line | Yes, with `otelcol.storage.file` | No new service, but a public-preview component in host monitoring, which server-config rules out |
| Fluent Bit: `tail` input, `opentelemetry` output | As plain lines; the receiver must unwrap the line | Yes, an offset database | One new container |

- The OpenTelemetry [file exporter specification](https://opentelemetry.io/docs/specs/otel/protocol/file-exporter/) defines OTLP JSON Lines files, one signal type per file; its status is Development.
- The Collector's [`otlp_json_file` receiver](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/receiver/otlpjsonfilereceiver) reads that format, is alpha for logs, and has a `storage` setting for file offsets. Its README also says an updated file is "read in its entirety again", which conflicts with offsets.
- Grafana Alloy documents [`otelcol.receiver.filelog`](https://grafana.com/docs/alloy/latest/reference/components/otelcol/otelcol.receiver.filelog/) (public preview) and `otelcol.exporter.otlphttp`, but no OTLP JSON file receiver.
- Vector's `file` source has checkpoints and acknowledgements, and it has `http` and `opentelemetry` sinks (component reference in `vectordotdev/vector`). Posting a line unchanged was not tried.
- Fluent Bit documents a [`opentelemetry` output](https://docs.fluentbit.io/manual/data-pipeline/outputs/opentelemetry) for OTLP over HTTP.

**Not verified:** the upstream claims of the metrics report (issue numbers, T3 source links). None of them is used by this design.

The decider confirmed that the Mermaid diagrams render (2026-11-30).
