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
