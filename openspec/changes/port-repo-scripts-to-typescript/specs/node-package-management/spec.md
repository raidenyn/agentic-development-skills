## MODIFIED Requirements

### Requirement: Imported packages are direct dependencies
Every package that a script or test in this repository imports by name SHALL be listed in `package.json`.

#### Scenario: Release rule tests
- **WHEN** `pnpm test` runs after `pnpm install --frozen-lockfile` with pnpm's default `node_modules` layout
- **THEN** `scripts/release-rules.test.mts` resolves `@semantic-release/commit-analyzer` and `@semantic-release/release-notes-generator` and passes

#### Scenario: Frontmatter parser
- **WHEN** `node scripts/skills.mts validate` runs after `pnpm install --frozen-lockfile`
- **THEN** it resolves `yaml` from the exactly pinned devDependencies in `package.json`

### Requirement: CI installs with pnpm
Workflow jobs that install Node dependencies SHALL set up pnpm with an action pinned by commit, at the version in `packageManager`, and SHALL install with `pnpm install --frozen-lockfile`. They SHALL run installed tools with `pnpm exec` or `pnpm run` and one-off packages with `pnpm dlx`. The Node 24.0.0 job SHALL install nothing.

#### Scenario: Validate job
- **WHEN** the `validate` job runs
- **THEN** it installs with `pnpm install --frozen-lockfile` and no step calls `npm` or `npx`

#### Scenario: Release job
- **WHEN** the `release` job runs
- **THEN** semantic-release is started with `pnpm exec semantic-release`

#### Scenario: Pages job
- **WHEN** the `pages` job builds a release tag
- **THEN** it installs with `pnpm install --frozen-lockfile` after checking out the tag and before `node scripts/skills.mts build-pages`

#### Scenario: Oldest supported Node
- **WHEN** the Node 24.0.0 job runs
- **THEN** it has no pnpm setup step and no install step
