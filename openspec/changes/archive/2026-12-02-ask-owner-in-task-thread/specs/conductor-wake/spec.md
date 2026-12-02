## MODIFIED Requirements

### Requirement: Parallel limit
The conductor SHALL count as in use every open board issue that is assigned to the agent account or has a non-empty "Run thread", whatever its Status and repository, except an issue labelled `blocked` whoever added it; an issue whose labels overflow their page stays in use. It SHALL start Ready items that pass both start guards only while in use is below `maxParallel`. Items are taken in ascending order of repository `nameWithOwner`, compared without case, then issue number. The items not started MUST stay Ready and be reported.

#### Scenario: Three Ready tasks, limit two
- **WHEN** three Ready issues pass both guards, none is in use, and `maxParallel` is 2
- **THEN** one wake starts exactly two threads, and the third issue stays Ready and is reported

#### Scenario: Two repositories
- **WHEN** `b/y#1` and `a/x#7` are Ready, and one slot is free
- **THEN** `a/x#7` is started and `b/y#1` stays Ready

#### Scenario: A waiting run frees its slot
- **WHEN** `maxParallel` is 2, two issues are assigned to the agent account with a "Run thread", one of them labelled `blocked`, and one Ready candidate passes both guards
- **THEN** in use is 1, one slot is free, and the candidate is claimed

#### Scenario: Labels overflow
- **WHEN** an issue assigned to the agent account has more labels than the board read returned
- **THEN** it counts as in use
