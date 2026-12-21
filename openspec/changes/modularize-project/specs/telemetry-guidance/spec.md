## MODIFIED Requirements

### Requirement: The telemetry skill is published under one name
The repository SHALL hold a skill `agent-harness-telemetry` in `modules/telemetry/skills/agent-harness-telemetry/`, whose folder name, frontmatter `name` and marketplace plugin `name` are identical, listed once in `.claude-plugin/marketplace.json` and once in the README Skills table. Its `description` SHALL start with "Use when" and name these triggers: setting up or checking harness telemetry in a repository or on a machine, the settings file, a missing `harness.versions` or `harness.verify_run` record, reporting verify phases, and what a harness metric means.

#### Scenario: Validation passes
- **WHEN** `node scripts/skills.mts validate` and `claude plugin validate .` run
- **THEN** both pass and `agent-harness-telemetry` appears once in the marketplace and once in the README Skills table

#### Scenario: Triggers in the description
- **WHEN** the skill's frontmatter is read
- **THEN** its `description` starts with "Use when" and names the settings file, both event names, verify phases and harness metrics

