# repo-script-tooling Specification

## Purpose
The `skills.mts` and `pages-release.mts` command contract, the commit tools without dependencies, and the commit-msg hook.

## Requirements

### Requirement: Skill tooling CLI
`node scripts/skills.mts` SHALL provide the subcommands `validate`, `new <name> <description> --module <module> [--category CATEGORY]`, `check-commit-msg [PATH] [--text TITLE]`, `install-hooks [--force]` and `build-pages --version X.Y.Z --out DIR`, with the same checks, messages, output files and exit codes as `scripts/skills.py`, except as this requirement says. `check-commit-msg` runs the copied commit validator (capability `commit-validation`), which checks a multi-line `--text` as a header and a body instead of as one header, and fails with `error: .agents/harness.json: <problem>` on an invalid `commits` section. `validate` reads every skill folder at `modules/*/skills/*`, names each file by its path from the repository root (`modules/<module>/skills/<name>/...`), and expects each marketplace entry's `source` to be `./modules/<module>/skills/<name>`. `new` MUST be given `--module`, which names an existing folder under `modules/`; it creates the skill in `modules/<module>/skills/<name>/` and adds a marketplace entry whose `source` is `./modules/<module>/skills/<name>`. Without `--category`, the new skill SHALL get the category that all listed skills of its module share, or the module's name when the module has no listed skill or its skills differ; when the category names a skill group (capability `skill-distribution-catalogs`, Requirement: Skill groups), `new` SHALL also add the skill to that group's manifest. `validate` SHALL report a skill whose `license` is missing, blank or no string as an error, and `new` SHALL write `license: MIT`. `new` SHALL refuse the name `groups` and the name of any existing marketplace entry, and write nothing. `validate` SHALL accept a marketplace entry whose `source` is `./groups/<name>` as a group, SHALL check it as that requirement says instead of looking for a skill folder, and SHALL count only skills in its summary line. `validate` reads frontmatter with the reader below instead of a YAML parser. `validate` and `new` SHALL take the convention checks of a skill's name and frontmatter and the skill template from the code the `skill-authoring` module offers in its `api/` (capability `skill-authoring`, Requirement: Shared convention code), by import. `validate` SHALL read frontmatter with the reader the `skill-authoring` module offers in its `api/` (capability `skill-authoring`, Requirement: Shared frontmatter reader), SHALL report its problems with that code's messages as `error: modules/<module>/skills/<name>/SKILL.md: <message>`, and SHALL NOT load the `yaml` package. It SHALL keep its marketplace findings, the order of its lines and its exit codes. No file under `scripts/` SHALL hold a second reader that parses a skill's frontmatter into values; `build-pages` MAY use the `yaml` package to place the release stamp. `new` SHALL keep its own checks of the module and of an existing skill and its one combined description message, and SHALL add the marketplace entry itself. No file under `scripts/` SHALL hold a copy of a convention check or of the skill template, and `template/` SHALL NOT exist. The Pages slug comes from `GITHUB_REPOSITORY`, and falls back to `raidenyn/agentic-development-skills`.

#### Scenario: Validate this repository
- **WHEN** `node scripts/skills.mts validate` runs on this repository
- **THEN** it prints `<n> skill(s), 0 error(s), <w> warning(s)` and exits 0

#### Scenario: A broken skill
- **WHEN** a SKILL.md frontmatter `name` does not match its folder
- **THEN** `validate` prints `error: modules/<module>/skills/<dir>/SKILL.md: name '<name>' must match its directory '<dir>'` and exits 1

#### Scenario: A skill without a licence
- **WHEN** a `SKILL.md` has no `license` and no other fault
- **THEN** `validate` prints `error: modules/<module>/skills/<dir>/SKILL.md: no license; name one, for example license: MIT` and exits 1

#### Scenario: A blank licence
- **WHEN** a `SKILL.md` has `license: ""`
- **THEN** `validate` reports the same error and exits 1

#### Scenario: Frontmatter is YAML 1.1
- **WHEN** a frontmatter value is an unquoted `yes`, `y` or `1e3`, which YAML 1.1 and 1.2 parsers read differently
- **THEN** `validate` prints `error: modules/<module>/skills/<dir>/SKILL.md: frontmatter uses YAML this check does not read` and no other finding for that `SKILL.md`, and exits 1

#### Scenario: Unknown tag
- **WHEN** a frontmatter value carries an unknown tag such as `!foo x`
- **THEN** `validate` prints `error: modules/<module>/skills/<dir>/SKILL.md: frontmatter uses YAML this check does not read` and no library warning

#### Scenario: Collection map key
- **WHEN** a frontmatter mapping has a key that is a sequence (`? [a, b]`)
- **THEN** `validate` prints `error: modules/<module>/skills/<dir>/SKILL.md: frontmatter uses YAML this check does not read` and no library warning

#### Scenario: No frontmatter
- **WHEN** a `SKILL.md` does not start with a `---` line, or its block is not closed
- **THEN** `validate` prints `error: modules/<module>/skills/<dir>/SKILL.md: frontmatter is missing or not delimited by '---'` and exits 1

#### Scenario: Non-ASCII description
- **WHEN** `new` scaffolds a skill whose description contains `—`
- **THEN** SKILL.md holds `\u2014` inside the double-quoted description, as Python's `json.dumps` wrote it, and the frontmatter reader gives it back as `—`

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

#### Scenario: A marketplace source with the old path
- **WHEN** the marketplace entry of the skill in `modules/planning/skills/feature-rfc/` has the `source` `./skills/feature-rfc`
- **THEN** `validate` reports that the source must be `./modules/planning/skills/feature-rfc` and exits 1

#### Scenario: One skill name in two modules
- **WHEN** `modules/planning/skills/x/` and `modules/execution/skills/x/` both exist
- **THEN** `validate` reports the duplicate name with both paths and exits 1

#### Scenario: Scaffold into a module
- **WHEN** `node scripts/skills.mts new my-skill "Use when …" --module planning` runs
- **THEN** it creates `modules/planning/skills/my-skill/SKILL.md`, adds a marketplace entry with the `source` `./modules/planning/skills/my-skill`, and exits 0

#### Scenario: Scaffold without a module
- **WHEN** `node scripts/skills.mts new my-skill "Use when …"` runs without `--module`
- **THEN** it exits non-zero, lists the existing modules, and creates no folder and no marketplace entry

#### Scenario: Scaffold into an unknown module
- **WHEN** `node scripts/skills.mts new my-skill "Use when …" --module nope` runs and `modules/nope/` does not exist
- **THEN** it exits non-zero, lists the existing modules, and creates no folder and no marketplace entry

#### Scenario: One source of a convention
- **WHEN** a skill's `description` is longer than 1024 characters
- **THEN** `node scripts/skills.mts validate` and the `skill-authoring` tool's `check` print the same message for it, from the same function, and both exit 1

#### Scenario: A new skill
- **WHEN** `node scripts/skills.mts new --module planning demo "Use when testing"` runs
- **THEN** `modules/planning/skills/demo/SKILL.md` has the content the `skill-authoring` tool's `new` writes for the same name and description with `--license MIT`, and `.claude-plugin/marketplace.json` has a `demo` entry

#### Scenario: Scaffold into a grouped module
- **WHEN** `node scripts/skills.mts new my-skill "Use when …" --module planning` runs and every listed skill of `planning` has the category `feature-planning`
- **THEN** the new entry has the category `feature-planning`, `groups/feature-planning/.claude-plugin/plugin.json` lists `my-skill` in its sorted `dependencies`, and `validate` passes

#### Scenario: Scaffold a skill with a group's name
- **WHEN** `node scripts/skills.mts new board-runs "Use when …" --module planning` runs and `board-runs` is a group
- **THEN** it exits 1, names the existing plugin, and changes no file

#### Scenario: Scaffold into a module without skills
- **WHEN** `new` runs without `--category` for a module that has no listed skill
- **THEN** the new entry's category is the module's name

### Requirement: Commit tooling runs without dependencies
`check-commit-msg` and `install-hooks` SHALL run when `node_modules` is absent. `check-commit-msg` SHALL load the copied validator `.agents/harness/commits/cli.mjs`, found from its own location in `scripts/skills/` with no git call, only when that subcommand runs, and pass the validator's exit code through: a path becomes `lint --file <path>` and `--text <title>` becomes `lint --title <title>`. Its own check for exactly one of PATH and `--text` SHALL print `error: pass exactly one of PATH or --text` and exit 1. When the copy is missing it SHALL print `error: .agents/harness/commits/cli.mjs is missing; restore .agents/harness from a commit that has it` and exit 1. No other subcommand SHALL load the copy. `check-commit-msg` and `install-hooks` SHALL load no file outside `scripts/` other than that copy, so they run in a copy of `scripts/` and `.agents/harness/commits/` alone; the code of `validate`, `new` and `build-pages`, which imports the `skill-authoring` module's `api/`, SHALL be loaded only when one of those subcommands runs. Only `build-pages` SHALL load `yaml`; `validate` and `new` SHALL run when `node_modules` is absent. `build-pages` SHALL load `yaml` before it builds. When `yaml` cannot be loaded, it MUST exit 1 with `yaml is required: pnpm install --frozen-lockfile` and write nothing.

#### Scenario: Fresh clone
- **WHEN** `node scripts/skills.mts check-commit-msg --text "feat: x"` runs in a copy of `scripts/` and `.agents/harness/commits/` with no `node_modules`
- **THEN** it exits 0

#### Scenario: Validate without dependencies
- **WHEN** `node scripts/skills.mts validate` runs in a copy with no `node_modules` that has one skill and a `.claude-plugin/marketplace.json`
- **THEN** it validates the skill, prints its summary line and exits 0

#### Scenario: Build-pages without dependencies
- **WHEN** `node scripts/skills.mts build-pages` runs with valid arguments in a copy with no `node_modules` that has a tool
- **THEN** it exits 1, writes no `dist/` and no output directory, and prints `yaml is required: pnpm install --frozen-lockfile`

#### Scenario: Copy missing
- **WHEN** `node scripts/skills.mts check-commit-msg --text "feat: x"` runs in a copy of `scripts/` without `.agents/harness/commits/`
- **THEN** it prints the missing-copy error and exits 1

### Requirement: Commit-msg hook uses Node
`.githooks/commit-msg` SHALL run `node "<top level>/.agents/harness/commits/cli.mjs" lint --file "$1"`, the copied commit validator.

#### Scenario: Bad commit header
- **WHEN** a commit with the message `update stuff` is made in a checkout after `install-hooks`
- **THEN** the commit is refused with the invalid header message from the copied validator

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

### Requirement: PR-title workflow uses the copied validator
`.github/workflows/pr-title.yml` SHALL check out the PR's base commit, never the PR's head, and SHALL run `node .agents/harness/commits/cli.mjs lint --title "$TITLE"` when that file exists there, else `node scripts/skills.mts check-commit-msg --text="$TITLE"`, the title passed only through the environment variable `TITLE`.

#### Scenario: Base with the copy
- **WHEN** the workflow step's `run` text runs in a checkout that has `.agents/harness/commits/cli.mjs`, with `TITLE` set to `update stuff`
- **THEN** the copied validator rejects it and the step exits 1

#### Scenario: Base without the copy
- **WHEN** the same step runs in a checkout without `.agents/harness/commits/` whose `scripts/skills.mts` is a stub that records its arguments, as the base of the PR that adds the copy has its own checker there
- **THEN** the stub receives `check-commit-msg` and `--text=<title>` with the title unchanged

#### Scenario: The title stays data
- **WHEN** `TITLE` holds shell syntax such as `feat: $(touch pwned)`
- **THEN** no command in it runs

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
