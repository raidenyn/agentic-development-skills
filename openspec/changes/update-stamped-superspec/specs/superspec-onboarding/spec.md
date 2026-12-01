## MODIFIED Requirements

### Requirement: Existing schema kept
When `openspec/schemas/superspec/` exists, onboard SHALL keep it unchanged and SHALL say that it kept it, with the
stamp's commit or "no stamp". It SHALL point a stamped copy to update, and SHALL say that an unstamped copy needs
migration, which comes later.

#### Scenario: Schema already present
- **WHEN** onboard runs again in the same repository
- **THEN** the schema folder is byte-identical to before and onboard reports that it kept the existing schema and
  that update brings it up to date

#### Scenario: Unstamped schema present
- **WHEN** onboard runs in a repository whose schema copy has no stamp
- **THEN** the folder is unchanged and onboard says it needs migration, which comes later
