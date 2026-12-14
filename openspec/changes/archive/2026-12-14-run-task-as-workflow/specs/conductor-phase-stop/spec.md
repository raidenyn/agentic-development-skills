## MODIFIED Requirements

### Requirement: Run mark as the predicate reads it: reading the file
The file SHALL be read non-blocking, only as a regular file of at most 65,536 bytes that decodes as UTF-8 and parses as a JSON object. A missing file SHALL be no mark. A mark is valid when `launchKey` is a non-empty string, `phase` is `plan` or `implement`, and `handoff` is `null`, `plan-reported`, `waiting`, `pr-armed`, `item-closed`, `step-done`, `step-question`, `step-waiting` or `step-stopped`; other fields SHALL be ignored. Any other content, or a failed read, SHALL fail the turn end open with the handler's failure notice.

#### Scenario: Malformed mark
- **WHEN** the run mark is not valid JSON, or its `handoff` is `done`
- **THEN** the turn end is not blocked and the runtime shows the handler's failure notice

#### Scenario: Item run closed
- **WHEN** the run mark's `handoff` is `item-closed`
- **THEN** the mark is valid, and its other fields are read as for any hand-off

#### Scenario: Workflow step handed off
- **WHEN** the run mark's `handoff` is `step-waiting`, or any other `step-` value of the four, and its `run` field replaces `conductorThread`
- **THEN** the mark is valid, the phase counts as handed off, and the turn end is not blocked

### Requirement: Conductor-phase-open predicate: turn ends that pass
The turn end SHALL pass, and nothing SHALL be recorded, when there is no mark, when `handoff` is set, when it comes from a subagent, when background work is running, or when the run is owned elsewhere. A session for which the run is owned elsewhere SHALL take no session lock for the conductor predicate, and the finalize predicate SHALL still apply to it.

#### Scenario: Handed off
- **WHEN** `handoff` is any non-null value: `plan-reported`, `waiting`, `pr-armed`, `item-closed`, `step-done`, `step-question`, `step-waiting` or `step-stopped`
- **THEN** the turn end is not blocked and no record is written

#### Scenario: Unmarked session
- **WHEN** a session started by hand ends its turn in a worktree with no run mark
- **THEN** the turn end is not blocked and no record is written

#### Scenario: Subagent or background work
- **WHEN** the mark has `handoff: null` and the `turn.end` comes from a subagent, or has `background: 1`
- **THEN** the handler returns nothing and writes no record

#### Scenario: Nested reviewer in the run's checkout is not held
- **WHEN** the mark has `handoff: null`, the owner record matches the mark and names the task thread, and a nested `claude -p` reviewer or `opencode run` fixer session in the same checkout ends its turn
- **THEN** the handler returns no block for the conductor predicate, and no run stop record is written

#### Scenario: Finalize still applies to a non-owner
- **WHEN** the run is owned elsewhere, the session's apply flag is set, a rule lists `superspec-finalize-pending`, and a change is pending finalize
- **THEN** the turn end is blocked with the finalize part only, and no run stop record is written
