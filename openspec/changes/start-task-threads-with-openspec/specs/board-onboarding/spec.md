## MODIFIED Requirements

### Requirement: Skills confirmed at account level
The report SHALL ask the owner to confirm, for every provider instance that the settings block's models name, that `project-conductor` and `task-run` are installed at account level, and `openspec-ff-change` and `openspec-apply-change` at account level or in each repository's project skills. It MUST NOT write anything for this.

#### Scenario: Two providers in the models
- **WHEN** the models name `claudeAgent` and `opencode`
- **THEN** the report asks the owner to confirm the four skills for both providers, the two OpenSpec skills at account level or in the repository
