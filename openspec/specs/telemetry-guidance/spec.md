# telemetry-guidance Specification

## Purpose

Guide an agent from one place: wire a machine's hosts and the harness to one receiver, name `harness-setup` for a repository's onboarding order, keep the event reference in step with `contracts/harness-events/contract.json` by a unit test, describe the Verify phase report, and define each harness metric with the `agent-stats` section that shows it.

## Requirements

### Requirement: The telemetry skill is published under one name
The repository SHALL hold a skill `agent-harness-telemetry` in `modules/telemetry/skills/agent-harness-telemetry/`, whose folder name, frontmatter `name` and marketplace plugin `name` are identical, listed once in `.claude-plugin/marketplace.json` and once in the README Skills table. Its `description` SHALL start with "Use when" and name these triggers: wiring a machine for harness telemetry or checking it, the settings file, a missing `harness.versions` or `harness.verify_run` record, reporting verify phases, and what a harness metric means.

#### Scenario: Validation passes
- **WHEN** `node scripts/skills.mts validate` and `claude plugin validate .` run
- **THEN** both pass and `agent-harness-telemetry` appears once in the marketplace and once in the README Skills table

#### Scenario: Triggers in the description
- **WHEN** the skill's frontmatter is read
- **THEN** its `description` starts with "Use when" and names the settings file, both event names, verify phases and harness metrics

### Requirement: The skill tells how to wire a machine
The skill SHALL tell how a machine sends host and harness records to one receiver: the Claude Code OpenTelemetry keys under `env` in the user's Claude Code settings, the OpenCode OTel plugin entry with its options, and the receiver's base URL as `endpoint` in `~/.config/agent-harness/telemetry.json`. Every key it tells a person to set SHALL exist with the same meaning in server-config `dev/.claude/settings.json` or `dev/.config/opencode/opencode.jsonc`, or be the settings file's `endpoint`. It SHALL state why the harness reads a file and not an environment variable (an OpenCode hook sees the background server's environment), the rule for a usable endpoint as `contract.json` states it, and that an OpenCode machine behind a proxy lists the receiver in `NO_PROXY`.

#### Scenario: Keys match the dev server
- **WHEN** each key the Host wiring section tells a person to set is looked up in server-config's Claude Code and OpenCode settings
- **THEN** each exists there with the same meaning, except `endpoint` of the settings file

#### Scenario: Why a file
- **WHEN** an agent asks why the receiver address is not an environment variable
- **THEN** the skill answers that OpenCode hooks see the background server's environment, so a variable set for the caller does not reach them

### Requirement: The skill gives the onboarding order of a repository
The `harness-setup` skill's `references/telemetry.md` SHALL give the steps to onboard a repository to telemetry in this order, naming the setup reference that does each install: install the hook runtime (`references/hook-runtime.md`), optionally the verify gate (`references/verify-gate.md`), check the settings file, optionally list `hook-runtime.buildFiles`, optionally report verify phases, and confirm that sessions arrive with versions with `agent-stats check` and `agent-stats report --section versions`. It SHALL NOT repeat the install steps those references hold. `agent-harness-telemetry` SHALL hold no onboarding steps, and its `SKILL.md` SHALL name neither `agent-harness-hook-runtime` nor `agent-harness-verify-gate`.

#### Scenario: Following the steps
- **WHEN** an agent follows the onboarding steps in a repository without the harness
- **THEN** it runs each named reference's Onboard in the stated order and ends with the two `agent-stats` commands that show the repository's sessions with versions

### Requirement: The skill names the events as the contract has them
The skill's event reference SHALL list all five events, `harness.versions`, `harness.verify_run`, `harness.rule`, `harness.usage` and `harness.unknown_call`, and for each every attribute with its type, its presence and its fixed values (or `free` where the contract has no fixed set), the values that are never sent, and every phase name of the Verify phase report, exactly as `contracts/harness-events/contract.json` has them. It SHALL state that `contract.json` is authoritative.

#### Scenario: In step with the contract
- **WHEN** the skill's unit test compares the event reference with `contract.json`
- **THEN** every event name, attribute, type, presence, fixed value, never-sent value and phase name agrees

#### Scenario: A field removed from the skill
- **WHEN** the comparison runs on a copy of the event reference with the `trigger` row removed
- **THEN** it reports `trigger` of `harness.verify_run` as missing and the test fails on such a difference

#### Scenario: A name the contract does not have
- **WHEN** the comparison runs on a copy of the event reference with an extra attribute row or an extra phase name
- **THEN** it reports the extra name

### Requirement: The skill describes the Verify phase report
The skill SHALL tell how a verify command writes phase lines: the `VERIFY_PHASES_FILE` variable, one JSON line per phase with `phase`, `ms`, `ok` and optional `cached`, the phase names, how an unknown name or an invalid line is handled, the `phase:ms:ok[:cached]` entry format with its limits, that `node .agents/harness/verify-gate/cli.mjs run` does not set the variable, and that the report is optional and provisional.

#### Scenario: Adding phases to a verify command
- **WHEN** an agent adds phase reporting to a repository's verify command by the skill
- **THEN** the skill gives the variable, the line format, the phase names and the limits, and says phases are optional

### Requirement: The skill defines the seven metrics
The skill SHALL define each of the seven metrics of the RFC (any existing statistic by harness version, verify runs per turn and per branch, first-run pass rate, failed runs before the first pass, blocked turn ends, verify time, verify time by phase) with what it counts and the `agent-stats` command and section that shows it. The definitions SHALL match the answers recorded in the Verify runs plan: first-run pass rate counts only full runs (`task` and `turn-end`); failed runs before the first pass are counted per branch in time order over full runs within the report window, with a branch that has no pass shown apart; a charged block counts as a blocked turn end and a reached limit is counted apart; instrumented, older and unknown turns are kept apart. The share of sessions with versions SHALL be named as `agent-stats check`.

#### Scenario: Looking up a metric
- **WHEN** an agent asks what first-run pass rate means and where to see it
- **THEN** the skill says it is the share of turns whose first `task` or `turn-end` run passed, that edit runs do not count for it, and that `agent-stats report --section verify` shows it

#### Scenario: Every metric has a section
- **WHEN** the metrics reference is read
- **THEN** each of the seven metrics names `agent-stats report --section versions` or `--section verify`, and the share of sessions with versions names `agent-stats check`

### Requirement: The tool skills point to the telemetry skill
The Telemetry sections of `agent-harness-hook-runtime` and `agent-harness-verify-gate` SHALL each hold one line that names `agent-harness-telemetry` for host wiring and metric definitions.

#### Scenario: Finding the guidance from a tool skill
- **WHEN** an agent reads the Telemetry section of either tool skill
- **THEN** it finds a line naming the `agent-harness-telemetry` skill

### Requirement: The skill defines the rule metrics
The skill's metrics reference SHALL define, apart from the seven metrics, what the `harness.rule` records show: attempts caught (`denied` at `protect` and `proof`, with `denied / (denied + passed)` as the rate for `proof`), repeated denials of one rule in one session and agent, and reach (`delivered`, and `denied` at `gate`). It SHALL say how to read them per pull request (the session's latest branch) and per harness version.

#### Scenario: Reading a pull request
- **WHEN** an agent asks which rules stepped in while a pull request was made
- **THEN** the reference says to take the records of the sessions whose latest branch is the pull request's

### Requirement: The skill states the limits of the rule metrics
The metrics reference SHALL say that a `gate` denial is no sign of a broken rule, that a delivery does not show the rule was followed, that a proof that timed out or is not registered also counts as denied, and that omissions and writes the engine does not see are not counted. It SHALL say whether `agent-stats` shows the metrics yet.

#### Scenario: Reading a gate denial
- **WHEN** an agent asks whether 20 `denied` records of a commit rule mean 20 broken commits
- **THEN** the reference says that a `gate` denial comes at the first match whatever the command holds, so they do not

#### Scenario: Receiver without the event
- **WHEN** the reference is read before `agent-stats` stores `harness.rule`
- **THEN** it says no `agent-stats` section shows these metrics yet and names the issue that adds it

### Requirement: The skill states when no record is sent
The event reference SHALL state every case in which no record is sent: each `notSent` rule of `contract.json` (among them no usable endpoint, a subagent or post-compaction session start, the send budget used up, a skipped, contended or untimed run, an aborted run, a report deadline already passed, a rule that did not act), and a run started by hand.

#### Scenario: A rule that did not act
- **WHEN** an agent asks why a command that matches no rule left no `harness.rule` record
- **THEN** the reference says a rule that did not act sends nothing

### Requirement: The skill tells how to read usage
The metrics reference SHALL say how to read `harness.usage`: sum the records, the four token attributes add up to the total, the subagent share is the records whose `agent.id` is not `main`, and a run is the sum over its sessions. It SHALL say which host reports from which source and which one gives a cost per response, that the conductor prints a roll-up when it settles a task, what is not counted, and whether `agent-stats` shows usage yet.

#### Scenario: Reading the subagent share
- **WHEN** an agent asks how much of a session its subagents used
- **THEN** the reference says to divide the tokens of the records whose `agent.id` is not `main` by those of all records of that `session.id`

#### Scenario: Missing cost
- **WHEN** an agent asks why a Claude Code record has no cost
- **THEN** the reference says that Claude Code logs its cost per session and not per response, and that the conductor's roll-up reads it

### Requirement: The skill tells how to read unknown calls
The metrics reference SHALL say that `harness.unknown_call` records are counted one per call, that `reported_by` tells whether the runtime's notice or the host told the agent, that a session that was never resumed sends none, that a call which ended without a result event can be among them, and whether `agent-stats` shows them yet.

#### Scenario: Counting recovered calls
- **WHEN** an agent asks how often a session was resumed with a call of unknown outcome
- **THEN** the reference says to count the records by `session.id`, and that a session never resumed is not among them
