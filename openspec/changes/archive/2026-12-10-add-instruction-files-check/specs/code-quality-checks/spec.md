## MODIFIED Requirements

### Requirement: The verify command reports its phases: phase names
The phases SHALL be: `node scripts/skills.mts validate`, the install checks, the pointer check, the instruction-file check (`node .agents/harness/instruction-files/cli.mjs lint`) and the `pnpm run check` fallback → `other`; Biome → `lint`; the type check → `typecheck`; the build and the build check → `build`; unit and integration test runs → `test`.

#### Scenario: Biome phase
- **WHEN** the command runs Biome with `VERIFY_PHASES_FILE` set
- **THEN** it appends that check's line with the phase `lint`

#### Scenario: Instruction-file check phase
- **WHEN** the command runs `node .agents/harness/instruction-files/cli.mjs lint` with `VERIFY_PHASES_FILE` set
- **THEN** it appends that check's line with the phase `other`

### Requirement: The verify gate runs related tests: Markdown and skill files
A changed `skills/**` path or `.claude-plugin/marketplace.json` SHALL run `node scripts/skills.mts validate`; a changed path under `skills/<name>/` other than `skills/<name>/assets/` SHALL also run the unit test `scripts/skill-tests/<name>.test.mts` when that file exists; `AGENTS.md` and `.agents/hooked-rules/*.md` SHALL run the pointer check; an instruction path (a file named `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md` at any depth, including under `openspec/`, or `.agents/harness.json`, or any path under `.agents/harness/instruction-files/`, `.agents/rules/` or `.claude/`) SHALL also run the instruction-file check (`node .agents/harness/instruction-files/cli.mjs lint`); other Markdown and other `openspec/**` paths SHALL run no check.

#### Scenario: Docs-only change
- **WHEN** the changed list contains `skills/feature-rfc/SKILL.md`, or `AGENTS.md`, or only `README.md`
- **THEN** the plan contains `node scripts/skills.mts validate`, or the pointer check and the instruction-file check, or nothing, respectively, and no test

#### Scenario: A skill with a content test
- **WHEN** the changed list contains `skills/agent-harness-telemetry/references/events.md` and `scripts/skill-tests/agent-harness-telemetry.test.mts` exists
- **THEN** the plan contains `node scripts/skills.mts validate` and the unit runner with `scripts/skill-tests/agent-harness-telemetry.test.mts`

#### Scenario: A nested CLAUDE.md
- **WHEN** the changed list contains only `docs/CLAUDE.md`
- **THEN** the plan contains the instruction-file check and no test

#### Scenario: A scoped rule file
- **WHEN** the changed list contains only `.agents/rules/repo-x.md`
- **THEN** the plan contains the instruction-file check and no test
