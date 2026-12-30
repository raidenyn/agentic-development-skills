# skill-distribution-catalogs Specification

## Purpose

Why installed users get only published releases: the versioned OpenCode catalog and Claude Code marketplace that each release deploys to GitHub Pages, how the release is stamped into every catalog `SKILL.md`, the build's consistency checks, and how Pages picks the release to serve.

## Requirements

### Requirement: Release stamp in the OpenCode catalog
`build-pages --version X` SHALL write `X` into the frontmatter `metadata` of every `opencode/<name>/SKILL.md`, under the key `agentic-development-skills-release`, as a double-quoted string, and the file SHALL otherwise equal `modules/<module>/skills/<name>/SKILL.md` byte for byte. Every other published file SHALL stay a byte-for-byte copy, and the build SHALL NOT modify any file under `modules/`.

#### Scenario: Other files
- **WHEN** a skill has `references/guide.md` and `assets/tool.mjs`
- **THEN** their catalog copies are byte-for-byte equal to the sources

#### Scenario: Stamped files pass validation
- **WHEN** the stamped catalog skills are checked by `node scripts/skills.mts validate`
- **THEN** they pass, and the parsed `metadata` maps the stamp key to the string `X`

### Requirement: Release stamp placement
With no `metadata` key, the build SHALL add a `metadata:` block holding only the stamp as the last frontmatter entry. With a block-style `metadata` mapping, it SHALL add the stamp as the first entry, at the indentation of the existing entries.

#### Scenario: Skill without metadata
- **WHEN** `build-pages --version 0.9.0` runs on a skill whose frontmatter has only `name` and `description`
- **THEN** its catalog `SKILL.md` equals the source with `metadata:\n  agentic-development-skills-release: "0.9.0"\n` inserted before the closing `---`, and the source file is unchanged

#### Scenario: Skill with block metadata
- **WHEN** a skill's frontmatter has a `metadata:` mapping with entries indented by four spaces
- **THEN** the catalog copy has the stamp as the first entry of that mapping, indented by four spaces, and every existing entry keeps its bytes

### Requirement: Release stamp placement: refused frontmatter
`build-pages` SHALL exit non-zero, without writing a usable catalog, when a `SKILL.md` has no frontmatter, has flow-style `metadata`, or already has the stamp key. It SHALL also exit non-zero, naming the skill, when the top-level `metadata` key is written with YAML escapes (for example `"metadat\x61":`) or as an explicit key (`? metadata`), so every published stamp sits under a header the runtime reader finds.

#### Scenario: Stamp key already present
- **WHEN** a skill's source `metadata` already has `agentic-development-skills-release`
- **THEN** `build-pages` exits non-zero and names the skill

#### Scenario: Flow-style metadata
- **WHEN** a skill's frontmatter has `metadata: {owner: team}`
- **THEN** `build-pages` exits non-zero, names the skill, and leaves no catalog

#### Scenario: Exotic metadata key spelling
- **WHEN** a skill's `metadata` key is written with an escape (`"metadat\x61":`) or as an explicit key (`? metadata`, including its two-line `?` form)
- **THEN** `build-pages` exits non-zero and names the skill, because the runtime reader cannot reliably find that header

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

### Requirement: Claude Code URL marketplace pinned to the release tag
`build-pages` SHALL write `claude/marketplace.json` with the same `name`, `owner` and `description` as `.claude-plugin/marketplace.json`. In every plugin entry, `version` SHALL be the release version, and `source` SHALL be `{"source":"git-subdir","url":"https://github.com/<slug>.git","path":"skills/<name>","ref":"dist-v<version>"}`, the built tag of that release (`skill-release-pipeline`, Requirement: Built skills are published under their own tag); for a skill group the `path` SHALL be `groups/<name>`. The committed `.claude-plugin/marketplace.json` SHALL keep relative sources of the form `./modules/<module>/skills/<name>`, or `./groups/<name>` for a skill group, and no `version`.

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

#### Scenario: Generated group entry
- **WHEN** `build-pages --version 0.2.0` runs
- **THEN** the `feature-planning` entry has `version` `0.2.0`, the category `feature-planning`, and a `git-subdir` source with path `groups/feature-planning` and ref `dist-v0.2.0`

### Requirement: Catalog build consistency checks
`build-pages` SHALL exit non-zero, without writing a usable catalog, when:
- a skill folder under `modules/*/skills/` has no marketplace entry;
- a marketplace entry has neither a skill folder nor a group folder;
- a skill group breaks a rule of Requirement: Skill groups;
- a skill has no `SKILL.md`;
- the output directory is not empty.

#### Scenario: Unlisted skill
- **WHEN** `modules/planning/skills/new-skill/` exists but isn't in `.claude-plugin/marketplace.json`
- **THEN** `build-pages` exits non-zero and names the skill

#### Scenario: Output directory not empty
- **WHEN** the `--out` directory already contains files
- **THEN** `build-pages` exits non-zero

#### Scenario: A group that disagrees with the categories
- **WHEN** a skill's category is `feature-planning` and the group's manifest does not list it
- **THEN** `build-pages` exits non-zero and names the manifest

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

### Requirement: Orphan tag detection
Before choosing a release, the Pages job SHALL check whether the highest-semver stable tag reachable from `main`, ignoring `v0.0.0`, has a published GitHub release. If it doesn't, the job SHALL fail with an error that names the tag and points to the recovery steps.

#### Scenario: Release step failed after the tag was pushed
- **WHEN** tag `v0.1.0` exists on `main` but has no published GitHub release
- **THEN** the Pages job fails, names `v0.1.0`, and deploys nothing

### Requirement: Documented install, auto-update and recovery
The README SHALL document:
- the OpenCode `skills` URL;
- the Claude Code URL marketplace, including that auto-update needs `autoUpdate: true` in `settings.json` or the `/plugin` toggle, because `marketplace add` doesn't set it;
- when each tool picks up a release;
- removing the old git marketplace of the same name before switching;
- recovery from a failed Pages deploy (start a new run) and from an orphan tag (delete the tag, then start a new run).

The private-repo note SHALL be removed.

#### Scenario: Following the README for Claude
- **WHEN** a user follows the README's recommended Claude install
- **THEN** their settings contain the URL marketplace with `autoUpdate: true` and the enabled plugin

#### Scenario: Private-repo note
- **WHEN** the README is read after this change
- **THEN** it doesn't say the repository is private or require git credentials to install

### Requirement: Skill groups
The marketplace SHALL offer skill groups: plugins that hold no skill and depend on the skill plugins of one set, so that installing the group installs the set. A group SHALL be a marketplace entry with the `source` `./groups/<name>`, a `description` and a `category` equal to its name, and a manifest `groups/<name>/.claude-plugin/plugin.json` that holds exactly `name` and `dependencies`.

The members of a group SHALL be the skills whose marketplace `category` is the group's name, at least one, and `dependencies` SHALL list exactly them, sorted by name. A skill whose category names no group is in no group. The groups SHALL be:

- `harness-onboarding`: `harness-audit`, `harness-setup`, `superspec-setup`;
- `harness-daily`: every `agent-harness-*` skill, whichever module holds it;
- `feature-planning`: `feature-rfc`, `milestone-breakdown`, `rfc-breakdown`, `task-publishing`;
- `board-runs`: `project-conductor`, `task-run`.

`skill-authoring` SHALL be in no group. Every skill SHALL stay installable as its own plugin under its own name. `node scripts/skills.mts validate` SHALL exit 1 and name the entry, manifest or folder when a group breaks these rules, when a folder under `groups/` has no entry, or when a skill is named `groups`.

#### Scenario: Installing a group
- **WHEN** a user runs `claude plugin install feature-planning@agentic-development-skills`
- **THEN** Claude Code installs and enables `feature-planning` and its four skill plugins

#### Scenario: An installed skill plugin
- **WHEN** a user installed `harness-audit@agentic-development-skills` before the groups existed and the marketplace updates
- **THEN** the plugin keeps its name and goes on updating, and no group is installed

#### Scenario: A member missing from the manifest
- **WHEN** `task-publishing` has the category `feature-planning` and the group's `dependencies` do not list it
- **THEN** `validate` prints `error: groups/feature-planning/.claude-plugin/plugin.json: dependencies must be the skills with the category 'feature-planning': feature-rfc, milestone-breakdown, rfc-breakdown, task-publishing` and exits 1

#### Scenario: A group without members
- **WHEN** a group entry exists and no skill has its name as category
- **THEN** `validate` reports that no skill has that category and exits 1

#### Scenario: A group folder without an entry
- **WHEN** `groups/extra/` exists and the marketplace has no `extra` entry
- **THEN** `validate` prints `error: groups/extra/: not listed in .claude-plugin/marketplace.json` and exits 1

#### Scenario: A day-to-day skill in a module of another group
- **WHEN** `agent-harness-conductor-guards` is in the module `execution`, whose other skills have the category `board-runs`
- **THEN** its category is `harness-daily`, `groups/harness-daily/.claude-plugin/plugin.json` lists it, and `board-runs` does not

### Requirement: OpenCode catalog per group
For every skill group, `build-pages` SHALL write `opencode/groups/<group>/index.json` in the format of the full catalog, with one entry for each skill of the group and no other, and SHALL copy each of those skills to `opencode/groups/<group>/<name>/` with the same bytes as `opencode/<name>/`, the release stamp included. The full catalog SHALL still list every skill and SHALL NOT list a group.

#### Scenario: A group catalog
- **WHEN** `build-pages --version 0.2.0 --out DIR` runs
- **THEN** `DIR/opencode/groups/board-runs/index.json` lists exactly `project-conductor` and `task-run` with version `0.2.0`, and every listed file exists under `DIR/opencode/groups/board-runs/` with the bytes of its copy under `DIR/opencode/`

#### Scenario: The full catalog
- **WHEN** the same build has run
- **THEN** `DIR/opencode/index.json` lists every skill, and no entry is named after a group

### Requirement: Groups shown to users
The Pages index SHALL show the skills by group: for each group its name, description, Claude Code install command, OpenCode catalog URL and skills, then the skills that are in no group. Its Claude Code settings snippet SHALL list skill plugins only. The README SHALL show the skills in the same groups and SHALL say how to install a group in Claude Code and in OpenCode, that uninstalling a group keeps its members until `claude plugin prune`, and that a member cannot be disabled while its group is enabled.

#### Scenario: Pages index
- **WHEN** `DIR/index.html` is read after `build-pages`
- **THEN** it has a section `feature-planning` with `claude plugin install feature-planning@agentic-development-skills`, the URL that ends in `/opencode/groups/feature-planning/` and the group's four skills, and `skill-authoring` is listed under "Other skills"

#### Scenario: README
- **WHEN** a user reads the README's Skills and Install sections
- **THEN** every skill is listed once, under its group or as a single skill, and both install forms of a group are shown

### Requirement: Licence of the repository and its skills
The repository SHALL be under the MIT licence: `LICENSE` SHALL hold the MIT text with the line `Copyright (c) 2026 Yuriy Nagaev`, and `README.md` SHALL name MIT and link the file. Every published skill's `SKILL.md` SHALL have `license: MIT` in its frontmatter, so the terms travel with a skill that is installed alone.

#### Scenario: Every skill names the licence
- **WHEN** the frontmatter of every `modules/*/skills/*/SKILL.md` is read
- **THEN** each `license` is `MIT`, and `LICENSE` starts with `MIT License`

#### Scenario: The catalogs carry it
- **WHEN** `build-pages` writes the catalog
- **THEN** every catalog `SKILL.md` keeps its `license: MIT` line beside the release stamp
