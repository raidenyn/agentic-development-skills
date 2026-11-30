# repo-script-tooling Specification

## Purpose
The `skills.mts` and `pages-release.mts` command contract, the commit tools without dependencies, and the commit-msg hook.

## Requirements

### Requirement: Skill tooling CLI
`node scripts/skills.mts` SHALL provide the subcommands `validate`, `new <name> <description> [--category CATEGORY]`, `check-commit-msg [PATH] [--text TITLE]`, `install-hooks [--force]` and `build-pages --version X.Y.Z --out DIR`, with the same checks, messages, output files and exit codes as `scripts/skills.py`. The category defaults to `development`. The Pages slug comes from `GITHUB_REPOSITORY`, and falls back to `raidenyn/agentic-development-skills`.

#### Scenario: Validate this repository
- **WHEN** `node scripts/skills.mts validate` runs on this repository
- **THEN** it prints `<n> skill(s), 0 error(s), <w> warning(s)` and exits 0

#### Scenario: A broken skill
- **WHEN** a SKILL.md frontmatter `name` does not match its folder
- **THEN** `validate` prints `error: skills/<dir>/SKILL.md: name '<name>' must match its directory '<dir>'` and exits 1

#### Scenario: Frontmatter is YAML 1.1
- **WHEN** a frontmatter value is an unquoted `yes`, `y` or `1e3`
- **THEN** they are read as the boolean true, the string `y` and the string `1e3`, as PyYAML read them

#### Scenario: Unknown tag
- **WHEN** a frontmatter value carries an unknown tag such as `!foo x`
- **THEN** `validate` reports `frontmatter is not valid YAML: …` for that skill and prints no library warning

#### Scenario: Collection map key
- **WHEN** a frontmatter mapping has a key that is a sequence (`? [a, b]`)
- **THEN** `validate` reports `frontmatter is not valid YAML: …`, as PyYAML did, and prints no library warning

#### Scenario: Non-ASCII description
- **WHEN** `new` scaffolds a skill whose description contains `—`
- **THEN** SKILL.md holds `—` inside the quoted description, as Python's `json.dumps` wrote it

#### Scenario: Atomic catalog build
- **WHEN** `build-pages` fails after it has started writing
- **THEN** the output directory does not exist, and no `.build-*` directory is left next to it

#### Scenario: Readable catalog
- **WHEN** `build-pages` succeeds
- **THEN** the output directory has mode `0755`

#### Scenario: Title with a leading dash
- **WHEN** `node scripts/skills.mts check-commit-msg --text=--help` runs
- **THEN** the header checker receives `--help`, rejects it and exits 1

#### Scenario: Option value split from a leading dash
- **WHEN** `node scripts/skills.mts check-commit-msg --text -x` runs
- **THEN** it prints `argument --text: expected one argument` after the usage line and exits 2, as argparse did

#### Scenario: Help
- **WHEN** `node scripts/skills.mts --help` or `node scripts/skills.mts validate -h` runs
- **THEN** it prints the help to stdout and exits 0

#### Scenario: Windows line endings
- **WHEN** a SKILL.md uses CRLF line endings
- **THEN** `validate` reads its frontmatter as it reads an LF file

#### Scenario: Python-formatted values in messages
- **WHEN** a SKILL.md frontmatter has no `name` key
- **THEN** `validate` prints `name 'None' must match its directory '<dir>'`, as Python did

#### Scenario: Lengths count code points
- **WHEN** a PR title has 92 code points, some of them emoji
- **THEN** `check-commit-msg --text` accepts it when the header rule matches

### Requirement: Commit tooling runs without dependencies
`check-commit-msg` and `install-hooks` SHALL run when `node_modules` is absent. Only the subcommands that read frontmatter SHALL load `yaml`. When `yaml` cannot be loaded, those subcommands MUST exit 1 with `yaml is required: pnpm install --frozen-lockfile`.

#### Scenario: Fresh clone
- **WHEN** `node scripts/skills.mts check-commit-msg --text "feat: x"` runs in a copy of `scripts/` with no `node_modules`
- **THEN** it exits 0

#### Scenario: Validate without dependencies
- **WHEN** `node scripts/skills.mts validate` runs in a copy with no `node_modules` that has one skill and a `.claude-plugin/marketplace.json`
- **THEN** it exits 1 and prints the install hint

### Requirement: Commit-msg hook uses Node
`.githooks/commit-msg` SHALL run `node "<top level>/scripts/skills.mts" check-commit-msg "$1"`.

#### Scenario: Bad commit header
- **WHEN** a commit with the message `update stuff` is made in a checkout after `install-hooks`
- **THEN** the commit is refused with the invalid header message

### Requirement: Pages release picker
`node scripts/pages-release.mts` SHALL choose the release the Pages job deploys, by the same rules as `scripts/pages_release.py`. When the highest stable tag on `origin/main` other than `v0.0.0` has no published release, it MUST exit 1 and write nothing. Otherwise it MUST write `tag=<tag>` and `version=<version>` to `$GITHUB_OUTPUT` for the highest published stable tag on main, or `tag=` when there is none.

#### Scenario: Orphan tag
- **WHEN** `v1.2.0` is on main but only `v1.1.0` is published
- **THEN** it prints `tag v1.2.0 on main has no published GitHub release` and `See README → Releasing → Recovery` to stderr, and exits 1

#### Scenario: A failing git
- **WHEN** `git tag --merged origin/main` exits non-zero
- **THEN** the picker exits 1 and writes nothing to `$GITHUB_OUTPUT`

#### Scenario: Semver order
- **WHEN** `v1.10.0` and `v1.9.0` are both on main and published
- **THEN** it writes `tag=v1.10.0` and `version=1.10.0`
