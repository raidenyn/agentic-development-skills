## ADDED Requirements

### Requirement: Skill groups
The marketplace SHALL offer skill groups: plugins that hold no skill and depend on the skill plugins of one set, so that installing the group installs the set. A group SHALL be a marketplace entry with the `source` `./groups/<name>`, a `description` and a `category` equal to its name, and a manifest `groups/<name>/.claude-plugin/plugin.json` that holds exactly `name` and `dependencies`.

The members of a group SHALL be the skills whose marketplace `category` is the group's name, at least one, and `dependencies` SHALL list exactly them, sorted by name. A skill whose category names no group is in no group. The groups SHALL be:

- `harness-onboarding`: `harness-audit`, `harness-setup`, `superspec-setup`;
- `harness-daily`: the six `agent-harness-*` skills;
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

## MODIFIED Requirements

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
