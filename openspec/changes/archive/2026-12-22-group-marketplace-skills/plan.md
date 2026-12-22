Planning: detailed

# Skill Groups in the Marketplace Implementation Plan

> **For agentic workers:** implement this plan task by task with superpowers:executing-plans. Execution is `direct` (`brainstorm.md`, Work decisions). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user install a set of related skills with one command (Claude Code) or one URL (OpenCode).

**Architecture:** A group is a marketplace plugin whose manifest `groups/<group>/.claude-plugin/plugin.json` only depends on skill plugins. The skills' `category` decides membership, and `validate` keeps the manifest equal to it. `build-pages` and `publish-built` carry the groups into the released catalogs and the built tag.

**Tech Stack:** Node 26 `.mts` scripts without a build, `node:test`, Biome, Claude Code CLI.

**Spec:** `openspec/changes/group-marketplace-skills/` — `design.md` (D1 to D6) and `specs/`.

## Global Constraints

- Functions stay under a cognitive complexity of 15 and 80 lines; never suppress or raise a limit.
- Unit tests start no outside program and never assert on wall-clock time.
- No new dependency. No `version` in `.claude-plugin/marketplace.json` or in a group manifest.
- Names sort by code unit (`<`), never by locale, as the scripts already do.
- Existing messages, exit codes and the summary line of `validate` stay as they are.
- No file under `modules/`, `dist/` or `.agents/harness/` changes.
- JSON is written with two spaces and a trailing newline.
- Commits follow Conventional Commits and end with the session's attribution line.

## Review Focus

1. A skill's category changes but the manifest does not: `validate` names the manifest and lists the expected members (Task 1).
2. A manifest that is valid JSON but not an object, or whose `dependencies` is not a list: a finding, not a crash (Task 1).
3. `new` fails a check: neither the marketplace nor a manifest changes (Task 2).
4. A repository or release without groups: the same catalogs, index table and built tree as today (Tasks 3 and 4).
5. A group description with `&` or quotes: escaped on the index page (Task 3).

## Order and intermediate states

Tasks 1 to 4 teach the scripts about groups while the repository has none, so every existing test keeps passing. Task 5 adds the real groups; before Task 3 and Task 4 they would be published from a path that does not exist. Task 6 documents what Task 5 added. Nothing is released from the branch.

| File | Responsibility |
|---|---|
| `scripts/skills/groups.mts` (new) | What a group is: read, check and extend it |
| `scripts/skills/groups.types.mts` (new) | The `Group` type |
| `scripts/skills/validate.mts` | Sends group entries to `groups.mts` |
| `scripts/skills/new.mts` | Picks the category, extends the group |
| `scripts/skills/pages.mts` | Group entry, group catalogs, grouped index |
| `scripts/publish-built.mts` | `groups/` in the built tag |
| `tests/support/skills-repo.mts` | `writeGroups` for the fixtures |

---

### Task 1: Group rules and `validate` (tasks.md 1.1)

**Files:**
- Create: `scripts/skills/groups.mts`, `scripts/skills/groups.types.mts`, `scripts/skills/groups.test.mts`
- Modify: `scripts/skills/validate.mts` (`checkDuplicates` area, `checkEntry`, `checkMarketplace`), `tests/support/skills-repo.mts`
- Test: `scripts/skills/validate.test.mts`

**Interfaces — produces:**

```ts
// groups.types.mts
export type Group = { name: string; description: string; skills: string[] };

// groups.mts
export const GROUPS_REL = 'groups';
export function groupManifest(name: string): string; // 'groups/<name>/.claude-plugin/plugin.json'
export function isGroupEntry(entry: { source?: unknown }): boolean; // a string source starting './groups/'
export function marketGroups(market: any): Group[]; // entry order; skills sorted by name
export function checkGroups(root: string, market: any, errors: string[]): void;
export async function addToGroup(root: string, category: string, skill: string): Promise<void>; // used in Task 2

// tests/support/skills-repo.mts
/** Adds each group's folder, manifest and entry, and sets its members' category. */
export async function writeGroups(root: string, groups: Record<string, string[]>): Promise<void>;
```

`writeGroups` gives each entry the description `<name> test group.`, appends it after the skill entries and writes sorted `dependencies`.

- [ ] **Step 1: Write the failing tests.** In `groups.test.mts`:
  - `marketGroups lists members by category, sorted`: entries `b` and `a` with category `g`, `c` with category `other`, and the group `g` give `[{ name: 'g', description: 'g test group.', skills: ['a', 'b'] }]`.
  - `marketGroups of a marketplace without groups is empty`: `[]`, also for `{}`.
  - `isGroupEntry` is true for `./groups/g`, and false for `./modules/demo/skills/a`, an object source and a missing source.

  In `validate.test.mts`, with `makeRepo` skills `a` and `b` and `writeGroups(repo, { g: ['a', 'b'] })`:
  - `a valid group passes and is not counted as a skill`: code 0, lines `['2 skill(s), 0 error(s), 0 warning(s)']`.
  - one test per row of the D3 table. Each asserts code 1 and the full line `error: <message>`, with the message copied from D3. The group is `plugins[2]`. The wrong-source case uses `./groups/other`. The members case drops `b` from `dependencies` and expects the list `a, b`. The unsorted case `['b', 'a']` gives the same message.
  - `a manifest that is not an object is reported`: for the contents `[]`, `null`, `"x"` and `{"name":"g","dependencies":"a"}`, the finding is `must hold exactly 'name' and 'dependencies'` for the first three and the members message for the last.
  - `a manifest with a version is reported`: the `must hold exactly` message.
  - `a version in a group entry is reported`: today's `remove 'version'` message.
  - `a group does not list the skill of its name`: the skill folder `a` has no entry but a group `a` exists; the finding `modules/demo/skills/a/: not listed in …` is still reported.
  - `a group named like a skill is listed twice`: a group `a` gives today's `plugin 'a' is listed 2 times`.
- [ ] **Step 2: Run them.** `node scripts/unit-tests.mts scripts/skills/groups.test.mts scripts/skills/validate.test.mts` — expected: FAIL, `groups.mts` is not found.
- [ ] **Step 3: Implement `groups.mts` and the type.** `checkGroups` walks `market.plugins` with its index, so `<where>` matches `validate`'s own form. For a wrong source it still reads the manifest of the entry's `name`. When there are no members it reports only that and skips the comparison. A folder without an entry is found by listing the folders under `groups/`; a missing `groups/` is an empty list. `groups.mts` imports nothing from `validate.mts`, so there is no import cycle.
- [ ] **Step 4: Wire it into `validate.mts`.** `checkEntry` returns after the shared name, description and `version` checks for a group entry: move the skill-folder part into its own function to stay under the complexity limit, and keep today's order of findings for skill entries. Only a skill entry's name goes into `listed`, so a group cannot hide an unlisted skill. `checkMarketplace` calls `checkGroups` last. The reserved name `groups` is checked next to `checkDuplicates`.
- [ ] **Step 5: Run the command of Step 2.** Expected: PASS, the existing `validate` tests unchanged. Then `node scripts/skills.mts validate` still ends in `16 skill(s), 0 error(s)`.
- [ ] **Step 6: Commit** `feat(scripts): validate skill groups in the marketplace`, and tick 1.1.

### Task 2: `new` follows the module's group (tasks.md 1.2)

**Files:**
- Modify: `scripts/skills/new.mts`, `scripts/skills/groups.mts` (`addToGroup`), `scripts/skills.mts` (`dispatch`, `commands.new`, the `new` help), `tests/support/fixtures/skills-cli/new-help.out`
- Test: `scripts/skills/new.test.mts`, `scripts/skills.test.mts`

**Interfaces — consumes:** `addToGroup`, `marketGroups` and `writeGroups` from Task 1.
**Produces:** `newSkill(name, description, category: string | undefined, root, module, log?)`. `undefined` means `--category` was not given.

- [ ] **Step 1: Write the failing tests.** In `new.test.mts`, change the helper `run()`'s parameter to `category?: string`, since its default `'development'` would replace `undefined`; `scaffolds and lists` still gets `development`, from `beta`. The new tests pass no category unless named:
  - `a new skill joins the group its module's skills share`: module `demo` has `beta` in group `g`; adding `alpha` gives the entry category `g`, `dependencies` `['alpha', 'beta']`, and `validate` returns 0.
  - `a module without skills gives its own name`: module `demo` without skills gives category `demo`.
  - `a module whose skills differ gives its own name`: two skills of `demo` with categories `x` and `y` give `demo`.
  - `an explicit category wins and joins its group`: category `g` for a skill in a module outside the group adds it to the manifest of `g`.
  - `a refused skill changes no manifest`: the name `Bad_Name` with category `g` leaves the marketplace and the manifest byte for byte equal.
  - `a name that is reserved or taken by a plugin is refused`: `groups` gives `error: skill name 'groups' is reserved: the OpenCode group catalogs use opencode/groups/`, and `g`, an existing group, gives `error: a plugin named 'g' is already in .claude-plugin/marketplace.json`; both exit 1 and write nothing.

  In `skills.test.mts` the `the default category` row expects what `scaffoldRepo` gives by the rule: the category its `planning` skills share, else `planning`.
- [ ] **Step 2: Run them.** `node scripts/unit-tests.mts scripts/skills/new.test.mts scripts/skills.test.mts` — expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `dispatch` passes `--category` through without a default. `new.mts` finds a module's listed skills by the prefix `./modules/<module>/skills/` of `source`. `addToGroup` does nothing when the category has no manifest; else it adds the name, sorts and writes. The help line becomes `  --category CATEGORY  default: the category the module's skills share`; update the fixture to match.
- [ ] **Step 4: Run the command of Step 2.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(scripts): put a new skill into the group of its module`, and tick 1.2.

### Task 3: Catalogs and index page (tasks.md 2.1)

**Files:**
- Modify: `scripts/skills/pages.mts` (`claudeMarketplace`, `tableRows`, `claudeSettings`, `indexPage`, `writeCatalog`, the `checkStamps` call), `scripts/skills.mts` (`TOP_HELP`: the `validate` paragraph also names the group entries, the `new` paragraph the group's manifest, and the `build-pages` paragraph `opencode/groups/<group>/`), `tests/support/fixtures/skills-cli/help.out`
- Test: `scripts/skills/pages.test.mts`

**Interfaces — consumes:** `marketGroups`, `isGroupEntry`, `GROUPS_REL`, `writeGroups`. The exported signatures of `pages.mts` stay as they are.

- [ ] **Step 1: Write the failing tests.** The repository has skills `a`, `b` and `c`, and `writeGroups(repo, { g: ['a', 'b'] })`; the build is `build('0.2.0', out, 'o/r', repo)`.
  - `publishes a group from groups/<name>`: the `g` entry deep-equals `{ name: 'g', description: 'g test group.', category: 'g', version: '0.2.0', source: { source: 'git-subdir', url: 'https://github.com/o/r.git', path: 'groups/g', ref: 'dist-v0.2.0' } }`.
  - `writes one OpenCode catalog per group`: `opencode/groups/g/index.json` lists exactly `a` and `b` with version `0.2.0`; each listed file has the bytes of its copy under `opencode/`; `opencode/index.json` lists `a`, `b`, `c` and no `g`.
  - `the index shows the skills by group`: the page has `<h2>g</h2>`, `claude plugin install g@test-marketplace` and `https://o.github.io/r/opencode/groups/g/`; `c` comes after `<h2>Other skills</h2>`; the settings snippet has `a@test-marketplace` and not `g@test-marketplace`.
  - `the index escapes a group description`: the description `R&D "set"` appears as `R&amp;D &quot;set&quot;`.
  - `a repository without groups keeps its single table`: no `Other skills`, one `<table>`, and no `opencode/groups` folder.
- [ ] **Step 2: Run them.** `node scripts/unit-tests.mts scripts/skills/pages.test.mts` — expected: the first four FAIL.
- [ ] **Step 3: Implement.** Split `writeCatalog` into a function that writes one catalog (`dir`, its skills) and call it for `opencode` and for each `opencode/groups/<name>`. Run `checkStamps` on each. When every skill is in a group, leave "Other skills" out.
- [ ] **Step 4: Run** `node scripts/unit-tests.mts scripts/skills/pages.test.mts scripts/skills.test.mts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(scripts): publish skill groups in the release catalogs`, and tick 2.1.

### Task 4: Built tag (tasks.md 2.2)

**Files:**
- Modify: `scripts/publish-built.mts` (`commitBuild`, `assertAllCommitted`, the file comment)
- Test: `scripts/publish-built.test.mts`, `tests/integrations/scripts/publish-built.test.mts`

**Interfaces — consumes:** `GROUPS_REL`.

- [ ] **Step 1: Write the failing tests.** Unit, with `groups/g/.claude-plugin/plugin.json` written into the harness root:
  - `the built commit carries the groups`: `addSnapshot` is `['groups/g/.claude-plugin/plugin.json', 'skills/alpha/SKILL.md', 'skills/alpha/assets/tool.mjs']`.
  - `a group file git did not commit fails the step`: with only the two skill files tracked, code 1, stderr names the manifest, nothing is pushed.

  The existing `push` test covers a checkout without groups. If the harness's `filesUnder` skips dotfiles, let it list them.

  Integration: add the same manifest to `writeFixtureFiles`, and assert that a clone of the built tag holds it with the same bytes and that `git ls-tree` has no path outside `skills/` and `groups/`.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts scripts/publish-built.test.mts`. Expected: the two new tests FAIL.
- [ ] **Step 3: Implement.** Copy `groups/` when the release checkout has it; `assertAllCommitted` compares the files of both folders that exist in the temporary repository.
- [ ] **Step 4: Run** the unit test again, then `node scripts/build.mts && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/publish-built.test.mts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(scripts): carry the skill groups in the built tag`, and tick 2.2.

### Task 5: The four groups (tasks.md 3.1)

**Files:**
- Create: `groups/{harness-onboarding,harness-daily,feature-planning,board-runs}/.claude-plugin/plugin.json`
- Modify: `.claude-plugin/marketplace.json`
- Test: `tests/integrations/scripts/skills.test.mts`

Members are those of the spec, Requirement: Skill groups. Group entries sort in with the skills by name, as `new` sorts. The descriptions are:

| Group | Description |
|---|---|
| `harness-onboarding` | `Audit a repository's agent harness and set up its tools and spec-driven development. Installs harness-audit, harness-setup and superspec-setup.` |
| `harness-daily` | `Work in a repository whose agent harness is already set up. Installs the six agent-harness-* skills.` |
| `feature-planning` | `Turn a large feature into an RFC, milestones and PR-sized tasks on a tracker. Installs feature-rfc, rfc-breakdown, milestone-breakdown and task-publishing.` |
| `board-runs` | `Run the tasks of a GitHub Project board unattended. Installs project-conductor and task-run.` |

The marketplace's own `description` becomes `Agent Skills for agentic software development. Each skill is installable as its own plugin, and a group installs a set of related skills.`

- [ ] **Step 1: Change the integration tests first.**
  - `assertStampedCatalog` skips the folder `groups`, and is called once more for each folder under `opencode/groups/`.
  - `the stamped catalog skills pass validate` copies `opencode/<name>` for skill entries only, and copies `groups/` from the checkout into the temporary repository.
  - New: `build-pages publishes the four groups of this repository`. The map from group to members, read from `opencode/groups/*/index.json`, deep-equals the four sets of the spec, and `skill-authoring` is in none.
- [ ] **Step 2: Run** `node scripts/build.mts && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/skills.test.mts`. Expected: the new test and the tests that now read `groups/` or `opencode/groups/` FAIL until Step 3.
- [ ] **Step 3: Add the manifests and entries**, set each skill's `category` to its group, and `skill-authoring`'s to `skill-authoring`.
- [ ] **Step 4: Run** the command of Step 2, `node scripts/skills.mts validate` (`16 skill(s), 0 error(s)`) and `claude plugin validate .` (passes; a missing-author warning is expected). Expected: PASS.
- [ ] **Step 5: Commit** `feat: group the skills in the marketplace`, and tick 3.1.

### Task 6: Documentation (tasks.md 3.2)

**Files:** Modify `README.md`, `AGENTS.md`

- [ ] **Step 1: README, Skills.** Replace the one table by one short table per group, under a heading with the group's name and a sentence on when to install it, then "Single skills" with `skill-authoring`. Keep each row's text. State no counts.
- [ ] **Step 2: README, Install.** Claude Code: `claude plugin install feature-planning@agentic-development-skills` installs a group. Add that a member cannot be disabled while its group is enabled (install the skills singly for that), that uninstalling a group keeps its members until `claude plugin prune`, and that a member added in a later release arrives with the group's update from Claude Code 2.1.319 on, and otherwise by installing the group again. OpenCode: the URL `https://raidenyn.github.io/agentic-development-skills/opencode/groups/feature-planning/`, used instead of the full URL, and several may be listed. Give it as inline text: a test in `scripts/skills.test.mts` allows one `json` block with a `skills` key under Install. Both forms work from the first release that has the groups.
- [ ] **Step 3: README, the rest.** Repository layout gets a row for `groups/<group>/` (a plugin that installs a set of skills) and a corrected `.claude-plugin/marketplace.json` row. "Adding a skill" says that `new` puts the skill into its module's group. "Running a release" says that the built tag also holds the groups.
- [ ] **Step 4: AGENTS.md, Conventions.** The source bullet becomes: `Marketplace entry source is ./modules/<module>/skills/<name>, or ./groups/<name> for a group. Every skill has exactly one entry, and every other entry is a group.` Add one bullet and no more, because the instruction-file lint caps the file's length: a skill's `category` names its group, and the group's `groups/<name>/.claude-plugin/plugin.json` lists exactly those skills. Workflow step 1 adds the row to the Skills table of the skill's group.
- [ ] **Step 5: Run** `node scripts/unit-tests.mts scripts/skills.test.mts`, `pnpm run format`, `pnpm run lint`, `node .agents/harness/instruction-files/cli.mjs lint` and `node .agents/harness/hooked-rules/cli.mjs pointers --check`. Expected: all pass, and only the two files changed.
- [ ] **Step 6: Commit** `docs: show the skill groups and how to install them`, and tick 3.2.

### Task 7: Proof (tasks.md 4.1)

- [ ] **Step 1: Build a local release.** In a scratch folder outside the repository: run `build-pages --version 0.0.1 --out <scratch>/site`; make a git repository that holds `dist/skills` as `skills/` and `groups/`, committed and tagged `dist-v0.0.1`; copy `site/claude/marketplace.json` to `<scratch>/market/.claude-plugin/marketplace.json` with every source `url` replaced by the `file://` URL of that repository.
- [ ] **Step 2: Install from it** with `CLAUDE_CONFIG_DIR=<scratch>/cfg`: `claude plugin marketplace add <scratch>/market`, then `claude plugin install feature-planning@agentic-development-skills`. Expected: `(+ 4 dependencies: …)`, and `claude plugin list` shows the group and its four skills enabled. Repeat for the other three groups, expecting 3, 6 and 2 dependencies. Keep the output for `verify.md`, then delete the scratch folder.
- [ ] **Step 3: Run** `pnpm run check`. Expected: PASS.
- [ ] **Step 4: Tick 4.1 and commit** `chore: record the skill group proof`.
