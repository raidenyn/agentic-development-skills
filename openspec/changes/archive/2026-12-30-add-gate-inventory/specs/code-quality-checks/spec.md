## MODIFIED Requirements

### Requirement: The verify gate runs related tests: Markdown and skill files
A changed Markdown file that `pnpm run lint` covers SHALL run Biome on that file; a changed `modules/*/skills/**` path or `.claude-plugin/marketplace.json` SHALL run `node scripts/skills.mts validate`; a changed path under `modules/<module>/skills/<name>/` SHALL also run the unit test `modules/<module>/tests/unit/<name>.test.mts` when that file exists; `AGENTS.md` and `.agents/hooked-rules/*.md` SHALL run the pointer check; an instruction path (a file named `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md` at any depth, including under `openspec/` and `modules/`, or `.agents/harness.json`, or any path under `.agents/harness/instruction-files/`, `.agents/rules/` or `.claude/`) SHALL also run the instruction-file check (`node .agents/harness/instruction-files/cli.mjs lint`); a path under `modules/` and any path under `openspec/specs/` or an active change's `specs/` folder SHALL also run the boundary check (Requirement: The verify gate runs the boundary check); `tests/gate-inventory.md` and the paths it lists gates from SHALL also run the inventory's unit test (capability `gate-inventory`, Requirement: The verify command selects the inventory check); other Markdown and other `openspec/**` paths SHALL run no further check.

#### Scenario: Docs-only change
- **WHEN** the changed list contains `modules/planning/skills/feature-rfc/SKILL.md`, or `AGENTS.md`, or only `README.md`
- **THEN** the plan contains `node scripts/skills.mts validate`, Biome on that file and `node scripts/modules.mts check`, or the pointer check and the instruction-file check, or Biome on that file alone, respectively, and no test

#### Scenario: A skill with a content test
- **WHEN** the changed list contains `modules/telemetry/skills/agent-harness-telemetry/references/events.md` and `modules/telemetry/tests/unit/agent-harness-telemetry.test.mts` exists
- **THEN** the plan contains `node scripts/skills.mts validate`, Biome on that file, `node scripts/modules.mts check` and the unit runner with `modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`

#### Scenario: A nested CLAUDE.md
- **WHEN** the changed list contains only `docs/CLAUDE.md`
- **THEN** the plan contains the instruction-file check and no test

#### Scenario: A scoped rule file
- **WHEN** the changed list contains only `.agents/rules/repo-x.md`
- **THEN** the plan contains the instruction-file check and no test

#### Scenario: The gate inventory
- **WHEN** a turn end's changed list contains only `tests/gate-inventory.md`
- **THEN** the plan contains Biome on that file and the unit runner with `scripts/gate-inventory.test.mts`
