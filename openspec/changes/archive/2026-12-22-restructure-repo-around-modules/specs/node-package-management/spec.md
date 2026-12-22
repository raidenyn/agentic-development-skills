## MODIFIED Requirements

### Requirement: Imported packages are direct dependencies
Every package that a script or test in this repository imports by name SHALL be listed in `package.json`.

#### Scenario: Release rule tests
- **WHEN** `pnpm test` runs after `pnpm install --frozen-lockfile` with pnpm's default `node_modules` layout
- **THEN** `scripts/release-rules.test.mts` resolves `@semantic-release/commit-analyzer` and `@semantic-release/release-notes-generator` and passes

#### Scenario: Frontmatter parser
- **WHEN** `node scripts/skills.mts build-pages` runs after `pnpm install --frozen-lockfile`
- **THEN** it resolves `yaml` from the exactly pinned devDependencies in `package.json`
