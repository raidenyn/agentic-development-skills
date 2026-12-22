## MODIFIED Requirements

### Requirement: One event per hook run that ran the command
After each verify gate run started from a hook for the `edit`, `task` or `turn-end` trigger that started the verify command, the gate SHALL send one `harness.verify_run` record to the receiver in the telemetry settings file, as an OTLP/HTTP JSON log record posted to `<endpoint>/v1/logs`. In tiered mode the command for reporting purposes SHALL be the entire scheduled group from first command start to last finish. Discarded unstable attempts and proof lookups SHALL send nothing.

#### Scenario: Three triggers in one session
- **WHEN** a settings file names a local receiver and the gate runs the command for a ticked task, an edit and a turn end in one session
- **THEN** the receiver gets three `harness.verify_run` records with `trigger` = `task`, `edit` and `turn-end`

#### Scenario: Parallel checks
- **WHEN** a stable hook run starts two concurrent commands
- **THEN** one record reports elapsed group time, fails if either failed, and carries no command IDs, paths or output

## ADDED Requirements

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
