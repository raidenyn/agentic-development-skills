## MODIFIED Requirements

### Requirement: The verify gate runs related tests: Markdown and skill files
A changed `skills/**` path or `.claude-plugin/marketplace.json` SHALL run `node scripts/skills.mts validate`; a changed path under `skills/<name>/` other than `skills/<name>/assets/` SHALL also run the unit test `scripts/skill-tests/<name>.test.mts` when that file exists; `AGENTS.md` and `.agents/hooked-rules/*.md` SHALL run the pointer check; other Markdown and `openspec/**` SHALL run no check.

#### Scenario: Docs-only change
- **WHEN** the changed list contains `skills/feature-rfc/SKILL.md`, or `AGENTS.md`, or only `README.md`
- **THEN** the plan contains `node scripts/skills.mts validate`, or the pointer check, or nothing, respectively, and no test

#### Scenario: A skill with a content test
- **WHEN** the changed list contains `skills/agent-harness-telemetry/references/events.md` and `scripts/skill-tests/agent-harness-telemetry.test.mts` exists
- **THEN** the plan contains `node scripts/skills.mts validate` and the unit runner with `scripts/skill-tests/agent-harness-telemetry.test.mts`
