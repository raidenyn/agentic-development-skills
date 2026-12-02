## ADDED Requirements

### Requirement: Phase file handover
Every run the handler starts SHALL set `VERIFY_PHASES_FILE` to a file in the gate's state folder that is empty when the command starts, and SHALL read it after the command ends while still holding the gate lock. `cli.mjs run` SHALL NOT set `VERIFY_PHASES_FILE` and SHALL unset an inherited value. When the file cannot be created, the run SHALL go on without the variable. The command's exit code, output, the gate's result, messages, blocks and pass record SHALL NOT depend on the file's content.

#### Scenario: Empty at each run
- **WHEN** one run's command writes three phase lines and the next run's command writes none
- **THEN** the second run reads no phase lines

#### Scenario: Manual run
- **WHEN** `cli.mjs run` runs the command with `VERIFY_PHASES_FILE` set in its environment
- **THEN** the command sees no `VERIFY_PHASES_FILE`
