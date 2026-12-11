## ADDED Requirements

### Requirement: Commits tool published and onboarded
The repository SHALL publish the skill `agent-harness-commits` with its tool under `skills/agent-harness-commits/assets/commits/`, built from `src/commits/` and listed in `src/build.json`, with a marketplace entry, a README row and its files in the Pages catalog. This repository SHALL have the tool installed from its own skill with the section `"commits": {}`; `pnpm run harness:update` SHALL update it; `test:tools` SHALL run its tests on Node 24.0.0; the validate workflow SHALL run its `check`; and the verify command SHALL include its `check` with the other install checks, in its full lists (`fullUnits()` and `FULL_CHECKS`) and when `.agents/harness.json` or `.agents/harness/**` changes.

#### Scenario: CI runs check
- **WHEN** the validate workflow runs on a pull request
- **THEN** it runs `node .agents/harness/commits/cli.mjs check` and fails if it fails

#### Scenario: Catalog carries the tool
- **WHEN** `node scripts/skills.mts build-pages` runs on this repository
- **THEN** `opencode/index.json` lists `agent-harness-commits` with every file under its `assets/`

#### Scenario: Install behaves as the other tools
- **WHEN** `install` runs twice, `update` runs on an older copy, a copy is edited by hand, or `check` runs on a tampered copy
- **THEN** each behaves as it does for `instruction-files`

#### Scenario: Update leaves no diff
- **WHEN** `pnpm run harness:update` runs on the merged tree
- **THEN** `git status` shows no change
