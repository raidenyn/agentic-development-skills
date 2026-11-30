## MODIFIED Requirements

### Requirement: Skill names and published assets
The repository SHALL publish the skills `agent-harness-hook-runtime` and `agent-harness-verify-gate`, each with its tool under `skills/<skill>/assets/<tool>/` (`hook-runtime` and `verify-gate`), a marketplace entry and a README row. The Pages build SHALL include every file under each skill's `assets/` in the OpenCode catalog and on disk.

#### Scenario: Catalog carries the assets
- **WHEN** `node scripts/skills.mts build-pages` runs on this repository
- **THEN** `opencode/index.json` lists both skills, and every file under their `assets/` appears in the skill's `files` and in the output folder
