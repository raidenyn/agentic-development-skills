## MODIFIED Requirements

### Requirement: OpenCode URL catalog
`build-pages` SHALL write `opencode/index.json` as `{"skills":[{"name","version","files"}]}`. It SHALL run the build first, find skills under `modules/*/skills/*` and include one entry for every skill, with `version` set to the release version and `files` listing every file under the built skill `dist/skills/<name>/` (relative POSIX paths, sorted, no dotfiles, no `__pycache__`), the skill's built tools included. It SHALL also copy those files to the flat folder `opencode/<name>/<file>`, without the module in the path, byte for byte, except the release stamp in `SKILL.md` (Requirement: Release stamp in the OpenCode catalog). Symlinks SHALL make the build fail.

#### Scenario: Catalog content
- **WHEN** `build-pages --version 0.2.0 --out DIR` runs on a repo with skill `harness-audit` in `modules/onboarding/skills/harness-audit/`, built to `dist/skills/harness-audit/`
- **THEN** `DIR/opencode/index.json` lists `harness-audit` with version `0.2.0` and `files` including `SKILL.md`, and every listed file exists under `DIR/opencode/harness-audit/`

#### Scenario: OpenCode update
- **WHEN** OpenCode is configured with `"skills": ["https://raidenyn.github.io/agentic-development-skills/opencode/"]`, and a new release changes `version`
- **THEN** at its next start or config reload, OpenCode replaces its cached copy of the skill with the new files

#### Scenario: Symlink in a skill
- **WHEN** a skill folder contains a symlink
- **THEN** `build-pages` exits non-zero

#### Scenario: A tool skill in the catalog
- **WHEN** `build-pages --version 0.2.0 --out DIR` runs in a clone where `dist/` does not exist
- **THEN** `DIR/opencode/harness-setup/assets/verify-gate/cli.mjs` exists and is listed in that skill's `files`
