## Why

The marketplace is one flat list of 16 plugins, all with the category `development`. A user cannot see which skills belong together, and has to find and install each one of a set by hand. The modules group the skills inside the repository, but nothing shows a grouping to users. Now that setup skills are separate from day-to-day skills (#206), there are clear sets to offer.

## What Changes

- **Group plugins.** Four new marketplace plugins, `harness-onboarding`, `harness-daily`, `feature-planning` and `board-runs`. Each holds no skill and depends on the skill plugins of its set, so `claude plugin install <group>@agentic-development-skills` installs all of them.
- **Categories.**
  - From: every plugin has the category `development`.
  - To: a skill's category is its group's name; `skill-authoring`, which is in no group, has its own.
  - Impact: non-breaking; the category is a label.
- **OpenCode.** Each release also publishes one catalog per group at `opencode/groups/<group>/`. The full catalog URL and its content stay as they are.
- **Pages index and README** show the skills by group, with the install command and catalog URL of each group.
- **Checks.** `validate` fails when a group's members and the skills' categories disagree. `new` puts a new skill into the group of its module.
- **Built tag.** `dist-v<version>` also carries `groups/<group>/`, where the group plugins install from.

Plugins that are already installed keep their names, sources and updates.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `skill-distribution-catalogs`: adds skill groups, the group catalogs for OpenCode and the grouped index and README; the generated Claude marketplace and the consistency checks also cover group plugins.
- `repo-script-tooling`: `validate` accepts and checks group entries; `new` picks the category from the module and keeps the group's members in step.
- `skill-release-pipeline`: the built tag's tree also holds the group plugins.

## Impact

- New: `groups/<group>/.claude-plugin/plugin.json` (four files), `scripts/skills/groups.mts` and its tests.
- Changed: `.claude-plugin/marketplace.json`, `scripts/skills.mts`, `scripts/skills/{validate,new,pages}.mts`, `scripts/publish-built.mts`, their tests, `README.md`, `AGENTS.md`.
- No new dependency, no change to a skill's text or to a shipped tool.
- Users see the groups from the next release on.
