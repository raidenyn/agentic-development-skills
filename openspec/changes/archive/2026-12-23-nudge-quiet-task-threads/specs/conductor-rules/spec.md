## MODIFIED Requirements

### Requirement: Settings and board preflight: invalid settings block
The block is defined in `conductor-workflow`'s "Board registration" and `board-onboarding`'s "Settings block in the board readme". The block is invalid when any of these holds:
- a key is unknown;
- a key is repeated;
- a number is not a positive integer;
- `reconcileMinutes` or `nudgeMinutes` is outside 1 to 1440;
- `boardThread` is present and is not one token without spaces;
- a `skill.` line is empty or is not a skill name ("The skill of an item run");
- `conductor` is missing;
- the fenced block is missing;
- the marker appears twice.

The parser MUST still yield `conductor` when that key appears exactly once in a block with other gaps, so that the check that the board names this server, Repair and Settle can run.

#### Scenario: Nudge delay out of range
- **WHEN** a block holds `nudgeMinutes: 1441`
- **THEN** the block is invalid, and the owner's step says to set `nudgeMinutes` to a whole number from 1 to 1440

#### Scenario: Conductor key in a block with gaps
- **WHEN** a block holds `conductor` exactly once and repeats another key
- **THEN** the parser still yields `conductor`
