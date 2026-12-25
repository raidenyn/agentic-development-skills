## ADDED Requirements

### Requirement: Tasks leave the accepted RFC unchanged
The planning skills SHALL write no task that edits an accepted RFC, also when an older RFC still has an "Amendments" section. A measured result, a checked assumption or a clarification SHALL be reported in the task's pull request, and SHALL get a decision record beside the RFC when it will outlive the change. A task whose merge must wait for the person's approval SHALL say so in an acceptance criterion that names what is approved, and only when the person asked for that approval.

#### Scenario: Older RFC with an Amendments section
- **WHEN** a breakdown writes a task that measures something an RFC with an "Amendments" section left open
- **THEN** the task has the result reported in its pull request, or written as a decision record, and no criterion asks for an entry in the RFC

#### Scenario: No approval asked for
- **WHEN** the person asked for no approval of a task's result
- **THEN** the task names none, and its pull request merges by the repository's own rules
