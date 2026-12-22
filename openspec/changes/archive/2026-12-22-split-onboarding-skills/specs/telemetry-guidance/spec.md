## MODIFIED Requirements

### Requirement: The telemetry skill is published under one name
The repository SHALL hold a skill `agent-harness-telemetry` in `modules/telemetry/skills/agent-harness-telemetry/`, whose folder name, frontmatter `name` and marketplace plugin `name` are identical, listed once in `.claude-plugin/marketplace.json` and once in the README Skills table. Its `description` SHALL start with "Use when" and name these triggers: wiring a machine for harness telemetry or checking it, the settings file, a missing `harness.versions` or `harness.verify_run` record, reporting verify phases, and what a harness metric means.

#### Scenario: Validation passes
- **WHEN** `node scripts/skills.mts validate` and `claude plugin validate .` run
- **THEN** both pass and `agent-harness-telemetry` appears once in the marketplace and once in the README Skills table

#### Scenario: Triggers in the description
- **WHEN** the skill's frontmatter is read
- **THEN** its `description` starts with "Use when" and names the settings file, both event names, verify phases and harness metrics

### Requirement: The skill gives the onboarding order of a repository
The `harness-setup` skill's `references/telemetry.md` SHALL give the steps to onboard a repository to telemetry in this order, naming the setup reference that does each install: install the hook runtime (`references/hook-runtime.md`), optionally the verify gate (`references/verify-gate.md`), check the settings file, optionally list `hook-runtime.buildFiles`, optionally report verify phases, and confirm that sessions arrive with versions with `agent-stats check` and `agent-stats report --section versions`. It SHALL NOT repeat the install steps those references hold. `agent-harness-telemetry` SHALL hold no onboarding steps, and its `SKILL.md` SHALL name neither `agent-harness-hook-runtime` nor `agent-harness-verify-gate`.

#### Scenario: Following the steps
- **WHEN** an agent follows the onboarding steps in a repository without the harness
- **THEN** it runs each named reference's Onboard in the stated order and ends with the two `agent-stats` commands that show the repository's sessions with versions

### Requirement: The tool skills point to the telemetry skill
The Telemetry sections of `agent-harness-hook-runtime` and `agent-harness-verify-gate` SHALL each hold one line that names `agent-harness-telemetry` for host wiring and metric definitions.

#### Scenario: Finding the guidance from a tool skill
- **WHEN** an agent reads the Telemetry section of either tool skill
- **THEN** it finds a line naming the `agent-harness-telemetry` skill
