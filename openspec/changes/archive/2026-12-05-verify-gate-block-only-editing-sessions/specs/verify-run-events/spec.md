## MODIFIED Requirements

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
