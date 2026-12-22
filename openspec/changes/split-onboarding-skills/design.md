## Context

The approach, its evidence and the owner's choice (option A, one `harness-setup` skill) are in
`brainstorm.md`; the what and why are in `proposal.md`. Today six `agent-harness-*` skills each carry
setup text, and five of them ship their tool under `assets/<tool>/`, because `scripts/build.mts`
(`toolPlan`) puts a tool's build into the skill its `module.json` entry names and requires that skill to
be in the tool's own module. Constraints that bind the work are listed in the brainstorm's Outcome:
AGENTS.md Conventions and Node code rules, the module boundary checks, the function size limits, the
release bump rule and "Docs: purpose over mechanics".

## Goals / Non-Goals

**Goals:**

- Setup, update and remove text for the six harness modules lives only in `harness-setup`.
- The five harness tools build to `dist/skills/harness-setup/assets/<tool>/`.
- The `agent-harness-*` skills keep their names and hold only day-to-day text.
- `harness-audit` hands off to the onboarding skills after its read-only report.
- `modules/crossings.json` loses exactly the three `assembled onboarding skill` entries.

**Non-Goals:**

- Renaming any existing skill, or splitting `project-conductor`, `skill-authoring` or `superspec-setup`.
- #25's work: per-finding skill names in the audit, the placement test, the outdated-copy report, the audit rename.
- Changing tool behaviour beyond the three install hints, or re-pinning `.agents/harness/`.
- Removing the two crossings owned by other changes.

## Decisions

### D1. Where a tool's skill may live

`toolPlan` accepts `entry.skill` when the skill folder is in the tool's own module **or** in a module
whose `uses` lists the tool's module directly. It finds the owning module through the same skill-folder
scan the build already does (`skillFolders`), and its error names both checks when neither holds. Direct
`uses` mirrors the skill-text rule, which also counts only direct `uses`; `onboarding` uses every module,
so the five tools may name `harness-setup`. Rejected: an `onboarding`-side list of tools it ships (a second
source of truth next to `tools.<tool>.skill`), and allowing any module (would let a tool ship from a skill
that cannot name it).

`pnpm run check:modules` needs no new rule: the manifest check already accepts any string, and the build
rule is the enforcement. A unit test in `scripts/build.test.mts` covers the accepted case (skill in a module
that uses the tool's module) and the rejected case (skill in a module that does not).

### D2. No path names the old skills

Paths that hard-code a skill name are derived from the manifests instead of being renamed:

- `RULES_DIR` in `scripts/build.mts` becomes the `assetsDir` of the `hooked-rules` tool plan plus `/rules`.
  `collectRules` takes it as a parameter (`collectRules(root, set, tolerant, rulesDir: string | null)`), its
  caller passing the `readTools` plan whose `tool === 'hooked-rules'`, or `null` when there is none. With
  `null`, `collectRules` raises `BuildError` ("no hooked-rules tool to ship <file>") at the first rule file
  it meets, and tolerant mode skips the rules. The direct `collectRules` tests in `scripts/build.test.mts`
  pass `rulesDir` explicitly; the `outputSources` rules test gives its fixture a full hooked-rules tool
  (manifest entry, `modules/hooked-rules/src/hooked-rules/`, the target skill's `SKILL.md`); a new unit test
  covers the `null` error. The comment above `collectRules` stops naming the old path.
- `COMMITS_CLI` in `scripts/affected.mts` becomes the built `cli.mjs` of the `commits` tool, read from the
  manifests the way `moduleToolDirs` already does. Since it feeds the module-level `RUNTIME_EDGES`, that list
  becomes a function of the `ModuleSet`, built where the index has it; with no commits tool or an invalid
  manifest the other edges stay and this one is dropped.
- `tests/support/assets.mts` builds each `ASSETS` path from the tool's manifest entry, not a literal skill:
  it reads `modules/<module>/module.json` with `node:fs` and `JSON.parse` and takes `tools.<tool>.skill`
  (Node built-ins only, so shipped-tool tests keep running on Node 24).

Tests that assert a concrete built path use `harness-setup` where the path is the subject of the test, and
the manifest where it is not. Known files: `scripts/build.test.mts`, `scripts/affected.test.mts`,
`scripts/verify.test.mts`, `scripts/harness-pin.test.mts`, `tests/integrations/scripts/verify.test.mts`,
`tests/integrations/scripts/publish-built.test.mts`, `tests/integrations/scripts/harness-pin.test.mts`,
`tests/integrations/scripts/skills.test.mts`.

`harness-pin.test.mts` and `publish-built.test.mts` under `tests/integrations/scripts/` copy the real
manifests of a few modules into a fixture, and those manifests will name `harness-setup`. The fixture adds a
stub `modules/onboarding/`: a `module.json` whose `uses` lists only the copied modules, with no `misplaced`
entry and no spec, and a small `skills/harness-setup/SKILL.md`.
In `harness-pin.test.mts`, the release that lacks the verify gate removes only that tool's folder under
`assets/`, since the skill folder now holds the hook runtime too.

Afterwards no file under `scripts/`, `tests/` or
`modules/*/tests/` names one of the five old tool skills (`agent-harness-hook-runtime`, `-verify-gate`,
`-hooked-rules`, `-commits`, `-instruction-files`) as the home of a tool's assets, whether as a joined path,
path segments or a bare name, except: self-contained manifest fixtures in `build.test.mts`,
`affected.test.mts` and `scripts/modules/manifest.test.mts`, and the release fixtures in `scripts/harness-pin.test.mts`,
which keep the old layout on purpose as the "an older release still pins" case. The search is

```sh
grep -rnE "agent-harness-(hook-runtime|verify-gate|hooked-rules|commits|instruction-files)(/assets|['\"], *['\"]|['\"])" scripts tests modules/*/tests modules/*/src
```

It also finds uses of the names that are no asset home and stay: the plugin id (`opencode-adapter.mts` and its
test), skill names and skill paths (`tests/integrations/hooked-rules/delivery.test.mts`,
`scripts/modules/skill-text.test.mts`) and the day-to-day skills' own unit tests.

### D3. Layout of `harness-setup`

```
modules/onboarding/skills/harness-setup/
  SKILL.md                    when to use, install order, shared install/update/remove rules, trust warning
  references/hook-runtime.md  Onboard, Update, Remove
  references/verify-gate.md   Onboard, Update, Remove
  references/hooked-rules.md  Onboard, Update, Remove
  references/commits.md       Onboard, Update, Remove
  references/instruction-files.md  Onboard, Update, Remove
  references/telemetry.md     Onboard (no tool, so no Update or Remove)
```

- `SKILL.md` gives the order: hook-runtime first; then verify-gate, hooked-rules, commits and
  instruction-files in any order the user picked; telemetry after hook-runtime. It holds once what every
  tool's update shares (replaces a copy that matches its lock, refuses on an edited, missing or extra
  file, `install` refuses a different version), so the references keep only what is particular to a tool.
- Each reference runs commands as `node <skill>/assets/<tool>/cli.mjs …`, where `<harness-setup>`
  is the installed skill folder.
- Each reference names the day-to-day skill to read for the settings and checks it sets up ("see the
  `agent-harness-commits` skill, section Config"), in words, never as a link: the link rule counts a link
  into another skill folder as a crossing.
- The description starts "Use when" and covers onboarding, updating or removing any of the six harness
  modules, and the install order; it does not repeat each day-to-day skill's working triggers.
- The contributor paragraphs ("In the skill's own source repo, `assets/<tool>/` is generated …") are
  dropped: AGENTS.md and the hooked rule `repo-harness-tools` already say it.

### D4. What stays in a day-to-day skill

The proposal's Boundary is the rule. Beyond the three sections, it also covers body text: When to use
bullets about installing, updating, removing or wiring are dropped; install-prerequisite paragraphs
(hooked-rules "The hook runtime must be installed first, at 0.8.0 …", verify-gate "The gate's install
refuses without it") keep only what explains a refusal an agent may see at run time; the Telemetry sections
of hook-runtime and verify-gate name `agent-harness-telemetry` for host wiring and metric definitions,
without "onboarding a repository".

Text inside a moved section that explains how an *installed* tool behaves stays, or is repeated, in the
day-to-day skill, because an agent meets it at work. Each of the five tool skills has a `## Check` section
with `node .agents/harness/<tool>/cli.mjs check` and what makes it fail (commits has one today). The table
names the rest. Applied per skill:

| Skill | Moves to `harness-setup` | Stays |
|---|---|---|
| hook-runtime | Onboard (with its "run the verify-gate Onboard" step), Update, Remove, setup When-to-use bullets | the rest; lines 8 and 102 name the verify gate in words, not its skill, so the crossing goes; line 102 points to the installed `.agents/harness/verify-gate/` (`handler.mjs`, `tool.json`) as the reference and drops the install clause. `## Check` includes the timeout drift of hook entries. Kept: the restart notice after a changed timeout, that `AGENT_HARNESS_SEND_BUDGET_MS` is for tests only, `AGENT_HARNESS_TRACE`, the `capabilities` command, and the `hook ... failed` and `was not loaded` notices |
| verify-gate | Onboard, Update, Remove, setup When-to-use bullets | the rest, its config keys and the one command; `## Check` says it fails until `command` is set; the trace outcomes (`no-change`, `ran`, `contended`, `edit-skipped`) and `cli.mjs run` by hand |
| hooked-rules | Onboard, Update, Remove, setup When-to-use bullet | rule files, config, gates, `references/head-review.md` (CLI call and workflow) and `references/function-size-rule.md`; `## Check` has `check` and `pointers --check`; the handler-failure paragraph that today follows Remove ("A handler failure never blocks the host …"); that OpenCode loads handlers once per process; how to write the pointer block after a rule changes; the `opsx:` entry error with its OpenSpec 2 replacement; "keep each body short" |
| commits | Onboard (install, hook line, PR-title workflow, CI range, and the per-repository starting points with the veles-android and line-mcp sections and the differences paragraph), Update, Remove, setup and wiring When-to-use bullets; the `commit-validation` delta moves the starting-point requirement to `harness-setup` | What it checks, Lint output, Check; Onboard step 2's settings table, with its paragraph on config errors, becomes `## Config` |
| instruction-files | Onboard, Update, Remove, setup When-to-use bullet | What it checks, Config, Lint output; a new `## Check` |
| telemetry | "Onboard a repository", the onboarding When-to-use bullet | Host wiring, Check it works, When nothing is sent, Reference (without the two skill names) |

Each description drops its setup triggers ("onboarding, updating or removing …", "wiring its git hook,
PR-title workflow or CI range check") and keeps its working ones. Each skill keeps its untrusted-checkout
warning. No day-to-day skill names `harness-setup`; where a reader needs to know, a sentence says that
setup and updates come from the onboarding module.

### D5. The audit hand-off

`harness-audit` gets one last Procedure step after "Report": **Offer setup.** It lists the setup targets
that would cover the report's TODOs, each with the TODO IDs it covers, asks the user which to set up, and
hands the picked ones to the skill of each target: the `harness-setup` targets first, in its install order,
then `superspec-setup` last, because its reminder step checks whether hooked-rules is installed. The audit itself still installs
nothing. Names are in words, never links into the onboarding skills.

The map goes to `references/setup-modules.md` of `harness-audit`, so `SKILL.md` stays under about 500
lines. It has one row per setup target, and nothing else is offered. The starting map (the implementer
may add an ID when the target covers a part of its `What` or `Add` that the row can name, and lists any addition in the PR):

| Target | Set up by | Items and the part covered |
|---|---|---|
| `hook-runtime` | `harness-setup` | D2: runs hook handlers on each lifecycle event; I6: one set of handlers for every host |
| `verify-gate` | `harness-setup` | C1: the agent hooks run the repository's verify command on edits, ticked tasks and turn end (writing the command, pre-commit and CI stay with the repository); C5: tells the command which rung to run by trigger; D2: the turn-end gate |
| `hooked-rules` | `harness-setup` | C15: delivers the notice of step 3; C16: the agent-side gate of step 1; D2: delivers a rule as a one-time denial before a matching command (it is no block list) |
| `instruction-files` | `harness-setup` | A1: checks the root file's line cap and required lines; A2: checks that each listed folder has its file |
| `telemetry` | `harness-setup` | H3: host and harness records to one receiver |
| `commits` | `harness-setup` | none |
| Superspec | `superspec-setup` | B1: one `openspec/` tree with one workflow, validated once at setup (the CI step stays with the repository); B2: tasks carry an independently verifiable outcome; B3: apply works test-first; B4: the ship flow archives the change before the merge |

B5, B6 and B7 have no target: `superspec-setup` sets up none of their parts. Each item is listed by its own ID,
never as a range, so the unit test can check that every item has a named part. Most targets cover part of an
item, so the map has the last column, the step shows that part with
the TODO ID, and the rest of the TODO stays for the repository to do.

A target with no item is never offered by the step (no TODO it would cover); the step ends with one line
saying that `harness-setup` also sets up the commits checker on request.

`planning`, `execution`, `skill-authoring` and `superspec-guards` are not offered: no onboarding skill sets
them up (the guards come with `superspec-setup`). A unit test in `modules/onboarding/tests/unit/` checks
that each row set up by `harness-setup` names a folder under `modules/` (Superspec is no module), each row's skill exists under
`modules/onboarding/skills/`, and each item ID exists in the checklist, parsing the IDs from both
`harness-audit/SKILL.md` and `references/state-evaluation-automation.md`; only the `commits` row may have
no items.

### D6. Tool messages, rules and versions

- `NO_RUNTIME` in the hooked-rules and verify-gate CLIs: "… install hook-runtime first, with the
  harness-setup skill." `RUNTIME_OLD` in hooked-rules: "hooked-rules needs hook-runtime 0.8.0 or newer;
  update it first, with the harness-setup skill." The hooked-rules integration test follows; the verify gate's test
  "install refuses without hook-runtime" matches only the word hook-runtime today, so it is extended to the
  full message for the "Runtime missing" scenario.
- `harness-read-only` (`modules/hooked-rules/rules/`) and `.agents/hooked-rules/repo-harness-tools.md` add
  `harness-setup` and `harness-setup:harness-setup` to `skills`; no existing entry is removed.
- `tool.json` versions: hooked-rules and verify-gate get a minor bump. Hooked-rules has two reasons, each
  enough alone: its message change and the edited shipped rule, which is built into its assets.
  The other three tools change only where they are built, so their bytes and versions stay.

### D7. Manifests, catalogs, docs

- The five `module.json` tool entries set `skill: "harness-setup"`. `modules/onboarding/module.json` adds the
  spec `harness-setup-skill` and its description names harness tool setup. `node scripts/modules.mts map`
  regenerates the `modules/*/AGENTS.md` blocks; the root `AGENTS.md` module line and the hand-written scope
  of `modules/onboarding/AGENTS.md` ("Owns the `harness-audit` and `superspec-setup` skills") are edited by
  hand.
- `modules/crossings.json` drops the three `assembled onboarding skill` entries; `check:modules` must then
  report no stale or new crossing.
- `.claude-plugin/marketplace.json` gets one `harness-setup` entry, and the six `agent-harness-*` entries
  get descriptions matching their new `SKILL.md` descriptions (the catalogs publish the marketplace text);
  the `harness-audit` entry adds that it hands off to setup; README gets a Skills row and a short
  note that setting up or updating a harness tool needs `harness-setup`.
- The tests that require setup headings in a day-to-day skill
  (`modules/commits/tests/unit/agent-harness-commits.test.mts`,
  `modules/instruction-files/tests/unit/agent-harness-instruction-files.test.mts`) move those checks to
  `modules/onboarding/tests/unit/harness-setup.test.mts`. The map test of D5 is
  `modules/onboarding/tests/unit/harness-audit.test.mts`. The verify gate selects a unit test by the skill's
  name, so the "no setup headings, no `harness-setup`, has `check`" assertions sit in each day-to-day
  skill's own `modules/<module>/tests/unit/agent-harness-*.test.mts`, new for hook-runtime, verify-gate and
  hooked-rules.
- A delta cannot change a spec's Purpose, so a task edits these by hand in `openspec/specs/`, before the archive:
  `instruction-file-check` ("onboarding, update and remove guidance"), `commit-message-convention`
  ("the copied agent-harness-commits checker"), `telemetry-guidance` ("onboard a repository in the right
  order") and `harness-tool-install` ("the skills' onboarding text").

## Risks / Trade-offs

- [Users of an `agent-harness-*` skill who ran `install`/`update` from its folder find no `assets/` after
  upgrading] → the release is major (`!`), README names `harness-setup`, and the tool messages name it.
- [Installed copies in target repos record a version, not a skill path] → nothing to migrate; `update`
  from `harness-setup` replaces a copy that matches its lock as before.
- [One skill now ships five tools, so a repo that wants only the commits checker installs all five
  tools' assets] → accepted by the owner's choice; assets are small and only copied on `install`.
- [A future tool in a module that `onboarding` does not use cannot ship from `harness-setup`] →
  `onboarding` uses every module by design; D1's error says why.
- [The audit's module map drifts from the modules or the checklist] → the D5 unit test.

## Migration Plan

1. One pull request, title with `!`. The release publishes `harness-setup` with the five tools' assets
   and the slimmer `agent-harness-*` skills.
2. A repo that already has the tools installed needs nothing until it updates; then it installs
   `harness-setup` and runs `update` from it.
3. This repository keeps `.agents/harness/` at its pin; a later `node scripts/harness-pin.mts <version>`
   reads the tools from `harness-setup` without a change (`findBuiltTool` scans every skill).
4. Rollback: revert the pull request; older releases stay pinnable.

## Open Questions

None.
