## ADDED Requirements

### Requirement: Run mark: phase start time
Whenever the thread writes the whole run mark, at a start, apply or item instruction, the mark SHALL also hold `phaseStartedAt`, the current time in UTC as ISO 8601. Recording a hand-off or a question, and going on with task work, SHALL keep it.

#### Scenario: Apply instruction
- **WHEN** the apply instruction arrives and the thread rewrites the mark with phase `implement`
- **THEN** `phaseStartedAt` is the time of that write

#### Scenario: Hand-off
- **WHEN** the thread records a hand-off
- **THEN** `phaseStartedAt` is unchanged
