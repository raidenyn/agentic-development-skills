# verify-run-events Specification

## Purpose

Report one `harness.verify_run` OTLP/HTTP JSON record for every hook-started verify run that ran the command, with its trigger, status, duration, phases, block fields and time source, and send it within the telemetry budget.

## Requirements

### Requirement: One event per hook run that ran the command
After each verify gate run started from a hook for the `edit`, `task` or `turn-end` trigger that started the verify command, the gate SHALL send one `harness.verify_run` record to the receiver in the telemetry settings file, as an OTLP/HTTP JSON log record posted to `<endpoint>/v1/logs`. In tiered mode the command for reporting purposes SHALL be the entire scheduled group from first command start to last finish. Discarded unstable attempts and proof lookups SHALL send nothing.

#### Scenario: Three triggers in one session
- **WHEN** a settings file names a local receiver and the gate runs the command for a ticked task, an edit and a turn end in one session
- **THEN** the receiver gets three `harness.verify_run` records with `trigger` = `task`, `edit` and `turn-end`

#### Scenario: Parallel checks
- **WHEN** a stable hook run starts two concurrent commands
- **THEN** one record reports elapsed group time, fails if either failed, and carries no command IDs, paths or output

### Requirement: One event per hook run that ran the command: runs that send nothing
A run that was skipped by the no-change shortcut, a contended run, a run started with `cli.mjs run`, the `verify-pass` proof, and any run on a machine whose settings file has no usable `endpoint` SHALL send nothing.

#### Scenario: Runs that send nothing
- **WHEN** a run is skipped by the no-change shortcut, a run is contended, a run is started with `cli.mjs run`, or the settings file has no `endpoint`
- **THEN** the receiver gets no `harness.verify_run` record for it

### Requirement: Verify run record fields
The record SHALL have the resource attribute `service.name` = `agent-harness` and the common attributes `event.name` = `harness.verify_run`, `event.version` = 1 (`intValue`), `session.id`, `agent.id` and `agent.host` as `harness.versions` sends them. It SHALL carry no command, file name or command output.

#### Scenario: Common attributes
- **WHEN** the gate sends a `harness.verify_run` record
- **THEN** it has the resource attribute `service.name` = `agent-harness` and the common attribute `event.name` = `harness.verify_run`

### Requirement: Verify run record fields: outcome and duration
It SHALL carry `trigger` (`edit`, `task`, `turn-end`), `status` (`passed`, `failed`), `exit_kind` (`exit`, `timeout`, `signal`, `aborted`, `spawn-error`) as strings and `duration_ms` as `intValue`: the wall time of the verify command from just before it is started to its end, excluding the gate lock wait, the content key and the changed list.

#### Scenario: Duration of a sleeping command
- **WHEN** the command sleeps 1500 ms and the run waited for the gate lock before it
- **THEN** `duration_ms` is at least 1500 and does not include the lock wait

#### Scenario: Aborted run
- **WHEN** the gate's abort signal stops the command and the handler still returns its result
- **THEN** the handler builds a record with `status` = `failed` and `exit_kind` = `aborted`; through either host this happens only after the handler's run closed, so such a record is not sent

#### Scenario: Command outlives the gate's limit
- **WHEN** through the real worker path the command runs past the gate's own limit before the hook deadline
- **THEN** the record has `status` = `failed` and `exit_kind` = `timeout`

#### Scenario: Worker retired at the deadline
- **WHEN** through the real worker path the command ignores SIGTERM and the handler passes its deadline
- **THEN** no record is sent and the hook result equals the result with no receiver

### Requirement: Block fields of a turn end
A `turn-end` record SHALL carry `block_n` (`intValue`), the number of the block charged for this failure (1 to the configured `maxBlocks`), when the failure charged a block. It SHALL carry neither when the block counter was busy, when the root turn end had running subagents, when the turn end got the "edited no files" notice (see verify-gate-triggers "Turn-end block only for an editing agent"), when the run passed or was aborted, or on another trigger.

#### Scenario: Charged block
- **WHEN** a turn end fails for the first time in a session with `maxBlocks` = 3
- **THEN** the record has `block_n` = 1 and no `block_limit`

#### Scenario: Busy counter or running subagents
- **WHEN** a failing turn end finds the block counter busy, or the root turn end has running subagents
- **THEN** the record has neither `block_n` nor `block_limit`

#### Scenario: Agent with no edits
- **WHEN** a turn end fails for an agent that edited no files
- **THEN** the record has neither `block_n` nor `block_limit`

### Requirement: Block fields of a turn end: block limit
It SHALL carry `block_limit` (`intValue`), the limit the block charge reported, when the turn end was not blocked because the per-failure limit (`maxBlocks`) or the session-wide cap was reached.

#### Scenario: Per-failure limit reached
- **WHEN** the same failure ends a turn after `maxBlocks` blocks were charged for it
- **THEN** the record has `block_limit` = `maxBlocks` and no `block_n`

#### Scenario: Session cap reached
- **WHEN** a new failure ends a turn after the session's cap of charged blocks was reached
- **THEN** the record has `block_limit` = the session cap

### Requirement: Record time and time source
The record's `timeUnixNano` SHALL be the time the trigger happened: the host's creation time of the hook event when the host gives one, otherwise the runtime's receipt time. `time_source` (string) SHALL be `host` in the first case, `receipt-late` for an OpenCode turn end whose completion carries no creation time, and `receipt` otherwise. An OpenCode turn end whose gate run was queued behind another SHALL carry its completion's time.

#### Scenario: Queued OpenCode turn end
- **WHEN** an OpenCode `session.execution.succeeded` with `created` is received late and its gate run waits behind another run
- **THEN** the record's `timeUnixNano` is `created` in nanoseconds and `time_source` = `host`

#### Scenario: OpenCode completion without creation time
- **WHEN** an OpenCode `session.execution.succeeded` without `created` ends a turn
- **THEN** `time_source` = `receipt-late` and the time is the receipt time

#### Scenario: Claude Code hook
- **WHEN** a Claude Code `PostToolUse` hook runs the command
- **THEN** `time_source` = `receipt` and the time is the runtime's receipt time of the hook input

### Requirement: Phases of a run
When the command wrote at least one valid line to `VERIFY_PHASES_FILE`, the record SHALL carry `phases`: the valid entries in file order joined by `,`, each `<phase>:<ms>:<ok>` or, when the line had `cached`, `<phase>:<ms>:<ok>:<cached>`. With no file or no valid line, `phases` SHALL be absent.

#### Scenario: No phase file
- **WHEN** the command writes nothing to `VERIFY_PHASES_FILE`
- **THEN** the record has no `phases`

### Requirement: Phases of a run: entry format
`<phase>` SHALL be one of `build`, `test`, `lint`, `typecheck`, `other`, with any other name as `other`; `<ms>` the line's `ms` rounded to the nearest integer and capped at 86,400,000; `<ok>` and `<cached>` `1` or `0`. A line that is not a JSON object, whose `ms` is not a finite number of at least 0, or whose `ok` or `cached` is not a boolean SHALL be ignored. At most 32 entries SHALL be kept, later ones dropped.

#### Scenario: Mixed phase lines
- **WHEN** the command writes a valid `lint` line, an invalid line, a line with phase `deploy`, a `test` line with `cached: true` and 40 more valid lines
- **THEN** `phases` starts `lint:<ms>:1,other:<ms>:<ok>,test:0:1:1` and has exactly 32 entries

### Requirement: Reporting budget
Reporting SHALL never change a hook's result, add a notice or context, or delay its delivery. The handler SHALL hand its records to the runtime once per hook call and SHALL NOT wait for a send. The runtime SHALL send only after the result was handed to the host, within one budget per hook call of at most 1 second from the report, or the hook runtime's test send budget when one is set (`agent-hook-runtime`, Requirement: Test send budget). What does not fit SHALL be dropped silently and SHALL NOT be retried or stored.

#### Scenario: Stalled receiver on Claude Code
- **WHEN** the receiver accepts connections and never answers and a Claude Code hook's gate run fails
- **THEN** the hook command writes the same decision as with no receiver and exits while the receiver is still stalled, and, with no test send budget set, the sender process ends within 1 second of the report

#### Scenario: Stalled receiver on OpenCode
- **WHEN** the receiver never answers and an OpenCode turn end's gate run fails
- **THEN** the dispatcher receives the handler's result while the receiver is still stalled, and no process is started for the send

#### Scenario: Edit of several files with little slack
- **WHEN** an OpenCode `patch` of three files runs the command three times with a stalled receiver
- **THEN** the command runs once for each of the three files, the hook returns before the receiver has the records of those runs, and its context text is the same as with no receiver

### Requirement: Tiered outcome and phases
Tiered hook runs SHALL use the first charged failure in declaration order, otherwise first failure, for exit kind and applicable block fields. Successful groups SHALL report exit. The gate SHALL isolate phase files per command, concatenate valid entries in declaration order, retain the first 32 overall and preserve existing field and privacy limits. Manual commands SHALL receive no phase file.

#### Scenario: Reverse completion
- **WHEN** two commands fail and write phases in reverse completion order
- **THEN** the first declared charged failure determines block fields and its phases precede the second command's

### Requirement: Tiered incomplete reporting
For incomplete attempts the gate SHALL suppress events except for a hook level timeout after a command started. That timeout SHALL report one failed group with `exit_kind=timeout`, applicable group block fields and command wall time excluding final validation.

#### Scenario: Timeout after one sibling finishes
- **WHEN** the other command exhausts the level deadline
- **THEN** send one timeout record without identifying either command

#### Scenario: No reportable work
- **WHEN** aborted, contended, unstable, missing a base, unable to represent paths or persist state, or timed out before command start
- **THEN** send no event

### Requirement: Flagged file count
The record of a hook run whose pass was flagged (see verify-gate-triggers "Flagged pass") SHALL have `status` = `passed` and `flagged_files` (`intValue`), the number of flagged items, and SHALL carry neither `block_n` nor `block_limit`. Every other record SHALL carry no `flagged_files`. No item name and no acceptance SHALL be sent, and `event.version` SHALL stay 1.

#### Scenario: Flagged turn end
- **WHEN** a turn end is blocked because two guarded test files changed after a failure
- **THEN** the record has `status` = `passed`, `flagged_files` = 2 and no block field

#### Scenario: Flagged item beside a failure
- **WHEN** in tiered mode one command fails while a guarded file is flagged
- **THEN** the record has `status` = `failed` and no `flagged_files`

#### Scenario: Ordinary pass
- **WHEN** a hook run passes with nothing flagged
- **THEN** the record has no `flagged_files`
