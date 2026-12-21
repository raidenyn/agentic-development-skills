## MODIFIED Requirements

### Requirement: Stop predicates switched on by config
The `hooked-rules` section of `.agents/harness.json` SHALL accept the key `stops`, a list of predicate names, and the key `rules`, which `hooked-rules-delivery` defines (Requirement: Shipped rules). The known predicates SHALL be `conductor-phase-open` and `superspec-finalize-pending`. An unknown key, an unknown predicate, a duplicate entry or a value that is not a list of strings SHALL be an error for `install`, `update` and `check`.

#### Scenario: Switched on
- **WHEN** `.agents/harness.json` has `"hooked-rules": {"stops": ["superspec-finalize-pending"]}` and `check` runs
- **THEN** `check` passes the config section

#### Scenario: Both switched on
- **WHEN** the section is `{"stops": ["conductor-phase-open", "superspec-finalize-pending"]}` and `check` runs
- **THEN** `check` passes the config section

#### Scenario: Unknown predicate
- **WHEN** the section is `{"stops": ["finalize-later"]}` and `check` runs
- **THEN** it exits non-zero naming `finalize-later` and the known predicates

#### Scenario: Invalid config at runtime
- **WHEN** the section is `{"stops": "superspec-finalize-pending"}` and a session starts
- **THEN** the session-start report names the `.agents/harness.json` error, and no turn end blocks

#### Scenario: Stops next to shipped rules
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"], "rules": ["superspec-finalize"]}` and `check` runs
- **THEN** `check` passes the config section
