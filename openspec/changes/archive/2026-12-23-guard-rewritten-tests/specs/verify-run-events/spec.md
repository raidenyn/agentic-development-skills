## ADDED Requirements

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
