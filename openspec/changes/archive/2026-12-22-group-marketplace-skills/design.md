## Context

`.claude-plugin/marketplace.json` lists one plugin per skill. `validate` holds that list to the skill folders, `build-pages` turns it into the Pages catalogs, and `publish-built.mts` pushes the built skills as `dist-v<version>`, which the published plugins install from. The owner chose the kind of group, the four groups and the OpenCode form; see `brainstorm.md` for the answers, the alternatives and the probe results.

## Goals / Non-Goals

**Goals:**

- One command or one URL installs a set of related skills.
- Every place that shows the skills shows the same groups.
- A wrong or forgotten membership fails `validate`, not a user's install.

**Non-Goals:**

- Renaming, moving or bundling an existing skill plugin.
- Version ranges between a group and its members: all are released together.
- Groups for the `npx skills` CLI or for manual copies.
- Mapping `groups/` to selected checks in `scripts/affected.mts`: a path it does not know already selects the full run, and group files rarely change.

## Decisions

### D1. A group is a folder with one manifest

`groups/<group>/.claude-plugin/plugin.json` holds exactly `name` and `dependencies`, the sorted names of its skills. The marketplace entry holds `name`, `source` (`./groups/<group>`), `description` and `category`, which equals the group's name. The description is only in the entry, because that is what `/plugin` lists.

`groups/` sits at the top level and not in a module: a group may span modules, as `harness-daily` does with six.

*Alternative:* `dependencies` in the marketplace entry and no manifest. It also worked in the probe, but the folder would then need a dummy file for git to keep, and the manifest is the form the Claude Code docs describe.

### D2. The category decides membership, and validation keeps the manifest equal to it

The members of a group are the skills whose entry has the group's name as `category`. Claude Code needs the names in the manifest, so they are written twice, and `validate` compares them. A category that names no group is allowed: the skill is then in no group.

`scripts/skills/groups.mts` owns this. It exports:

- `GROUPS_REL = 'groups'` and `groupManifest(name)`, the manifest's path from the root;
- `isGroupEntry(entry)`: true when `source` is a string that starts with `./groups/`;
- `marketGroups(market)`: `{ name, description, skills }` for each group entry, in marketplace order, with `skills` sorted by name;
- `checkGroups(root, market, errors)`: the findings of D3;
- `addToGroup(root, category, skill)`: adds a skill to the group's manifest when that group exists.

`marketGroups` reads the marketplace only, so the catalogs need no second source after `validate` has passed.

### D3. What `validate` reports

A group entry skips the skill-folder checks, does not count as the entry of a skill, and still gets the name, description, `version` and duplicate checks. The added findings are:

| Problem | Message |
|---|---|
| wrong source | `<where>: source must be './groups/<name>', found '<source>'` |
| wrong category | `<where>: category must be '<name>'` |
| manifest missing or not JSON | `groups/<name>/.claude-plugin/plugin.json: cannot read: <reason>` |
| other keys, or a missing one | `groups/<name>/.claude-plugin/plugin.json: must hold exactly 'name' and 'dependencies'` |
| wrong manifest name | `groups/<name>/.claude-plugin/plugin.json: name must be '<name>'` |
| members differ | `groups/<name>/.claude-plugin/plugin.json: dependencies must be the skills with the category '<name>': <a, b>` |
| no members | `<where>: no skill has the category '<name>'` |
| folder without an entry | `groups/<name>/: not listed in .claude-plugin/marketplace.json` |
| a skill named `groups` | `skill name 'groups' is reserved: the OpenCode group catalogs use opencode/groups/` |

`<where>` is `.claude-plugin/marketplace.json plugins[<index>]`, as today. The summary line still counts skills only.

### D4. `new` follows the module

Without `--category`, a new skill gets the category that all listed skills of its module share. When the module has no listed skill, or they differ, it gets the module's name. When the category names a group, `new` also adds the skill to that group's manifest, so `validate` passes right after it. `--category` still wins. `new` refuses the reserved name `groups` and a name that any marketplace entry already has, a group's included, before it writes anything.

### D5. Catalogs

- **Claude marketplace.** A group entry is published like a skill entry, with `path` `groups/<name>`. The dependencies travel in the manifest on the built tag.
- **OpenCode.** For each group, `opencode/groups/<group>/index.json` has the format of the full index with the group's skills only, and `opencode/groups/<group>/<skill>/` holds the same bytes as `opencode/<skill>/`. The files are copied because OpenCode resolves every file below its index URL and rejects `..`.
- **Index page.** One section per group, in marketplace order: name, description, install command, OpenCode URL and the table of its skills. Skills in no group follow under "Other skills". With no group at all, the page keeps its single table. The settings snippet keeps listing skill plugins only.

### D6. The built tag carries the groups

`publish-built.mts` copies `groups/` from the checked-out release commit to the temporary repository next to `skills/`, and its check that every file was committed covers both. The copy is taken as it is: nothing in it is built, and it does not go through `dist/`. A checkout without `groups/` gives the tree it gives today.

## Risks / Trade-offs

- [A member cannot be disabled alone while its group is enabled] → the README says to install the skills singly instead.
- [Uninstalling a group leaves its members] → the README names `claude plugin prune`.
- [An older Claude Code does not add a new member on update] → `claude plugin install <group>` again installs it; the README names 2.1.319.
- [Skill files are on Pages twice] → they are small text and scripts, and the build checks the stamp of both copies.
- [A group is renamed later] → the marketplace's `renames` map covers it; nothing is needed now.

## Migration Plan

None for users: existing entries keep their names and sources. The groups appear with the next release. A Pages redeploy of an older release uses that release's own scripts, so it is unaffected. To roll back, revert the change and release; adding the four names to `renames` as `null` then clears them from users' settings.
