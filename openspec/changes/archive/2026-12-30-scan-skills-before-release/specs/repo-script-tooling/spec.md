## ADDED Requirements

### Requirement: Scan of the built skills
`node scripts/skills.mts scan [--sarif FILE]` SHALL build the skills into `dist/skills/`, then run the built `skill-authoring` tool's `scan` over `dist/skills/`, with its lines, its SARIF file and its exit code. A failed build SHALL print `build: <message>` and exit 1 without a scan. The help text SHALL name the subcommand. `pnpm run check` SHALL run it, and the `validate` workflow SHALL run it with `--sarif` on each pull request and each push to `main` and SHALL upload the SARIF file as an artifact, also when the scan failed. Every published skill SHALL pass it with 0 errors.

#### Scenario: This repository
- **WHEN** `node scripts/skills.mts scan` runs on this repository
- **THEN** it reports 0 errors for every published skill and exits 0

#### Scenario: An undeclared capability in a tool
- **WHEN** a tool of a skill starts to use the network and the skill's `metadata.capabilities` does not name `network`
- **THEN** `scan` exits 1 and names the built file

#### Scenario: A failed scan in CI
- **WHEN** the scan fails in the `validate` workflow
- **THEN** the job fails, and the SARIF file is still uploaded
