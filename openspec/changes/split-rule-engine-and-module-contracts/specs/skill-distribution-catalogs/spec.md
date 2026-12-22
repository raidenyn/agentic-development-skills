## MODIFIED Requirements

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
