## MODIFIED Requirements

### Requirement: Environment requirements report
The runtime SHALL state one host-neutral list of environment requirements, each with a stable id and a one-line description, and each host adapter SHALL declare in its own module which requirement ids it meets and the host version it was verified on. `node .agents/harness/hook-runtime/cli.mjs capabilities` SHALL print the list and, per adapter, each requirement marked met or not met, without starting a handler worker. At `session.start` every installed handler event that needs a requirement the running adapter does not meet SHALL be added to the model context.

#### Scenario: Report lists the requirements and both adapters
- **WHEN** `capabilities` runs in an onboarded repo
- **THEN** it prints every requirement, then for `claude-code` and `opencode` each requirement as met or not met with a verified host version, and loads no handler

#### Scenario: Unmet requirement at session start
- **WHEN** a handler subscribes to `turn.end` and the running adapter does not declare `block-turn-end`
- **THEN** the `session.start` context names the handler, `block-turn-end` and `turn.end`

#### Scenario: Codex in the report
- **WHEN** `capabilities` runs in an onboarded repo
- **THEN** it also prints the `codex` adapter with its verified version, `track-background-work` as not met and every other requirement as met

### Requirement: Tool call outcome
Every `tool.after` SHALL carry `ok`, except a Codex shell call whose exit code the host's transcript does not give. On Claude Code `ok` SHALL be `true` for `PostToolUse` and `false` for `PostToolUseFailure`. On OpenCode `ok` SHALL be `true` exactly when the call's `status` is `completed` and, for a shell call, its `result.metadata.exit` is `0`. On Codex the capability `codex-hook-adapter` (Requirement: Codex call outcome) SHALL decide `ok`.

#### Scenario: Failed Bash call on Claude Code
- **WHEN** `claude.mjs` receives a `PostToolUseFailure` for `Bash`
- **THEN** handlers receive `tool.after` with `ok: false`

#### Scenario: Non-zero exit on OpenCode
- **WHEN** `execute.after` runs for `shell` with status `completed` and `result.metadata.exit: 1`
- **THEN** handlers receive `tool.after` with `ok: false`

#### Scenario: Unknown exit code on Codex
- **WHEN** `codex.mjs` receives a `PostToolUse` for `Bash` and the transcript holds no record of that call
- **THEN** handlers receive `tool.after` without `ok`

### Requirement: Harness versions record content
The record SHALL have the resource attribute `service.name` = `agent-harness` and the attributes `event.name` = `harness.versions`, `event.version` = 1, `session.id` (the root session, as the host reports it), `agent.id` = `main`, `agent.host` (`claude-code`, `opencode` or `codex`), `harness.tools` and `harness.config`. `harness.tools` SHALL be the lock's tools as `name@version`, sorted by name, comma separated. `harness.config` SHALL be the first 12 hex digits of the sha256 of `.agents/harness.json`.

#### Scenario: Two tools
- **WHEN** the lock lists `verify-gate` 0.4.0 and `hook-runtime` 0.5.0
- **THEN** `harness.tools` is `hook-runtime@0.5.0,verify-gate@0.4.0`

#### Scenario: Broken lock
- **WHEN** `.agents/harness/lock.json` is not valid JSON and a session starts
- **THEN** the record is sent without `harness.tools`

### Requirement: Usage recorded at turn end
On Claude Code and OpenCode, at every turn end of a root agent or a subagent, the runtime SHALL record the usage of the model responses the host itself recorded since that agent's last recording, whether or not a handler is installed or a telemetry receiver is set. The runtime SHALL estimate no count and no cost. On Codex it SHALL record no usage.

#### Scenario: Root turn
- **WHEN** a root turn with two model responses ends
- **THEN** the ledger holds two entries with the agent `main` and the counts the host recorded

#### Scenario: Subagent
- **WHEN** a subagent of session `S` ends its turn
- **THEN** its entries name the session `S` and the subagent's id

#### Scenario: Nothing new
- **WHEN** a turn end finds no response that is not in the ledger
- **THEN** nothing is written and no `harness.usage` record is sent

#### Scenario: Turn end on Codex
- **WHEN** a root turn ends on Codex
- **THEN** no ledger entry is written and no `harness.usage` record is sent

### Requirement: Running subagents
A `turn.end` SHALL carry `background`, the number of the ending agent's subagents still running. On Claude Code it SHALL be read from a `Stop` payload's `background_tasks`, and SHALL be 0 at a `SubagentStop`. On Codex, whose payloads name no running subagents, it SHALL always be 0. On OpenCode it SHALL come from each child's own lifecycle events, in arrival order, with the `subagent` launch result used only for a child whose lifecycle has not been seen yet, or, for a child that had gone idle, not since the root's call that continues it.

#### Scenario: Running subagents are counted
- **WHEN** a `Stop` payload lists one `background_tasks` entry of type `subagent` with status `running`
- **THEN** handlers receive `turn.end` with `background: 1`

#### Scenario: A fast child
- **WHEN** a child's `session.execution.succeeded` is processed before the launch result that reports it running
- **THEN** the child counts as idle

#### Scenario: Subagent running on Codex
- **WHEN** a `Stop` arrives on Codex while a subagent still runs
- **THEN** handlers receive `turn.end` with `background: 0`

### Requirement: Re-delivery after compaction
After a compaction, the runtime SHALL dispatch `session.start` with `afterCompact: true` before the model's next request and deliver its context. On OpenCode it SHALL record the compaction in the session's state folder on `session.compaction.ended` for a session it serves, or, while it cannot yet tell whether it serves the session, keep the mark in memory and record it once it serves the session; it SHALL dispatch and deliver once, at the next `context` hook call for that session. On Codex this SHALL hold for the root agent only, because the host runs no `SessionStart` hook after a subagent's compaction.

#### Scenario: OpenCode re-delivery
- **WHEN** `session.compaction.ended` arrives for a session and a handler returns `{context: "rule"}` for `session.start` with `afterCompact`
- **THEN** the next `context` hook call for that session has `rule` appended to `system`, and later calls do not repeat it
