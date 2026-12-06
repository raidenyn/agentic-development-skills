## ADDED Requirements

### Requirement: Attempt printed as a whole number
The item facts of Repair, the Switch facts, the Claim read-back, the Restart facts and the launch key SHALL print the board's "Attempt" as a whole number, even when GitHub returns it as `1.0`. An unset "Attempt" MUST print as before: empty in the facts, `null` in the Claim read-back, and 1 in the launch key.

#### Scenario: Claim read-back after write 3
- **WHEN** claim write 3 set "Attempt" to 1 and the read-back returns the field as `1.0`
- **THEN** the read-back prints `attempt=1`, and write 3 passes

#### Scenario: Launch key from the item facts
- **WHEN** an item's "Attempt" is returned as `1.0`
- **THEN** the facts print `attempt=1` and `launch-key=<repo>#<issue> attempt 1`, never `attempt 1.0`

#### Scenario: Apply message launch key
- **WHEN** an item's "Attempt" is returned as `1.0` and Switch sends the apply message
- **THEN** its `Launch key:` line ends `attempt 1`

#### Scenario: Restart read-back after write 6
- **WHEN** restart write 6 set "Attempt" to 2 and the read-back returns the field as `2.0`
- **THEN** the Claim read-back prints `attempt=2`, and write 6 passes

#### Scenario: Restart facts
- **WHEN** the restart reads an item whose "Attempt" is returned as `2.0`
- **THEN** the Restart facts print `attempt=2`

#### Scenario: Unset Attempt
- **WHEN** an item has no "Attempt"
- **THEN** the facts print `attempt=` and the launch key ends `attempt 1`

#### Scenario: Release write 3 clears Attempt
- **WHEN** Release write 3 cleared "Attempt"
- **THEN** the Claim read-back prints `attempt=null`, and write 3 passes
