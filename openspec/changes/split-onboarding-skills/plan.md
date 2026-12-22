Planning: detailed

# Split onboarding skills from day-to-day skills: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One `harness-setup` skill installs, updates and removes the harness modules and ships their five tools; the six `agent-harness-*` skills keep only day-to-day text; `harness-audit` offers setup after its report.

**Architecture:** The build learns that a tool may ship from a skill of a module that uses the tool's module, and nothing hard-codes the old homes any more. Then the setup text moves into `modules/onboarding/skills/harness-setup/`, the manifests point the five tools there, and messages, rules, audit and docs follow.

**Tech Stack:** Node 26 for repo scripts (Node 24 for shipped tools), strict erasable TypeScript (`.mts`), `node:test`, Biome, pnpm.

**Spec:** `design.md` (D1 to D7) and `specs/` in this folder. Read both; this plan names the decisions by their D number and does not repeat the D4 and D5 tables.

## Global Constraints

- Work only on branch `refactor/206-split-onboarding-skills-from-day-to-day`; push only in the ship flow.
- Never edit `dist/` or `.agents/harness/` by hand; do not run `harness-pin` (the pin stays at 2.0.0).
- No new dependency. No function over 15 cognitive complexity or 80 lines; never raise a limit.
- `SKILL.md` under about 500 lines; descriptions start with "Use when", at most 1024 characters, no `<` or `>`.
- Day-to-day skills never contain `harness-setup`. No file of `harness-setup` or `harness-audit` links into another skill's folder; other skills are named in words.
- `tool.json`: `hooked-rules` 0.16.0 → 0.17.0, `verify-gate` 0.7.1 → 0.8.0, no other tool changes version.
- Commits follow Conventional Commits. The pull request title is `refactor!: move harness setup and the tools into one harness-setup skill` (72 characters; `!` makes a major release).

## Order and intermediate states

- Task 1 comes first: it changes no output (`dist/` stays byte for byte the same) and lets Task 3 happen.
- Tasks 2.3 and 2.4 share one commit, which also carries the day-to-day tests written in 2.1. Between Task 2 and Task 3 the setup references name `<skill>/assets/<tool>/`, which the build writes only from Task 3 on. That state exists on the branch alone and is never released.
- Tasks 3.1 and 3.2 share one commit: the manifests break the fixtures until those are moved.
- Tasks 4 and 5 need Task 3 and do not depend on each other. Task 6 is last.
- The verify gate runs at a ticked task and at a turn end and blocks while tests fail. The day-to-day tests stay red from 2.1 until 2.4, so tick 2.1 to 2.4 together after the 2.4 commit, do not end a turn in between, and elsewhere finish a red-green pair before ending a turn.

The single-file unit runner is `node scripts/unit-tests.mts <file>`. The integration runner, called INTEGRATION below, is `node scripts/build.mts && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <globs>`.

## Review Focus

- A sentence an agent needs at work is lost in the move: each line removed from a day-to-day skill is accounted for (Task 2.3, step 4) and the notices are asserted (Task 2.1).
- A user asks for only the commits checker or the instruction-file check: `harness-setup` must not install the hook runtime (Task 2.1 asserts the text).
- A shipped rule with no tool to carry it: the build names the file and does not drop it silently (Task 1.2).
- `scripts/affected.mts` on a tree with an invalid or missing commits manifest: planning still works (Task 1.3).
- Someone still follows the old message or README line to an `agent-harness-*` skill: every such pointer names `harness-setup` (Tasks 4.1 and 6.1).

---

## Task 1: The build and the scripts stop assuming the old homes

**Files:**
- Modify: `scripts/build.mts`, `scripts/affected.mts`, `tests/support/assets.mts`
- Test: `scripts/build.test.mts`, `scripts/affected.test.mts`

**Interfaces:**
- Produces: `collectRules(root: string, set: ModuleSet, tolerant: boolean, rulesDir: string | null): Map<string, string>` and `runtimeEdges(set: ModuleSet): ReadonlyArray<readonly [string, readonly string[]]>` (exported from `scripts/affected.mts` for its test). `ASSETS` keeps its five getters.

### 1.1 Build rule (D1)

- [ ] **Step 1:** In `scripts/build.test.mts`, next to "a tool names a skill of another module" (which stays), add "a tool ships from a skill of a module that uses it": modules `base`, `commits({ commits: { skill: 'harness-setup', copy: [] } })` and `manifest('onboarding', { uses: ['commits'] })`, extra file `modules/onboarding/skills/harness-setup/SKILL.md`; assert `readTools(root)[0].assetsDir === 'dist/skills/harness-setup/assets/commits'`. Add "a module that reaches the tool's module only indirectly cannot ship it": `onboarding` uses `planning`, `planning` uses `commits`; `throwsBuild(() => readTools(root), 'commits', 'harness-setup')`.
- [ ] **Step 2:** Run `node scripts/unit-tests.mts scripts/build.test.mts`. Expected: the first new test fails with "names skill harness-setup".
- [ ] **Step 3:** In `toolPlan`, accept the skill when `modules/<owner>/skills/<skill>/SKILL.md` exists for the tool's own module or for a module whose `uses` includes it. Put the lookup in its own function, `shipsFrom(root: string, set: ModuleSet, module: string, skill: string): boolean`. The error reads: ``tool ${tool} names skill ${skill}, which neither ${module} nor a module that uses ${module} holds``.
- [ ] **Step 4:** Run the same command. Expected: all pass.

### 1.2 Rules folder (D2)

- [ ] **Step 1:** Run `node scripts/build.mts` and copy `dist/skills` to a fresh `mktemp -d` folder; keep its path for step 5.
- [ ] **Step 2:** In `scripts/build.test.mts`, pass `RULES_OUT` as the fourth argument in every direct `collectRules` call. Give the "outputSources includes rules" fixture a hooked-rules tool: manifest entry `{ 'hooked-rules': { skill: 'agent-harness-hooked-rules', copy: [] } }`, `modules/hooked-rules/src/hooked-rules/cli.mts` and `modules/hooked-rules/skills/agent-harness-hooked-rules/SKILL.md`. Add "a rule without a hooked-rules tool": `collectRules(root, set, false, null)` throws naming `no hooked-rules tool to ship modules/commits/rules/a.md`, and with `tolerant` true returns an empty map.
- [ ] **Step 3:** Run the test file. Expected: the new test fails.
- [ ] **Step 4:** Give `collectRules` the signature above, remove `RULES_DIR`, and in `outputSources` pass the `assetsDir` of the plan whose `tool` is `hooked-rules` plus `/rules`, or `null`. Call `readTools` once there. Reword the comment above `collectRules` so it names no skill.
- [ ] **Step 5:** Run the test file: all pass. Run `node scripts/build.mts` and `diff -r <copy> dist/skills`: no output.

### 1.3 Derived paths (D2)

- [ ] **Step 1:** In `scripts/affected.test.mts`, add "runtimeEdges takes the commits CLI from its manifest": call `loadModules` on a temporary tree built from the commits and hooked-rules fixture files that the `root2` tests use (its commits tool ships from `agent-harness-commits`); the edges of `scripts/skills/commit-msg.mts` are `['dist/skills/agent-harness-commits/assets/commits/cli.mjs']`. Add "runtimeEdges without a commits tool keeps the other edges": the same tree with `tools: {}` in the commits manifest; no edge from `scripts/skills/commit-msg.mts`, and the `supervisor.mts` edge is present.
- [ ] **Step 2:** Run `node scripts/unit-tests.mts scripts/affected.test.mts`. Expected: fails, `runtimeEdges` is not exported.
- [ ] **Step 3:** Replace `RUNTIME_EDGES` and `COMMITS_CLI` with `runtimeEdges(set)`, reading `set.modules.get('commits')?.tools.commits?.skill`. In `readIndex`, call `loadModules(root)` first, hand the set to `addRuntimeEdges` and reuse it for `modules`.
- [ ] **Step 4:** In `tests/support/assets.mts`, change `built` to `built(module: string, tool: string)`, which reads `modules/<module>/module.json` with `node:fs` and `JSON.parse` and joins `dist/skills/<skill>/assets/<tool>`. The module of each of the five tools has the tool's name.
- [ ] **Step 5:** Run the affected test, `pnpm run typecheck`, and `grep -n agent-harness- scripts/affected.mts scripts/build.mts tests/support/assets.mts`. Expected: pass, pass, no output.
- [ ] **Step 6:** Commit: `refactor(scripts): derive the built tool paths from the module manifests`.

---

## Task 2: The `harness-setup` skill and the slimmer day-to-day skills

**Files:**
- Create: `modules/onboarding/skills/harness-setup/SKILL.md` and `references/{hook-runtime,verify-gate,hooked-rules,commits,instruction-files,telemetry}.md`
- Create: `modules/onboarding/tests/unit/harness-setup.test.mts`, `modules/{hook-runtime,verify-gate,hooked-rules}/tests/unit/agent-harness-<module>.test.mts`
- Modify: the six `agent-harness-*/SKILL.md`, the existing unit tests of commits, instruction-files and telemetry, `.claude-plugin/marketplace.json`, `README.md`, `modules/crossings.json`

### 2.1 Failing tests

- [ ] **Step 1:** Write `harness-setup.test.mts`, reading the checked-in files, with these tests:
  - "the description starts with Use when and names the six modules": matches `/^description: "?Use when /m` and contains `hook runtime`, `verify gate`, `hooked rules`, `commits`, `instruction-file` and `telemetry`.
  - "SKILL.md links the six references".
  - "the five tool references have Onboard, Update and Remove", as `## ` headings; `telemetry.md` has `## Onboard` and neither of the others.
  - "each tool reference runs the tool from this skill and names the day-to-day skill": contains `<skill>/assets/<tool>/cli.mjs install`, `<skill>/assets/<tool>/cli.mjs update` and `agent-harness-<tool>`.
  - "no file links into another skill": no Markdown link target starts with `../../` in a reference or `../` in `SKILL.md`.
  - "SKILL.md gives the order and the exceptions": in the `## Install order` section, `hook-runtime` comes before `verify-gate`, `hooked-rules` and `telemetry`, and the section contains the sentence "`commits` and `instruction-files` need no other tool."
  - "the skill warns about an untrusted checkout": a paragraph of `SKILL.md` contains "Before starting an agent in", `.agents/harness.json` and `.agents/harness/`.
- [ ] **Step 2:** Create the three new day-to-day tests and extend the three existing ones. Each asserts: no `## ` heading starting with `Onboard`, `Update` or `Remove`; no `harness-setup` in the text; the untrusted-checkout warning, as a paragraph that contains "Before starting an agent in" and `.agents/harness.json` (the skills say "a clone you do not trust" or "an untrusted clone"), except for telemetry, which has none today. The five with a tool also assert a `## Check` heading and `node .agents/harness/<tool>/cli.mjs check`. Extra assertions: commits has `## Config` and keeps its test "the skill shows each lint input"; hook-runtime contains `was not loaded`, `failed on <event>` and `AGENT_HARNESS_SEND_BUDGET_MS`; hooked-rules contains `A handler failure never blocks the host` and `pointers --check`; verify-gate contains `edit-skipped`; telemetry names neither `agent-harness-hook-runtime` nor `agent-harness-verify-gate`. Remove the Onboard, Update and Remove assertions from the commits and instruction-files tests.
- [ ] **Step 3:** Run `node scripts/unit-tests.mts "modules/*/tests/unit/*.test.mts"`. Expected: `harness-setup.test.mts` fails on the missing file, and the six others on the setup headings.

### 2.2 Create the skill (D3)

- [ ] **Step 1:** Write `SKILL.md` with these sections: `## When to use`, `## Install order`, `## Install, update and remove` (what every tool shares, stated once), `## References` (one line and link per module) and the untrusted-checkout paragraph. Description: "Use when onboarding, updating or removing the agent harness in a repository: the hook runtime, the verify gate, hooked rules, the commits checker, the instruction-file check or harness telemetry; when harness-audit hands over the modules a user picked; or when a harness tool says that the hook runtime is missing or too old."
- [ ] **Step 2:** Move the setup text of the six skills into the references, unchanged where possible. Drop what `SKILL.md` now states once and the "In the skill's own source repo" paragraphs. Write commands with `<skill>`, meaning this skill's installed folder. "Install the hook runtime by its skill's Onboard" becomes a link to `hook-runtime.md`. `telemetry.md` names the `references/events.md` of the `agent-harness-telemetry` skill in words. `commits.md` holds the hook line, the PR-title workflow, the range step and both starting points, and sends the reader to the Config section of the `agent-harness-commits` skill for the settings table.
- [ ] **Step 3:** Add the marketplace entry (source `./modules/onboarding/skills/harness-setup`, the same description, other keys as in the `harness-audit` entry), and a README row after `harness-audit`: "Sets up, updates and removes the harness tools in a repository, in the right order, so the day-to-day skills carry no setup text."
- [ ] **Step 4:** Run `node scripts/unit-tests.mts modules/onboarding/tests/unit/harness-setup.test.mts` and `node scripts/skills.mts validate`. Expected: both pass.
- [ ] **Step 5:** Commit `harness-setup.test.mts` with the skill: `feat(onboarding): add the harness-setup skill`. The six day-to-day test files stay uncommitted until 2.4, because they fail until then.

### 2.3 Slim the six skills (D4)

- [ ] **Step 1:** Work skill by skill through the D4 table and the rules above it. Write the `## Check` section where it is missing. In commits, turn the settings table and its config-error paragraph into `## Config`, and add one `lint --file`, `lint --title` and `lint --range` example under "Inputs and modes".
- [ ] **Step 2:** Where a skill's text pointed to its own Onboard or Update, write that setup and updates come from the onboarding module.
- [ ] **Step 3:** Rewrite the six descriptions without setup triggers, and copy each into its marketplace entry. For commits: "Use when a repository's commit messages and PR titles are checked against Conventional Commits with the copied commits validator: running lint on a message file, a PR title or a commit range, explaining its output, or changing its commits settings (types, scope, limits, squash suffix, BREAKING CHANGE, config-conventional rules)."
- [ ] **Step 4:** Account for each removed line in `git diff -- modules/*/skills/agent-harness-*`: it is in a `harness-setup` file, still elsewhere in the skill, or in a dropped contributor paragraph. Put back anything that is none of these.

### 2.4 Crossings

- [ ] **Step 1:** Delete the three entries with `removedBy` `assembled onboarding skill` from `modules/crossings.json`.
- [ ] **Step 2:** Run `node scripts/modules.mts check`, `node scripts/skills.mts validate`, `node scripts/unit-tests.mts "modules/*/tests/unit/*.test.mts"` and `pnpm run lint`. Expected: all pass.
- [ ] **Step 3:** Commit 2.3, 2.4 and the six day-to-day test files together: `refactor: keep only day-to-day text in the agent-harness skills`.

---

## Task 3: The tools ship from `harness-setup`

**Files:**
- Modify: `modules/{hook-runtime,verify-gate,hooked-rules,commits,instruction-files,onboarding}/module.json`, `modules/*/AGENTS.md` (generated blocks), `modules/onboarding/AGENTS.md`, `AGENTS.md`
- Test: `scripts/verify.test.mts`, `tests/integrations/scripts/{verify,publish-built,harness-pin,skills}.test.mts`

### 3.1 Manifests

- [ ] **Step 1:** Set `"skill": "harness-setup"` in the five tool entries. In `modules/onboarding/module.json`, add `harness-setup-skill` to `specs` and set the description to "Audits a repository's agent harness and sets up its tools and Superspec, so it may name and install every other module."
- [ ] **Step 2:** Run `node scripts/modules.mts map`. By hand, put the new description into the onboarding line of the root `AGENTS.md`, and change the scope in `modules/onboarding/AGENTS.md` to "Owns the `harness-audit`, `harness-setup` and `superspec-setup` skills."
- [ ] **Step 3:** Run `node scripts/build.mts`, `ls dist/skills/harness-setup/assets` and `ls -d dist/skills/agent-harness-*/assets`. Expected: exactly `commits hook-runtime hooked-rules instruction-files verify-gate`; the last command finds nothing.

### 3.2 Tests that name an old home

- [ ] **Step 1:** Change the paths in `scripts/verify.test.mts` and `tests/integrations/scripts/verify.test.mts` to `dist/skills/harness-setup/assets/…`. In `skills.test.mts`, the catalog test loops over `harness-setup` and `project-conductor`, and also asserts that no `agent-harness-*` skill lists a file under `assets/`.
- [ ] **Step 2:** In `publish-built.test.mts` set `TOOL_SKILL = 'harness-setup'`, and in `harness-pin.test.mts` map both `TOOLS` to `harness-setup`. The 0.2.2 release of `makeBase` must lack only the verify gate, so it removes `join(skills, TOOLS['verify-gate'], 'assets', 'verify-gate')` and no longer the whole skill folder; the test "a release without an installed tool is refused naming the tool" also asserts that the output does not say that `hook-runtime` is missing. Add to `tests/support/` a helper `stubOnboarding(root: string, uses: string[]): void` in `stub-onboarding.mts`, called by both `copyModules`. It writes `modules/onboarding/module.json` (all manifest fields; `uses` as given; `specs`, `misplaced` and `external` empty; `tools` `{}`) and `modules/onboarding/skills/harness-setup/SKILL.md` with a valid frontmatter.
- [ ] **Step 3:** Leave the self-contained fixtures in `scripts/build.test.mts`, `scripts/affected.test.mts`, `scripts/modules/manifest.test.mts` and `scripts/harness-pin.test.mts` as they are. Run the `grep` of D2: it finds only what D2 lists as staying.
- [ ] **Step 4:** Run `pnpm run test:unit`, `node scripts/modules.mts check`, and INTEGRATION with `"tests/integrations/scripts/**/*.test.mts" "tests/integrations/build/**/*.test.mts"`. Expected: all pass.
- [ ] **Step 5:** Commit 3.1 and 3.2 together: `refactor!: ship the harness tools from the harness-setup skill`.

---

## Task 4: Tool messages and rules (D6)

**Files:**
- Modify: `modules/hooked-rules/src/hooked-rules/{cli.mts,tool.json}`, `modules/verify-gate/src/verify-gate/{cli.mts,tool.json}`, `modules/hooked-rules/rules/harness-read-only.md`, `.agents/hooked-rules/repo-harness-tools.md`
- Test: `modules/hooked-rules/tests/integration/cli.test.mts`, `modules/verify-gate/tests/integration/cli-verify.test.mts`, `tests/unit/shipped-rules.test.mts`

### 4.1 Messages

- [ ] **Step 1:** Change the four expectations in the hooked-rules `cli.test.mts` to the new texts. In the same file add "install without the hook runtime is refused": exit 1 and the `NO_RUNTIME` text on stderr. In `cli-verify.test.mts`, extend "install refuses without hook-runtime": stderr contains the `NO_RUNTIME` text, and `.agents/` does not exist.
  - `NO_RUNTIME`: `hook-runtime is not installed in this repo (no entry in .agents/harness/lock.json); install hook-runtime first, with the harness-setup skill.`
  - `RUNTIME_OLD`: `hooked-rules needs hook-runtime 0.8.0 or newer; update it first, with the harness-setup skill.`
- [ ] **Step 2:** Run INTEGRATION with `"modules/hooked-rules/tests/integration/**/*.test.mts" "modules/verify-gate/tests/integration/**/*.test.mts"`. Expected: the changed assertions fail.
- [ ] **Step 3:** Change the constants in both CLIs (`MIN_RUNTIME` still supplies the version) and bump both `tool.json` files to the versions in Global Constraints.
- [ ] **Step 4:** Run the same command. Expected: all pass.

### 4.2 Rules

- [ ] **Step 1:** In `shipped-rules.test.mts`, add "harness-read-only is delivered at the setup skill": the parsed rule's `skills` include `harness-setup`, `harness-setup:harness-setup` and `agent-harness-commits`. Run `node scripts/unit-tests.mts tests/unit/shipped-rules.test.mts`. Expected: it fails.
- [ ] **Step 2:** Add both names to `skills` in the two rule files and remove none.
- [ ] **Step 3:** Run the test and `node .agents/harness/hooked-rules/cli.mjs pointers --check`. Expected: both pass.
- [ ] **Step 4:** Commit: `refactor: name the harness-setup skill in tool messages and rules`.

---

## Task 5: The audit offers setup (D5)

**Files:**
- Create: `modules/onboarding/skills/harness-audit/references/setup-modules.md`, `modules/onboarding/tests/unit/harness-audit.test.mts`
- Modify: `modules/onboarding/skills/harness-audit/SKILL.md`, `.claude-plugin/marketplace.json`

- [ ] **Step 1:** Write `harness-audit.test.mts`. It parses the map's table: columns `Target`, `Set up by` and `Items and the part covered`, one row per target; the last cell holds `<ID>: <part>` entries separated by `; ` (so a part has no semicolon), or `none`. Assertions: each `harness-setup` target is a folder under `modules/`; each skill in `Set up by` is a folder under `modules/onboarding/skills/`; each item matches `/^[A-I]\d+$/` and exists as a `### <ID>.` heading in `SKILL.md` or `references/state-evaluation-automation.md`; each entry has a non-empty part; only `commits` has no item; the seven targets of D5 are all present; `SKILL.md` links `references/setup-modules.md`.
- [ ] **Step 2:** Run `node scripts/unit-tests.mts modules/onboarding/tests/unit/harness-audit.test.mts`. Expected: it fails, the map is missing.
- [ ] **Step 3:** Write the map with the items and parts of the D5 table.
- [ ] **Step 4:** Add Procedure step 7, **Offer setup**, after Report: list the targets that cover a TODO of the report, each with the TODO IDs and the covered part; ask which to set up; go on with `harness-setup` for the picked harness targets, in its install order, then with `superspec-setup`. State that the audit itself installs nothing, that a pick does not change a TODO's variants, and that `harness-setup` also sets up the commits checker on request. Add to the description and the marketplace entry that the audit offers to set up the modules that cover its findings.
- [ ] **Step 5:** Run the test, `node scripts/skills.mts validate`, `node scripts/modules.mts check` and `wc -l` on `SKILL.md`. Expected: all pass, and fewer than 500 lines.
- [ ] **Step 6:** Commit: `feat(onboarding): offer setup after the harness audit`.

---

## Task 6: Docs and the whole check

**Files:**
- Modify: `README.md`, `openspec/specs/{instruction-file-check,commit-message-convention,telemetry-guidance,harness-tool-install}/spec.md` (Purpose only)

- [ ] **Step 1 (6.1):** In the README, name `harness-setup` in the "three jobs" paragraph, and add under Install: "Setting up, updating or removing a harness tool needs the `harness-setup` skill; the `agent-harness-*` skills explain the tools once they are installed." Fix any row or line that sends a reader to an `agent-harness-*` skill for installing. Run `pnpm run lint`: it passes.
- [ ] **Step 2 (6.2):** Edit the four Purposes: in `instruction-file-check`, the setup guidance is in `harness-setup`; in `commit-message-convention`, "the copied agent-harness-commits checker" becomes "the copied `commits` checker"; in `telemetry-guidance`, `harness-setup` gives the onboarding order; in `harness-tool-install`, "the skills' onboarding text" becomes "the setup skill's onboarding text". Run `openspec validate --all`: it passes.
- [ ] **Step 3:** Commit: `docs: point harness setup to the harness-setup skill`.
- [ ] **Step 4 (6.3):** Run `pnpm run check`, `claude plugin validate .` and `openspec validate --all`. Expected: all pass. Fix what fails in the task that owns it.
