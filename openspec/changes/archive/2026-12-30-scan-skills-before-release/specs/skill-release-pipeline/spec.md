## MODIFIED Requirements

### Requirement: Tag only after validation and catalog build
The release SHALL validate the skills, scan the built skills for security risks (capability `repo-script-tooling`, Requirement: Scan of the built skills) and build the Pages catalogs successfully **before** the tag is pushed. A failure in any of them SHALL stop the release with no tag created.

#### Scenario: Invalid skill
- **WHEN** `node scripts/skills.mts validate` fails during a release run
- **THEN** the run fails and no tag is pushed

#### Scenario: The scan finds an error
- **WHEN** `node scripts/skills.mts scan` fails during a release run
- **THEN** the run fails and no tag is pushed

#### Scenario: Catalog build fails
- **WHEN** `build-pages` fails during the prepare step
- **THEN** the run fails and no tag is pushed
