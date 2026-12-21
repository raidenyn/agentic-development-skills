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
- **THEN** `DIR/opencode/agent-harness-verify-gate/assets/verify-gate/cli.mjs` exists and is listed in that skill's `files`

### Requirement: Claude Code URL marketplace pinned to the release tag
`build-pages` SHALL write `claude/marketplace.json` with the same `name`, `owner` and `description` as `.claude-plugin/marketplace.json`. In every plugin entry, `version` SHALL be the release version, and `source` SHALL be `{"source":"git-subdir","url":"https://github.com/<slug>.git","path":"skills/<name>","ref":"dist-v<version>"}`, the built tag of that release (`skill-release-pipeline`, Requirement: Built skills are published under their own tag). The committed `.claude-plugin/marketplace.json` SHALL keep relative sources of the form `./modules/<module>/skills/<name>` and no `version`.

#### Scenario: Generated entry
- **WHEN** `build-pages --version 0.2.0` runs
- **THEN** the `harness-audit` entry has `version` `0.2.0`, and its source is `git-subdir` with an HTTPS URL, path `skills/harness-audit` and ref `dist-v0.2.0`

#### Scenario: Committed entry
- **WHEN** `.claude-plugin/marketplace.json` is read
- **THEN** the `harness-audit` entry has `source` `./modules/onboarding/skills/harness-audit` and no `version`

#### Scenario: Claude update on release
- **WHEN** Claude Code has the URL marketplace with `autoUpdate: true`, and a new release changes `version`
- **THEN** Claude Code installs the plugin at the new built tag on its next auto-update check, and the new version loads on reload or relaunch

#### Scenario: Merge without release
- **WHEN** commits are merged to `main` but no release is published
- **THEN** neither catalog changes, and installed users keep the released version

### Requirement: Pages serves the newest published release
The Pages job SHALL deploy catalogs built from the highest-semver, published, non-draft, non-prerelease GitHub release whose tag matches `^v\d+\.\d+\.\d+$` and is an ancestor of `main`. It SHALL run after every successful release job, even when no new version was released. It SHALL NOT deploy anything built from `main` or from a tag that has no published release. Before it deploys, it SHALL fail, naming the ref, when the generated `claude/marketplace.json` names a `ref` that the remote does not have. The job SHALL take the checking script from `main` before it checks out the release tag, so the check also runs for a release whose tag does not hold the script.

#### Scenario: New release
- **WHEN** a run publishes `v0.3.0`
- **THEN** Pages serves catalogs with version `0.3.0`

#### Scenario: Redeploy without a new release
- **WHEN** a new Release run finds no commits to release
- **THEN** the Pages job rebuilds and redeploys the latest published release

#### Scenario: Release order differs from version order
- **WHEN** `v0.10.0` and `v0.9.0` are both published and `v0.9.0` was created later
- **THEN** Pages deploys `v0.10.0`

#### Scenario: No release yet
- **WHEN** no published release exists and the only tag is `v0.0.0`
- **THEN** the Pages job ends without deploying and without failing

#### Scenario: The built tag is missing
- **WHEN** the catalogs built for `v0.3.0` name the ref `dist-v0.3.0` and the remote has no such tag
- **THEN** the Pages job fails, names `dist-v0.3.0`, and deploys nothing

#### Scenario: A release from before the built tags
- **WHEN** the newest published release was made before this change and its catalogs name the ref `v1.5.0`
- **THEN** the Pages job finds that ref on the remote and deploys
