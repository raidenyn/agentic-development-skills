## ADDED Requirements

### Requirement: Instruction-file tool published and onboarded
The repository SHALL publish the skill `agent-harness-instruction-files` with its tool under `skills/agent-harness-instruction-files/assets/instruction-files/`, built from `src/instruction-files/` and listed in `src/build.json`, with a marketplace entry, a README row and its files in the Pages catalog. This repository SHALL have the tool installed from its own skill, with the section `instruction-files` setting `root.cap` to 60 and `claudeMd` to `import`; `pnpm run harness:update` SHALL update it; `test:tools` SHALL run its tests on Node 24.0.0; the validate workflow SHALL run its `check` and its `lint`; and the verify command SHALL include its `check` and `lint` in its full lists (`fullUnits()` and `FULL_CHECKS`), select `check` when `.agents/harness.json` or `.agents/harness/**` changes, and select `lint` in both modes when a file named `AGENTS.md`, `CLAUDE.md` or `CLAUDE.local.md`, `.agents/harness.json`, `.agents/harness/instruction-files/**`, `.agents/rules/**` or `.claude/**` changes.

#### Scenario: CI runs both commands
- **WHEN** the validate workflow runs on a pull request
- **THEN** it runs `node .agents/harness/instruction-files/cli.mjs check` and `node .agents/harness/instruction-files/cli.mjs lint`, and fails if either fails

#### Scenario: Seeded cap breach
- **WHEN** this repository's `AGENTS.md` is padded past 60 lines in a copy and `lint` runs there
- **THEN** it reports `AGENTS.md` over the cap and exits 1

#### Scenario: Catalog carries the tool
- **WHEN** `node scripts/skills.mts build-pages` runs on this repository
- **THEN** `opencode/index.json` lists `agent-harness-instruction-files` with every file under its `assets/`

#### Scenario: Update leaves no diff
- **WHEN** `pnpm run harness:update` runs on the merged tree
- **THEN** `git status` shows no change
