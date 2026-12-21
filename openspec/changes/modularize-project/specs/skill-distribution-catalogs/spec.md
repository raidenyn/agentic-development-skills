## MODIFIED Requirements

### Requirement: Release stamp in the OpenCode catalog
`build-pages --version X` SHALL write `X` into the frontmatter `metadata` of every `opencode/<name>/SKILL.md`, under the key `agentic-development-skills-release`, as a double-quoted string, and the file SHALL otherwise equal `modules/<module>/skills/<name>/SKILL.md` byte for byte. Every other published file SHALL stay a byte-for-byte copy, and the build SHALL NOT modify any file under `modules/`.

#### Scenario: Other files
- **WHEN** a skill has `references/guide.md` and `assets/tool.mjs`
- **THEN** their catalog copies are byte-for-byte equal to the sources

#### Scenario: Stamped files pass validation
- **WHEN** the stamped catalog skills are checked by `node scripts/skills.mts validate`
- **THEN** they pass, and the parsed `metadata` maps the stamp key to the string `X`

### Requirement: OpenCode URL catalog
`build-pages` SHALL write `opencode/index.json` as `{"skills":[{"name","version","files"}]}`. It SHALL find skills under `modules/*/skills/*` and include one entry for every skill, with `version` set to the release version and `files` listing every file under `modules/<module>/skills/<name>/` (relative POSIX paths, sorted, no dotfiles, no `__pycache__`). It SHALL also copy those files to the flat folder `opencode/<name>/<file>`, without the module in the path, byte for byte, except the release stamp in `SKILL.md` (Requirement: Release stamp in the OpenCode catalog). Symlinks SHALL make the build fail.

#### Scenario: Catalog content
- **WHEN** `build-pages --version 0.2.0 --out DIR` runs on a repo with skill `harness-audit` in `modules/onboarding/skills/harness-audit/`
- **THEN** `DIR/opencode/index.json` lists `harness-audit` with version `0.2.0` and `files` including `SKILL.md`, and every listed file exists under `DIR/opencode/harness-audit/`

#### Scenario: OpenCode update
- **WHEN** OpenCode is configured with `"skills": ["https://raidenyn.github.io/agentic-development-skills/opencode/"]`, and a new release changes `version`
- **THEN** at its next start or config reload, OpenCode replaces its cached copy of the skill with the new files

#### Scenario: Symlink in a skill
- **WHEN** a skill folder contains a symlink
- **THEN** `build-pages` exits non-zero

### Requirement: Claude Code URL marketplace pinned to the release tag
`build-pages` SHALL write `claude/marketplace.json` with the same `name`, `owner` and `description` as `.claude-plugin/marketplace.json`. In every plugin entry, `version` SHALL be the release version, and `source` SHALL be `{"source":"git-subdir","url":"https://github.com/<slug>.git","path":"modules/<module>/skills/<name>","ref":"v<version>"}`. The committed `.claude-plugin/marketplace.json` SHALL keep relative sources of the form `./modules/<module>/skills/<name>` and no `version`.

#### Scenario: Generated entry
- **WHEN** `build-pages --version 0.2.0` runs
- **THEN** the `harness-audit` entry has `version` `0.2.0`, and its source is `git-subdir` with an HTTPS URL, path `modules/onboarding/skills/harness-audit` and ref `v0.2.0`

#### Scenario: Committed entry
- **WHEN** `.claude-plugin/marketplace.json` is read
- **THEN** the `harness-audit` entry has `source` `./modules/onboarding/skills/harness-audit` and no `version`

#### Scenario: Claude update on release
- **WHEN** Claude Code has the URL marketplace with `autoUpdate: true`, and a new release changes `version`
- **THEN** Claude Code installs the plugin at the new tag on its next auto-update check, and the new version loads on reload or relaunch

#### Scenario: Merge without release
- **WHEN** commits are merged to `main` but no release is published
- **THEN** neither catalog changes, and installed users keep the released version

### Requirement: Catalog build consistency checks
`build-pages` SHALL exit non-zero, without writing a usable catalog, when:
- a skill folder under `modules/*/skills/` has no marketplace entry;
- a marketplace entry has no skill folder;
- a skill has no `SKILL.md`;
- the output directory is not empty.

#### Scenario: Unlisted skill
- **WHEN** `modules/planning/skills/new-skill/` exists but isn't in `.claude-plugin/marketplace.json`
- **THEN** `build-pages` exits non-zero and names the skill

#### Scenario: Output directory not empty
- **WHEN** the `--out` directory already contains files
- **THEN** `build-pages` exits non-zero
