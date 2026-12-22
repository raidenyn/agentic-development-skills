Planning: detailed

# Restructure the repository around modules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `main` tracks only source; the build writes complete skills to `dist/`, a release publishes them under a built tag, this repository can pin its installed tools to a release, the skill conventions ship as a `skill-authoring` tool, generic rules ship with `hooked-rules`, and `docs/` and `template/` are gone.

**Architecture:** `scripts/build.mts` becomes the single producer of `dist/skills/<skill>/` (skill files, built tools, collected rules) and exports the built-file-to-source mapping. Integration tests, the catalogs, the release and the pin read `dist/` and build first; unit tests and the verify planner never read it. A workflow step after semantic-release commits `dist/skills/` under `dist-v<version>`; `scripts/harness-pin.mts` installs from that tag. Tools stay dependency-free TypeScript built to `.mjs`.

**Tech Stack:** Node 26 running `.mts` directly, `node:test`, Biome, pnpm, semantic-release, GitHub Actions, git.

**Spec:** `openspec/changes/restructure-repo-around-modules/` — `proposal.md`, `design.md` (D1 to D9), `specs/*/spec.md`, `tasks.md`. Task numbers below are the numbers in `tasks.md`; tick the matching checkbox there when a task's last step passes.

## Global Constraints

- Shipped tools are strict erasable TypeScript under `modules/<module>/src/<tool>/` and `modules/<module>/api/`, using only Node built-ins, and run on Node 24.0.0. Type-only declarations go in `*.types.mts`.
- Never write under `.agents/harness/`. This change does not touch it, `.agents/harness.json`, or any `.agents/hooked-rules/` file except `repo-harness-tools.md` and the formatting of task 8.3.
- Never hand-edit `dist/`; it is gitignored build output.
- A tool whose source changes gets one `version` bump in its `tool.json` for the pull request (`hooked-rules` here; `skill-authoring` starts at `0.1.0`).
- Biome fails a function over cognitive complexity 15 or 80 lines. Add no override and no suppression.
- Unit tests are `*.test.mts` next to their source, start no outside program (the preload blocks it; never run one without the preload), read nothing under `dist/` and assert on no wall-clock time. A test that needs Biome, git, a spawned tool or a built tool is an integration test. Run unit tests with `node scripts/unit-tests.mts <files>` and integration tests with `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <files>`; build first (`node scripts/build.mts`) when an integration test reads `dist/`.
- A test that reads several modules' private files lives at the top level (`tests/unit/`, `tests/integrations/`).
- Repository scripts take their command runner as a parameter (`Run` from `scripts/skills/git.types.mts`, default `realRun`), as `scripts/pages-release.mts` does. Commands pass data as files and arguments, never through an environment variable or a binary stream.
- The output of `node scripts/skills.mts validate` and `new` for a given tree stays byte-identical, with the exceptions task 5.2 lists (the module list of fixtures, the `new` help line, a quoted name, a literal `$` in a description) and task 8.1 lists (frontmatter findings, the help text about `yaml`).
- The verify command's phase names do not change (`other`, `lint`, `typecheck`, `build`, `test`).
- `README.md` and `AGENTS.md` say what and why; no counts and no tool versions. The root `AGENTS.md` is at its line cap: a line added needs a line removed.
- A manifest change is followed by `node scripts/modules.mts map` before `pnpm run check:modules`.
- Commits follow Conventional Commits. Commit after each task with the message given.
- Run `pnpm install --frozen-lockfile` once before the first task. Add no dependency.

## Review Focus

- A fresh clone or worktree with no `dist/`: `pnpm test`, `pnpm run check` and the verify command on the first edit must pass, and the verify plan must equal the plan of a built tree. Pinned in task 1.2.
- A skill or source file that is deleted or renamed: its `dist/` output must disappear on the next build, and its tests must still be selected. Pinned in tasks 1.1 and 1.2.
- A release run repeated on the same commit, and a built tag that already exists: nothing is pushed twice and no tag ever moves. Pinned in tasks 3.2 and 3.4.
- A repository that has `.agents/hooked-rules/<name>.md` with a shipped rule's file name and enables that name: its own file wins, with one delivery; a rule that existed before keeps its ledger entry. Pinned in task 2.2.
- Frontmatter the tool's reader does not understand: it must say so, never return a wrong `name` or `description`, and the repository validator says the same. Pinned in tasks 5.1 and 8.1.
- A badly formatted `README.md` or repository rule at a turn end, with a pass record and without one: the lint must run and fail. Pinned in task 8.2.
- A pin that fails after the first tool was updated: the tree must be as it was. Pinned in task 4.1.

---

### Task 1.1: Build complete skills into `dist/skills/` and untrack the old output

**Files:**
- Modify: `scripts/build.mts`, `.gitignore`, `.sembleignore`
- Delete (from git and disk): every `modules/*/skills/*/assets/<tool>/` that a `module.json` `tools` entry names
- Test: `scripts/build.test.mts` (pure functions only), `tests/integrations/scripts/build.test.mts` (everything that formats)

**Interfaces:**
- Produces: `export const DIST = 'dist/skills'`; `ToolPlan.assetsDir` is `dist/skills/<skill>/assets/<tool>` (root-relative, POSIX); `export function outputSources(root: string): Map<string, string>`, every file the build would write under `dist/skills/` mapped to the root-relative source it comes from (a `.mts` source, a copied `.json`, a copied `api/` file, a skill file, and from task 2.1 a rule file), computed from the manifests and the tree with no Biome call and no write; `outputSources(root, { tolerant: true })` skips a tool, a `copy` entry or a skill it cannot resolve instead of throwing `BuildError`, for the planner; `planBuild(root, opts): Map<string, Buffer>` keyed by the same output paths; `writeBuild(root, opts): string[]` returns the paths it wrote or deleted; `main(argv, root)` rejects `--check` with exit code 2 and the message `--check was removed: run node scripts/build.mts`. `checkBuild`, `Problem` and `ProblemKind` are deleted.

- [ ] **Step 1: Untrack first**, so the collision check of step 3 does not meet the old output: list the tool folders from the manifests and `git rm -r` each `modules/<module>/skills/<skill>/assets/<tool>/`; remove an `assets/` folder left empty. Add `dist/` to `.gitignore`. Set `.sembleignore` to the two lines `dist/` and `.agents/harness/`.
- [ ] **Step 2: Write the failing unit tests** in `scripts/build.test.mts` for `outputSources`, on a temporary root made with the helpers already in that file (it formats nothing, so it is a unit test): a tool file maps `dist/skills/agent-harness-x/assets/x/cli.mjs` to `modules/m/src/x/cli.mts`; `tool.json` maps to its source; a copied `api/` file maps to the `api/` source; `SKILL.md` and `references/a.md` of a skill map to themselves under `dist/skills/<skill>/`; a dotfile, a `*.test.mts` and a `*.types.mts` have no entry; a skill without a tool has its files; no key starts with `modules/`; a `copy` entry whose file is missing throws `BuildError` by default and is skipped with `tolerant: true`, the rest of the mapping intact. And `main rejects --check` with exit code 2.
- [ ] **Step 3: Write the failing integration tests** in `tests/integrations/scripts/build.test.mts` (they run Biome): the paths `writeBuild` writes equal the keys of `outputSources`; skill files are byte copies; a source file `modules/m/skills/s/assets/x/cli.mjs` plus a tool `x` for skill `s` throws `BuildError` naming that path; a symlink in a skill folder throws; after deleting a source `.mts` and a whole skill folder the next build removes the `.mjs` and the `dist/skills/<skill>/` folder; a second build returns `[]`. Drop this file's `--check` cases.
- [ ] **Step 4: Run** both test files. Expected: the new tests fail.
- [ ] **Step 5: Implement.** Keep the per-module pipeline (strip, rewrite specifiers, format, header) as it is; change where output paths are computed, add the skill-file copy and the stale sweep over `dist/skills/`, and build `planBuild`'s keys from `outputSources`. The generated header keeps the text `// Generated from <source path> by scripts/build.mts. Do not edit.`
- [ ] **Step 6: Run** both test files, then `node scripts/build.mts && git ls-files dist 'modules/*/skills/*/assets/*/*.mjs'` (prints nothing) and `ls dist/skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs`. Expected: pass. Do not run `pnpm run check` yet: its readers move in task 1.2.
- [ ] **Step 7: Commit** `refactor(build): write complete skills to dist/skills and stop tracking built tools`.

### Task 1.2: Move every reader of the built form

This is one step because the tree passes `pnpm run check` only when all of it is done.

**Files:**
- Modify: `tests/support/assets.mts`, `scripts/affected.mts`, `scripts/verify.mts`, `scripts/verify-phases.mts`, `scripts/skills/pages.mts`, `scripts/skills.mts`, `scripts/skills/commit-msg.mts`, `package.json`, `biome.json`, `tsconfig.json`, `.agents/hooked-rules/repo-harness-tools.md`, `tests/integrations/build/smoke.test.mts`, `tests/integrations/build/no-tests-shipped.test.mts`, `tests/integrations/build/suites.test.mts`, `tests/integrations/bench/no-change.mts`, and every other test or helper that names a path under a skill's `assets/` (list them with `grep -rlE "skills/[a-z-]+/assets" --include=*.mts modules scripts tests`)
- Delete: `tests/integrations/build/vendored.test.mts`
- Test: `tests/support/assets.test.mts` (create), `scripts/affected.test.mts`, `scripts/verify.test.mts`, `scripts/verify-phases.test.mts`, `scripts/skills/pages.test.mts`, `scripts/skills/commit-msg.test.mts`, `tests/integrations/scripts/skills.test.mts`, `tests/integrations/scripts/verify.test.mts`

**Interfaces:**
- Consumes: `DIST`, `outputSources`, `writeBuild` from task 1.1.
- Produces:
  - `tests/support/assets.mts`: `ASSETS` keeps its keys (`hookRuntime`, `verifyGate`, `hookedRules`, `instructionFiles`, `commits`) and becomes an object of getters, each returning `requireBuilt('<root>/dist/skills/<skill>/assets/<tool>')`; `export function requireBuilt(dir: string): string` returns `dir` or throws `Error('<dir> is missing: run pnpm run build')`. A caller that passes `ASSETS.<tool>` to a helper is therefore guarded too.
  - `scripts/affected.mts`: the asset roots, their files and the built-file-to-source edges come from `outputSources(root, { tolerant: true })`; `addRuntimeEdges` accepts a target that is a key of that mapping as well as one that exists on disk, so the two `COMMITS_CLI` edges hold without a build; `HEADER` and `headerSource` are deleted and nothing under `dist/` is read. The imports of a built file are its source's imports mapped through the same table. `isAsset` matches `^dist/skills/[^/]+/assets/`; `isBuildSource` also matches `^modules/[^/]+/rules/`; `buildInput` also matches `^dist/`; `COMMITS_CLI` is `dist/skills/agent-harness-commits/assets/commits/cli.mjs`; `BUILD_CHECK` is deleted and `BUILD` takes its place in `codeChecks`; `BUILD_GUARDS` is `['tests/integrations/build/no-tests-shipped.test.mts']`. In `quickPlan`, an edit whose paths are all under `dist/` returns `[BUILD]` before the graph is asked, so the built-file-to-source edges never add a unit test to such an edit. New `export function orphanTests(...)`: for a changed path that does not exist, under `modules/<m>/src/`, every test that loads a tool of module `<m>`; under `modules/<m>/api/`, every test that loads a tool of `<m>` or of a module that reaches `<m>` through `uses`, transitively (the reverse of `reachable` in `scripts/build.mts`). It reads `uses` and `tools` from the manifests and not the `copy` lists.
  - `scripts/verify.mts`: `FULL_CHECKS` and `fullUnits` hold `BUILD` where they held `BUILD_CHECK`. The JSON precheck in `main` (`jsonProblem`) is skipped for a `VERIFY_FILE` under `dist/`, so a damaged built `.json` reaches the build-only plan and is written again. `BUILD` always runs when an edit plans it; on `task` and `turn-end` it is a recorded unit like the others (remove it from the set that bypasses the record for those triggers, and from `NEVER_RECORDED`).
  - `scripts/skills/pages.mts`: `buildPages` reads each skill's files from `dist/skills/<name>/` and throws an error naming `pnpm run build` when that folder is missing; it does not build. The `build-pages` command in `scripts/skills.mts` calls `writeBuild(root)` and then `buildPages`.

- [ ] **Step 1: Write the failing unit tests.**
  - `tests/support/assets.test.mts`: `requireBuilt` returns an existing folder and throws a message containing `pnpm run build` for a missing one.
  - `scripts/affected.test.mts`: on a fixture **with no `dist/` folder**, a changed `modules/<m>/src/<tool>/lib/a.mts` selects the integration test that names `join(ASSETS.<tool>, 'lib', 'a.mjs')` and not one that names only `b.mjs`; the same plan results after `dist/` is added with stale content; a whole-tool `ASSETS.<tool>` reference depends on every source of the tool, its `tool.json` and its copied `api/` files; a deleted `modules/<m>/src/<tool>/lib/gone.mts` selects every test of that module's tools; a deleted `modules/<m>/api/lib/gone.mts` that a `copy` list still names does not make planning throw and selects the tests of `<m>`'s tools and of the tools of a module that uses `<m>`, and the same holds after the `copy` entry is removed; on a three-module chain `c` uses `b` uses `a`, a deleted `modules/a/api/lib/gone.mts` selects the tests of `c`'s tool with the `copy` entry present and with it removed; with no `dist/`, a changed `modules/commits/src/commits/lib/lint.mts` selects `scripts/skills/commit-msg.test.mts` and `tests/integrations/scripts/skills.test.mts`, and the same with a stale `dist/`; a changed `modules/<m>/rules/x.md` selects the build, `tests/unit/shipped-rules.test.mts` when it exists, and the tests of the `hooked-rules` tool; a changed `modules/<m>/skills/<name>/references/x.md` still selects `modules/<m>/tests/unit/<name>.test.mts`; a build input no longer selects `vendored.test.mts`.
  - `scripts/verify.test.mts`: with `VERIFY_TRIGGER=edit` and `VERIFY_FILE=dist/skills/agent-harness-verify-gate/assets/verify-gate/cli.mjs` the plan is exactly `node scripts/build.mts`, and the same for `VERIFY_FILE=dist/skills/agent-harness-verify-gate/assets/verify-gate/lib/run.mjs`, whose source has unit tests (assert the same on `planChecks` in `scripts/affected.test.mts`); `FULL_CHECKS` contains `node scripts/build.mts` and no `scripts/build.mts --check` (the pointer check keeps its own `--check`); a turn end after a pass with only `README.md` changed plans no check; a turn end after a pass with one build source changed plans the build; a deleted `modules/verify-gate/src/verify-gate/lib/gone.mts` alone plans the build, the type check and the boundary check, and a deleted `scripts/skills/gone.mts` alone plans the type check and no build (two separate cases; the existing combined case is split). In `scripts/verify-phases.test.mts`: `node scripts/build.mts` maps to the phase `build`. In `tests/integrations/scripts/verify.test.mts`: in a temporary copy of the repository made by the suite's fixture helper and built there (never the shared `dist/`, which tests running at the same time read), `dist/skills/agent-harness-verify-gate/assets/verify-gate/tool.json` is overwritten with `{`, the verify command runs with `VERIFY_TRIGGER=edit` and that `VERIFY_FILE`, exits 0, and the file equals its source again; the existing case of an invalid JSON file outside `dist/` still fails with `verify: invalid JSON in`.
  - `modules/execution/tests/unit/project-conductor.test.mts` (create it if the skill has no content test): no file of the skill holds `modules/execution/skills/project-conductor/assets`, and every `assets/conductor/cli.mjs` in its references is written as `<skill>/assets/conductor/cli.mjs`; no file of the skill holds `modules/execution/skills/project-conductor` at all, and `onboarding-github.md` holds `dist/skills/project-conductor`.
  - `scripts/skills/pages.test.mts`: a fixture whose `dist/skills/<skill>/` the test writes itself gives `<out>/opencode/<skill>/assets/<tool>/cli.mjs` and lists it in `files`; a fixture with no `dist/` fails naming `pnpm run build`; the stamped `SKILL.md` still differs from the built one only by the stamp. Every test in this file that calls `buildPages` on the real checkout root (the three tests around `publishes the harness assets from the real repo`) moves to `tests/integrations/scripts/skills.test.mts`, where the suite builds first; every remaining caller of `buildPages`, in this file and in `tests/integrations/scripts/skills.test.mts` (its marketplace fixture), writes the fixture's `dist/skills/` before the call, through one helper in `tests/support/skills-repo.mts` that copies the fixture's skill folders there.
  - `scripts/skills/commit-msg.test.mts`: the missing-copy message is `error: .agents/harness/commits/cli.mjs is missing; restore .agents/harness from a commit that has it`.
  - `tests/integrations/build/suites.test.mts`: fails, naming the file, when a `*.test.mts` under a unit test root other than `tests/support/assets.test.mts` imports `tests/support/assets.mts`.
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement** the interfaces above. In `package.json`: delete `build:check` and `harness:update`; `check` becomes `pnpm run build && pnpm run check:modules && pnpm run typecheck && pnpm run lint && pnpm test && pnpm run contract:check`; `test:integration` starts with `node scripts/build.mts && `; `test:unit`, `test` and `test:tools` keep their text. In `biome.json` replace the ignore of the built files under `modules/*/skills` with `!dist`, keeping skill Markdown out of lint as today. In `tsconfig.json` exclude `dist`.
- [ ] **Step 4: Make the build tests find every built skill.** `tests/integrations/build/smoke.test.mts` and `no-tests-shipped.test.mts` list `dist/skills/*/assets/*/` from the folder itself, assert the list is not empty and holds `conductor`, and no longer name source skill folders or a fixed list of roots.
- [ ] **Step 5: Rewrite** `.agents/hooked-rules/repo-harness-tools.md`: keep its `skills` list; its `commands` pattern matches `pnpm build` and `pnpm run build` only; pointer `Harness tools: source in modules/, bump tool.json, never edit dist/ or .agents/harness/`; body: tools are changed in `modules/<module>/src/<tool>/` with one `tool.json` bump per pull request; `dist/` is build output; `.agents/harness/` is an installed release that changes only in a pull request that runs `node scripts/harness-pin.mts <version>`. Then run `node .agents/harness/hooked-rules/cli.mjs pointers`.
- [ ] **Step 5a: Fix the conductor skill's commands**, which name a path this change deletes. In `modules/execution/skills/project-conductor/references/board-thread.md` (two places) and `workflow-triggers.md` (one), write the command as `node <skill>/assets/conductor/cli.mjs <command>` and say once per file that `<skill>` is this skill's installed folder, as `onboarding-github.md` defines it. In `onboarding-github.md` change the definition's example: `<skill>` is this skill's folder as installed from a release (the plugin's folder), or `dist/skills/project-conductor` in a checkout of this repository after `pnpm run build`. Update the comment in `modules/execution/src/conductor/cli.mts` that names the old folder; if code there resolves a path from the old layout, change it and its test in the same step. Run `grep -rn "skills/[a-z-]*/assets" modules/*/skills modules/*/src --include=*.md --include=*.mts` and fix any other instruction that names a built tool by its source-tree path.
- [ ] **Step 6: Remove `harness:update` from every instruction**: `grep -rn "harness:update" package.json .github .githooks README.md AGENTS.md .agents/hooked-rules scripts tests modules` and fix each hit (skill texts say the tool's own `update`; `AGENTS.md` is rewritten in task 7.1, change only the hit here).
- [ ] **Step 7: Verify from a clean tree.** `rm -rf dist && pnpm run test:unit` (exit 0, and `dist/` still does not exist), then `pnpm run check`. Expected: exit 0. Then `git status --short .agents/harness` prints nothing, and the grep of step 6 prints nothing. If `contract:check` asks for an acknowledgement because a fingerprinted test moved, stop and report; do not acknowledge.
- [ ] **Step 8: Commit** `refactor: read built tools from dist/ and build them where they are read`.

### Task 1.3: CI builds once and hands the result to the Node 24 job

**Files:**
- Modify: `.github/workflows/validate.yml`
- Create: `scripts/validate-workflow.test.mts` (no test reads this workflow today; follow `scripts/head-review-workflow.test.mts` for how a workflow file is read)

- [ ] **Step 1: Write the test:** the `validate` job has a step that runs `pnpm run build` and none that runs `build:check`; a job `build` runs checkout, pnpm setup, Node from `.nvmrc`, `pnpm install --frozen-lockfile`, `pnpm run build`, and uploads `dist/skills` with `actions/upload-artifact`; the `harness-node24` job has `needs: build`, a download step into `dist/skills`, Node `24.0.0`, `node --run test:tools`, and no step that mentions `pnpm`.
- [ ] **Step 2: Run** it. Expected: fail.
- [ ] **Step 3: Edit the workflow.** Reuse the pinned action SHAs already in the file; pin the artifact actions by commit as the others are.
- [ ] **Step 4: Run** the test. Expected: pass.
- [ ] **Step 5: Commit** `ci: build once and test the built tools on Node 24`.

### Task 2.1: Collect rules in the build

**Files:**
- Modify: `scripts/build.mts`, `scripts/modules/structure.mts` (only if it rejects a `rules/` folder), `modules/hooked-rules/module.json`
- Test: `scripts/build.test.mts`

**Interfaces:**
- Produces: `export function collectRules(root: string, set: ModuleSet): Map<string, string>`, output path `dist/skills/agent-harness-hooked-rules/assets/hooked-rules/rules/<name>.md` to source path; `outputSources` merges it. `RULE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/`.

- [ ] **Step 1: Write the failing unit tests** (`collectRules` reads the tree and starts nothing): a rule in a module that uses `hooked-rules` is mapped; a rule in `hooked-rules` itself is mapped; a module that does not reach `hooked-rules` throws `BuildError` naming the file; two modules with `a.md` throw naming both; `Bad_Name.md`, a non-`.md` file and a symlink each throw naming the file.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts scripts/build.test.mts`. Expected: fail.
- [ ] **Step 3: Implement** with `reachable(set, module)`, which the file already exports. Add `{"name": "rules", "description": "Hook-delivered rules a module ships: modules/<module>/rules/<name>.md is collected into the hooked-rules tool."}` to `offers.extensionPoints` in `modules/hooked-rules/module.json`.
- [ ] **Step 4: Run** the test, then `node scripts/modules.mts map`, then `pnpm run check:modules`. Expected: pass; `map` changes `modules/hooked-rules/AGENTS.md` and `docs/modules.md`, which still exists until task 6.
- [ ] **Step 5: Commit** `feat(build): collect module rules into the hooked-rules tool`.

### Task 2.2: Read shipped rules in the tool

**Files:**
- Modify under `modules/hooked-rules/src/hooked-rules/`: `lib/stops-config.mts` and its `.types.mts`, `lib/rules.mts` and `lib/rules.types.mts`, `handler.mts` (`handleEvent` and `report`), the pointer writer, the `cli.mts` commands that validate the section, `tool.json`
- Test: colocated `*.test.mts`; `modules/hooked-rules/tests/integration/shipped-rules.test.mts` (create)

**Interfaces:**
- Produces:
  - `stopsConfig(section, shipped?: readonly string[])` returns `{ stops: string[]; rules: string[]; errors: string[] }`; `rules` holds names without `.md`. When `shipped` is not given, the names are not checked against a list.
  - `export const SHIPPED_DIR = 'rules'`; `export function shippedNames(toolDir: string): string[]` (the `.md` files of `<toolDir>/rules`, without the extension, sorted; `[]` when the folder is missing).
  - `RuleOptions` gains `shippedDir?: string` and `enabled?: readonly string[]`. `loadRules(repoRoot, options)` returns the merged list. A `Rule`'s `name` stays the file name with `.md`. Each `Rule` gains `path: string`, the path shown in the pointer block and in errors: `.agents/hooked-rules/<file>` for a repository rule, `.agents/harness/hooked-rules/rules/<file>` for a shipped one.
  - The handler and the CLI resolve the tool folder from `import.meta.dirname` and build the same options through one function, `ruleOptions(config, toolDir): RuleOptions`, used by `handleEvent`, by `report` and by `install`, `update`, `check` and `pointers`.

- [ ] **Step 1: Write the failing unit tests.**
  - settings: `{"rules": ["a"]}` with shipped `["a"]` gives `rules: ["a"]` and no error; `{"rules": "a"}`, `{"rules": [1]}`, `{"rules": ["a", "a"]}` and `{"rules": ["zzz"]}` each give one error naming the problem; a missing key gives `rules: []`; `{"x": 1}` still names `x`; `{"stops": [...], "rules": [...]}` gives both.
  - merge: with shipped `a.md`, `b.md`, enabled `["b"]` and a repository rule `c.md`, the loaded names are `b.md`, `c.md`; with a repository `b.md` the repository bytes are used and exactly one `b.md` is loaded; with nothing enabled the result deep-equals today's result for the same folder; with no `.agents/hooked-rules/` folder and `["b"]` enabled, `b.md` is loaded with no error.
  - identity: a repository rule's `name` and `sha256` are what `loadRules` gave before this change (assert against a literal taken from the current code on one fixture). Compare the fields a rule had before one by one; `path` is new and is asserted separately.
  - existing fixtures: add `path` to the literal `Rule` objects in `lib/selector.test.mts`, `head-review-gate.test.mts` and `handler.test.mts`, and `rules: []` to the exact-shape expectations in `lib/stops-config.test.mts`; change nothing else in them.
  - stops: a shipped rule with `stops: ["conductor-phase-open"]` and no predicate switched on is an error whose `path` is the installed path and whose message holds the existing switch hint; with the predicate on it loads.
  - pointers: an enabled shipped rule's line ends with `.agents/harness/hooked-rules/rules/<name>.md`.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts "modules/hooked-rules/src/**/*.test.mts"`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Keep `loadRules` under the function limits by reading the two sources in separate functions and merging by file name. Replace both `{ stops: config.stops }` literals in `handler.mts` with `ruleOptions(...)`.
- [ ] **Step 4: Write the integration test** `shipped-rules.test.mts`: install the built `hook-runtime` and `hooked-rules` (from `ASSETS`) into a fixture repository as the existing hooked-rules integration tests do. Until task 2.3 adds the real rules, the test copies the built `hooked-rules` tool to a temporary source folder, adds its own rule files to that copy's `rules/` folder, and installs from the copy, so the lock is taken over a tool that holds them. Only the tamper case edits the installed copy. Assert: with `{"hooked-rules": {"rules": ["x"]}}` a `tool.before` for the gated command is denied with the shipped rule's body; `check` fails naming `no-such-rule` when that name is enabled; `check` fails naming the file after a shipped rule file is edited; a session start with `{"rules": ["no-such-rule"]}` reports the `.agents/harness.json` error; a repository rule delivered before the settings gained `rules` is not delivered again in the same context afterwards (the ledger entry still matches).
- [ ] **Step 5: Bump** `version` in `modules/hooked-rules/src/hooked-rules/tool.json` by one minor. Run `pnpm run typecheck`, `node scripts/build.mts`, the unit tests of the module, and the module's integration tests with the new one. Expected: pass.
- [ ] **Step 6: Commit** `feat(hooked-rules): enable shipped rules by name`.

### Task 2.3: Add the shipped rules

**Files:**
- Create: `modules/commits/rules/commit-types.md`, `modules/hooked-rules/rules/push-verified.md`, `modules/hooked-rules/rules/search-first.md`, `modules/hooked-rules/rules/harness-read-only.md`, `modules/superspec-guards/rules/superspec-finalize.md`, `modules/execution/rules/conductor-run.md`, `modules/execution/rules/head-review-ready.md`
- Modify: `modules/commits/module.json` (`uses`: `["hooked-rules", "hook-runtime"]`), `modules/hooked-rules/tests/integration/shipped-rules.test.mts`
- Test: `tests/unit/shipped-rules.test.mts` (create)

- [ ] **Step 1: Write the failing test** `tests/unit/shipped-rules.test.mts`: it lists `modules/*/rules/*.md`; asserts the names are exactly `commit-types`, `conductor-run`, `harness-read-only`, `head-review-ready`, `push-verified`, `search-first`, `superspec-finalize`; parses each with `parseRule` from `modules/hooked-rules/src/hooked-rules/lib/rules.mts` with `{stops: STOP_PREDICATES}` without a throw; asserts that `conductor-run` and `superspec-finalize` throw with `{stops: []}`; asserts the bytes of `push-verified`, `search-first`, `superspec-finalize`, `conductor-run` and `head-review-ready` equal `.agents/hooked-rules/repo-<name>.md`; and for `commit-types` asserts the text up to and including the closing `---` equals that of `.agents/hooked-rules/repo-commit-types.md` and the body matches neither `/bump/i` nor `/\b92\b/`.
- [ ] **Step 2: Run** it. Expected: fail.
- [ ] **Step 3: Create the five copies** with `cp .agents/hooked-rules/repo-<name>.md modules/<module>/rules/<name>.md`. Do not edit them.
- [ ] **Step 4: Write** `commit-types.md`: the frontmatter block of `repo-commit-types.md` unchanged; body: the form `type(optional scope): summary`, the allowed types as `modules/commits/skills/agent-harness-commits/SKILL.md` gives the tool's defaults, and one sentence that the `commits` tool checks the message.
- [ ] **Step 5: Write** `harness-read-only.md`: frontmatter `pointer: "Never edit .agents/harness/: it is an installed release of the tools"` and `skills:` listing `agent-harness-hook-runtime`, `agent-harness-verify-gate`, `agent-harness-hooked-rules`, `agent-harness-instruction-files`, `agent-harness-commits` and each again in the `<name>:<name>` plugin form, as `repo-harness-tools.md` lists them. Body, three sentences: `.agents/harness/` is an installed release of the harness tools; never edit a file there by hand; it changes only through a tool's `install` or `update`.
- [ ] **Step 6: Add to the integration test** of task 2.2 a case on the real set: `{"stops": ["conductor-phase-open"], "rules": ["push-verified", "conductor-run"]}` passes `check`, a `git push` with no passing verify is denied with the `push-verified` text, and `{"rules": ["conductor-run"]}` alone fails `check` naming `.agents/harness/hooked-rules/rules/conductor-run.md`.
- [ ] **Step 7: Run** `node scripts/modules.mts map`, then the unit test, `node scripts/build.mts`, the integration test and `pnpm run check:modules`. Expected: pass; `map` changes `modules/commits/AGENTS.md` and `docs/modules.md`.
- [ ] **Step 8: Commit** `feat(hooked-rules): ship the generic rules from their modules`.

### Task 2.4: Document shipped rules

**Files:**
- Modify: `modules/hooked-rules/skills/agent-harness-hooked-rules/SKILL.md`
- Test: `modules/hooked-rules/tests/unit/agent-harness-hooked-rules.test.mts` if it exists

- [ ] **Step 1:** Add a section "Shipped rules" after "Rule files": what a shipped rule is, the `rules` key with one JSON example that also shows `stops`, that a repository file with the same file name wins, and one line per shipped rule saying what it does and what it needs (the table in design D3). Keep the file under the size limit; move text to `references/` if it would pass it.
- [ ] **Step 2: Run** `node scripts/skills.mts validate` and the skill's content test. Expected: no error.
- [ ] **Step 3: Commit** `docs(hooked-rules): describe shipped rules`.

### Task 3.1: Point the marketplace at the built tag

**Files:**
- Modify: `scripts/skills/pages.mts`
- Test: `scripts/skills/pages.test.mts`

**Interfaces:**
- Produces: `export const builtTag = (version: string): string => \`dist-v${version}\``; `claudeMarketplace(market, version, slug)` (the `modules` parameter is dropped) writes `source: {source: 'git-subdir', url, path: 'skills/<name>', ref: builtTag(version)}`.

- [ ] **Step 1: Write the failing test:** change the two existing marketplace expectations in this file (the `alpha`/`beta` path table and the `demo-skill` entry, which expect `modules/<module>/skills/<name>` and a `v` ref) to `skills/<name>` and `dist-v<version>`; the generated `harness-audit` entry has path `skills/harness-audit` and ref `dist-v0.2.0`; the consistency checks (unlisted skill, entry without a folder, missing `SKILL.md`, non-empty output) still fail as before.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts scripts/skills/pages.test.mts`. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the unit test and, after a build, `tests/integrations/scripts/skills.test.mts`. Expected: pass.
- [ ] **Step 5: Commit** `feat(release): point the marketplace at the built tag`.

### Task 3.2: `scripts/publish-built.mts`

**Files:**
- Create: `scripts/publish-built.mts`, `scripts/publish-built.test.mts`
- Modify: `scripts/skills/git.types.mts`, `scripts/skills/git.mts` (the result gains `stderr?: string`, set by `realRun`; optional, so the fake runners in `scripts/pages-release.test.mts`, `scripts/skills/hooks.test.mts` and `scripts/skills/commit-msg.test.mts` stay valid; a reader uses `result.stderr ?? ''`)

**Interfaces:**
- Consumes: `builtTag`; `writeBuild`; `Run`, `realRun`.
- Produces: `export type Action = 'none' | 'push' | 'same' | 'differs'`; `export function releaseVersion(tagsAtHead: readonly string[]): string | null` (the version of the one tag matching `^v\d+\.\d+\.\d+$`, `null` when there is none); `export function decide(remoteTree: string | null, builtTree: string): Action` (`push` when the remote has no built tag, `same` when the trees are equal, `differs` otherwise); `export function isPublished(json: string): boolean` (true for the `gh release view --json isDraft,isPrerelease` output of a release that is neither); `export function publishBuilt(root: string, deps?: { run?: Run; build?: (root: string) => void; remote?: string }): number`, where `build` defaults to `writeBuild`; CLI `node scripts/publish-built.mts [--remote origin]`.

- [ ] **Step 1: Write the failing unit tests** with an injected `Run` that records calls and an injected `build` that writes two small files under `dist/skills/` (no Biome, so the preload holds):
  - `releaseVersion(['v0.3.0'])` is `0.3.0`; `[]`, `['dist-v0.3.0']` and `['v0.3.0-rc.1']` give `null`.
  - `decide` for its three cases.
  - no release tag at `HEAD` (`git tag --points-at HEAD` prints nothing): prints `nothing to publish`, returns 0, and runs no build and no push.
  - a release tag whose `gh release view v0.3.0 --json isDraft,isPrerelease` fails, or reports a draft or a prerelease: returns 1, prints `v0.3.0 has no published GitHub release` and `See README → Releasing → Recovery`, and runs no build and no push.
  - `push`: the calls are, in order, `git tag --points-at HEAD`; `gh release view v0.3.0 --json isDraft,isPrerelease`; `git rev-parse HEAD` (the source commit); the injected build; `git ls-remote --tags <remote> refs/tags/dist-v0.3.0`; in a temporary repository `git init`, `git add -A`, `git -c user.name=... -c user.email=... commit -m "build: skills 0.3.0 from <source sha>"`, `git rev-parse HEAD` and `git rev-parse HEAD^{tree}` (the built commit and tree); in the repository `git fetch <temporary path> HEAD`; `git push <remote> <sha>:refs/tags/dist-v0.3.0`. No call holds `--force`, `-f` or a `+` refspec.
  - `same`: the remote tag is fetched, its tree is read with `git rev-parse <sha>^{tree}`, no push is made, returns 0.
  - `differs`: returns 1, the output names both trees, no push is made.
  - a failing push returns 1 and prints the runner's `stderr`.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts scripts/publish-built.test.mts`. Expected: fail.
- [ ] **Step 3: Implement.** The temporary repository holds exactly `skills/<name>/...`: copy `dist/skills/` to `<tmp>/skills/`. Never run a command that writes the repository's index, working tree, a branch or a local tag. Remove the temporary repository in every case.
- [ ] **Step 4: Run** the test and `pnpm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `feat(release): publish built skills under a built tag`.

### Task 3.3: Wire the release

**Files:**
- Modify: `.github/workflows/release.yml`
- Create: `scripts/check-refs.mts`, `scripts/check-refs.test.mts`
- Test: `scripts/release-rules.test.mts`, `tests/integrations/scripts/release-lifecycle.test.mts`

**Interfaces:**
- Produces: `export function missingRefs(marketplace: unknown, remoteRefs: readonly string[]): string[]`; CLI `node check-refs.mts <marketplace.json> [--remote origin]` exits 1 and prints `ref <name> is not on the remote` per missing ref. The file imports only Node built-ins, so it runs from any folder.

- [ ] **Step 1: Write the failing tests:** `missingRefs` returns `[]` when every plugin ref is a remote tag, the missing name otherwise, and accepts a marketplace whose refs are `v1.5.0`; `scripts/check-refs.mts` has no relative import; `.releaserc.json` is unchanged (`prepareCmd` still builds the catalogs into `_release-check`, and no command in it pushes); in `release.yml` the release job has a step running `node scripts/publish-built.mts` after the semantic-release step; the Pages job has a step that copies `scripts/check-refs.mts` to `"$RUNNER_TEMP"` after the `main` checkout and before `Check out the release tag`, and a step running `node "$RUNNER_TEMP/check-refs.mts" _site/claude/marketplace.json` after the Pages build and before the upload, both with the same `if` as the build step.
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement.** The release job keeps `contents: write`; its `publish-built` step gets `GH_TOKEN: ${{ github.token }}` for `gh release view`, and the test of step 1 asserts it. The Pages job's checkout has `persist-credentials: false`; `git ls-remote` on a public repository needs none, so give the check step no token.
- [ ] **Step 4: Add to** `tests/integrations/scripts/release-lifecycle.test.mts` a case that proves the old-release path with real git: in a fixture repository, check out a commit that has no `scripts/check-refs.mts`, run the copy made beforehand against a marketplace naming an existing `v` tag and against one naming a missing ref. Expected: exit 0, then exit 1 naming the ref.
- [ ] **Step 5: Run** the tests. Expected: pass.
- [ ] **Step 6: Commit** `ci(release): push the built tag after the release and check refs before Pages`.

### Task 3.4: Prove the published form end to end

**Files:**
- Create: `tests/integrations/scripts/publish-built.test.mts`

- [ ] **Step 1: Write the test:** create a bare remote and a fixture repository (helpers in `tests/support/skills-repo.mts` and `tests/support/git.mts`) holding one tool skill and one text skill, with a file in the tool whose bytes are not valid UTF-8 text boundaries (a non-ASCII character) and a file already staged in the fixture's index. Use a `file://` URL for the remote, so git honours `--depth`. `gh` is not available in a test: pass a `run` that answers `gh release view` itself and hands every other command to `realRun`. Tag the commit `v0.3.0`, push it, run `publishBuilt(root, { run })`; then assert: `git ls-tree -r --name-only dist-v0.3.0` on the remote lists only paths under `skills/` including the tool's `cli.mjs` and both `SKILL.md` files; the tagged commit has no parent; `git branch -a --contains` it is empty; the fixture's `git status --porcelain` and `git tag` are what they were before the call; `git clone --depth 1 --branch dist-v0.3.0 file://<remote>` works, `git cat-file -e <main commit>` fails in the clone, the cloned files equal `dist/skills/` byte for byte, and the cloned tool's `install` into a second fixture then `check` exit 0. A second `publishBuilt` returns 0 and the remote tag's commit is unchanged. After a source change that is committed and tagged nowhere, `publishBuilt` prints `nothing to publish`. With the remote's `dist-v0.3.0` replaced by a different tree in the fixture setup, `publishBuilt` on the `v0.3.0` commit returns 1 and the tag is unchanged. A commit without a `v` tag returns 0 and pushes nothing. The orphan path: with `v0.4.0` pushed and `gh release view` answering "not found", `publishBuilt` returns 1 and the remote has no `dist-v0.4.0`; after the tag is deleted, a new commit is tagged `v0.4.0` and the answer is "published", `publishBuilt` pushes `dist-v0.4.0` with that new commit's skills.
- [ ] **Step 2: Run** it with the integration command. Expected: pass (task 3.2 is done); if it fails, fix `publish-built.mts`, not the assertions.
- [ ] **Step 3: Commit** `test(release): prove the built tag installs`.

### Task 3.5: Release text in the README

**Files:**
- Modify: `README.md` (Releasing, Recovery, install sections)

- [ ] **Step 1:** State that a release also pushes `dist-v<version>` with the built skills, that the marketplace installs from it, that tool skills are installed from a release and not from `main`, and what to do when a run failed after the release tag and before the built tag (run the Release workflow again: on the same commit it publishes the built tag, and after new merges it releases a new version). Remove any sentence that says built files are committed.
- [ ] **Step 2: Run** `node .agents/harness/instruction-files/cli.mjs lint` and `node scripts/skills.mts validate`. Expected: pass.
- [ ] **Step 3: Commit** `docs: describe the built tag in the release notes`.

### Task 4.1: `scripts/harness-pin.mts <version>`

**Files:**
- Create: `scripts/harness-pin.mts`, `scripts/harness-pin.test.mts`, `tests/integrations/scripts/harness-pin.test.mts`

**Interfaces:**
- Consumes: `builtTag`; `Run` with `stderr`.
- Produces: `export const RECORD = '.agents/harness/release.json'`; `export type PinRecord = { release: string; commit: string }` (in a `.types.mts` file); `export function readRecord(root: string): PinRecord | null`; `export function toolOrder(lockTools: readonly string[]): string[]` (`hook-runtime` first, the rest as given); `export function findBuiltTool(extracted: string, tool: string): string | null` (the folder under `skills/*/assets/<tool>` whose `tool.json` `name` is `<tool>`); `export function pin(version: string, root: string, run?: Run): number`; `export function main(argv: string[], root?: string, run?: Run): number`.

- [ ] **Step 1: Write the failing unit tests:** `toolOrder(['commits','hook-runtime','verify-gate'])` is `['hook-runtime','commits','verify-gate']`; `readRecord` returns `null` for a missing file and the object for `{"release":"0.2.0","commit":"abc"}`; `pin('abc', …)` returns 1 with no git call; a failing `git rev-parse --verify refs/tags/dist-v9.9.9^{commit}` returns 1 and the message holds `dist-v9.9.9` and `git fetch --tags`; a present built tag with a failing `refs/tags/v0.3.0` returns 1 naming `v0.3.0`; a non-empty `git status --porcelain` returns 1 with `the working tree must be clean` and no later call.
- [ ] **Step 2: Write the failing integration test** on a fixture repository that has an older built tool set installed and committed, and local tags `v0.2.0` and `dist-v0.2.0` (the built tag made with `publishBuilt` against a bare remote and fetched, so it exists locally): after `pin('0.2.0')` every `.agents/harness/<tool>/` equals the tag's tool byte for byte, each tool's `check` exits 0 and `release.json` holds `0.2.0` and the tag's commit. With an installed file edited and committed, it returns 1 with that tool's check message and the hint to restore `.agents/harness` from a commit where its check passes, and `git status --porcelain` is empty; after `git checkout <the commit before the edit> -- .agents/harness` and a commit, every tool's `check` passes and `pin('0.2.0')` succeeds. With a tag that lacks an installed tool it returns 1 naming the tool. With a built tool whose `update` fails for the second tool in the order (the fixture's built tag holds a `cli.mjs` that exits 1) and a `run` wrapper that, when it sees that update, adds an untracked file and edits a tracked file in the working tree: it returns 1 naming the tool, and `git status --porcelain` lists exactly those two paths with their content intact. With a `run` wrapper that edits `.agents/harness/lock.json` in the working tree during the updates, a pin whose updates all pass returns 1 naming that path and copies nothing. With a `run` wrapper that commits a change to `opencode.json` in the working tree during the updates, it returns 1 saying the working tree moved, copies nothing, and that commit's content is intact. `git worktree list` shows no extra checkout and the temporary folder is gone in every case.
- [ ] **Step 3: Run** both. Expected: fail.
- [ ] **Step 4: Implement.** Order: validate the version; both tags; clean tree; `start = git rev-parse HEAD`; `git worktree add --detach <tmp>/stage <start>`; `git archive --format=tar --output=<tmp>/built.tar dist-v<version> skills` then `tar -xf <tmp>/built.tar -C <tmp>/built`; every lock tool has a built tool; preflight `node .agents/harness/<tool>/cli.mjs check` in the stage for every tool; each update is `node <built tool>/cli.mjs update` with `cwd` the stage; write the record in the stage, with a trailing newline. Then apply: `git status --porcelain -z --untracked-files=all` in the stage lists the paths to copy or delete; first `git rev-parse HEAD` must still be `start`, else return 1 saying the working tree moved; then for each path the working tree's file must equal that commit's (`git diff --quiet <start> -- <path>`, or absent where the commit has none), else return 1 naming the path before anything is copied; then copy or delete path by path. Always `git worktree remove --force <tmp>/stage` and remove `<tmp>`. Run no `git checkout`, `git reset`, `git restore` or `git clean` on the working tree. Keep `pin` under the function limits by one function per stage.
- [ ] **Step 5: Run** both. Expected: pass.
- [ ] **Step 6: Commit** `feat(harness): install a named release of the tools`.

### Task 4.2: `--check` and `--status`

**Files:**
- Modify: `scripts/harness-pin.mts`, `scripts/harness-pin.test.mts`, `tests/integrations/scripts/harness-pin.test.mts`

**Interfaces:**
- Produces: `export function checkPin(root: string, allowUnpinned: boolean, run?: Run): number`; `export function status(root: string, run?: Run): number`; `export function releases(tags: readonly string[]): string[]` (versions that have both `v<version>` and `dist-v<version>`, in version order); `export function newer(all: readonly string[], pinned: string): string[]`.

- [ ] **Step 1: Write the failing tests.** Unit: `releases(['v0.2.0','dist-v0.2.0','dist-v0.10.0','v0.10.0','dist-v0.3.0','v0.9.0'])` is `['0.2.0','0.10.0']`; `newer(['0.2.0','0.3.0','0.10.0'], '0.2.0')` is `['0.3.0','0.10.0']`. Integration: no record returns 1 naming `not pinned`, and with `--allow-unpinned` prints `not pinned to a release` and returns 0; a pinned fixture returns 0; after one tool is updated from a different build (so files and lock agree with each other) `--check` returns 1 and names the differing files, a missing file and an extra file each by path; a record whose tag is absent returns 1 naming the tag and `git fetch --tags`; a record whose commit differs from the tag's returns 1 naming both commits; `--status` two releases behind prints the pinned version, the newest version and `2`, and returns 0; `--status` with no record prints `not pinned to a release` and the newest release, and with no record and no version that has both tags prints that no release has a built tag, returning 0 both times.
- [ ] **Step 2: Run.** Expected: fail.
- [ ] **Step 3: Implement** `--check` by extracting the tag as in task 4.1 and comparing with a file walk written in the script.
- [ ] **Step 4: Run.** Expected: pass.
- [ ] **Step 5: Commit** `feat(harness): check and report the pinned release`.

### Task 4.3: Run the pin check in CI

**Files:**
- Modify: `.github/workflows/validate.yml`
- Test: the workflow test of task 1.3

- [ ] **Step 1: Update the test first:** the `validate` job runs `node scripts/harness-pin.mts --check --allow-unpinned` and `node scripts/harness-pin.mts --status` after the install checks. Run it. Expected: fail.
- [ ] **Step 2: Implement** the two steps.
- [ ] **Step 3: Run** the test and `node scripts/harness-pin.mts --check --allow-unpinned`. Expected: pass; the command prints `not pinned to a release`.
- [ ] **Step 4: Commit** `ci: check the installed tools against their release`.

### Task 5.1: The `skill-authoring` module, shared code, tool and skill

One commit: the build needs the tool's skill folder, and the boundary check needs the manifest, the instruction files and the marketplace entry together.

**Files:**
- Create: `modules/skill-authoring/module.json`, `AGENTS.md`, `CLAUDE.md`; `modules/skill-authoring/api/lib/conventions.mts`, `conventions.types.mts`, `template.mts`, each with a `*.test.mts`; under `modules/skill-authoring/src/skill-authoring/`: `tool.json` (`{"name": "skill-authoring", "version": "0.1.0", "handler": false}`), `cli.mts`, `lib/frontmatter.mts`, `lib/check.mts`, `lib/new.mts`, each with a `*.test.mts`; `modules/skill-authoring/skills/skill-authoring/SKILL.md`; `modules/skill-authoring/tests/unit/skill-authoring.test.mts`
- Modify: `modules/onboarding/module.json` (`uses` gains `skill-authoring`), `modules/repo.json` (`specs` gains `harness-release-pin`), `.claude-plugin/marketplace.json` (entry `skill-authoring`, `source` `./modules/skill-authoring/skills/skill-authoring`, `category` `development`, no `version`), `README.md` (Skills table row), root `AGENTS.md` (one module line; free a line by joining two neighbouring bullets under "Node code" so the file stays within its cap)

**Interfaces:**
- `module.json`: `name` `skill-authoring`; `description` "Creates skills from a template and checks skill folders against the Agent Skills conventions, in any repository."; `layer` `checks`; `uses` `[]`; `external` `[]`; `offers` `{"api": ["lib/conventions.mts", "lib/conventions.types.mts", "lib/template.mts"], "contracts": [], "extensionPoints": []}`; `specs` `["skill-authoring"]`; `tools` `{"skill-authoring": {"skill": "skill-authoring", "copy": ["skill-authoring/api/lib/conventions.mts", "skill-authoring/api/lib/template.mts"]}}`, as `hook-runtime` copies its own `api/` files; `misplaced` `[]`.
- `api/lib/conventions.mts`, moved from `scripts/skills/validate.mts` with values and messages unchanged: the constants `NAME_RE`, `SPEC_KEYS`, `RESERVED_PREFIXES`, `RESERVED_NAMES`, `MAX_SKILL_LINES`; `export function checkName(name: unknown, where: string, errors: string[]): void`; `export function checkDescription(desc: unknown, where: string, errors: string[]): void`; `export function checkMetadata(meta: unknown, where: string, errors: string[]): void`; `export function checkFrontmatter(fm: Record<string, unknown>, dirName: string, where: string, text: string, report: Report, show: Show): void`, where `Report = { errors: string[]; warnings: string[] }` and `Show = (value: unknown) => string` are in `conventions.types.mts`. `show` replaces the two `pyStr` calls. The file imports nothing outside Node built-ins and reads no file.
- `api/lib/template.mts`: `export const TEMPLATE: string`, today's `template/SKILL.md` text with `{{name}}` and `{{description}}`; `export function asciiJson(json: string): string`, moved from `scripts/skills/pyformat.mts`; `export function renderTemplate(name: string, description: string): string`, today's `renderTemplate` of `scripts/skills/new.mts` with one change: `export function yamlName(name: string): string` returns the name as it is when it matches `/^[a-z]/` and is not one of `y`, `n`, `yes`, `no`, `on`, `off`, `true`, `false`, `null`, and in double quotes otherwise, and the template's `{{name}}` gets that; and both placeholders are filled with a replacement function (`replaceAll('{{description}}', () => text)`), never a replacement string, so `$` sequences in a description are not interpreted; `export function checkNewDescription(description: string, errors: string[]): void`, today's `checkDescription` of `new.mts` with its one combined message.
- `src/.../lib/frontmatter.mts`: `export function readFrontmatter(text: string): { ok: true; data: Record<string, unknown> } | { ok: false; reason: 'missing' | 'unreadable' }`. Reads exactly the forms the spec lists (Requirement: Checking skills); everything else is `unreadable`, a byte order mark included. CRLF is accepted. A plain value is read only when it starts with a letter and is not a YAML 1.1 boolean or null word; that is narrower than the repository reader on purpose.
- `src/.../lib/check.mts`: `export function checkSkills(skillsDir: string, shown: string): { findings: Finding[]; skills: number }`, with `Finding = { level: 'error' | 'warning'; path: string; message: string }`; its `show` prints a string as it is, `undefined` and `null` as `None`, and an array of strings as Python prints a list (`['a', 'b']`).
- `src/.../lib/new.mts`: `export function newSkill(skillsDir: string, name: string, description: string): { code: number; messages: string[]; path?: string }`; it collects every failure before it writes and creates `<skillsDir>` recursively. It also refuses a name that ends with a line break, which `NAME_RE` accepts for the validator's sake, with the message `name must not end with a line break`.
- `cli.mts`: `new <skills-dir> <name> <description>`; `check <skills-dir> [--json]`; summary line `<n> skill(s), <e> error(s), <w> warning(s)`; exit 1 on any error.

- [ ] **Step 1: Copy the expected messages.** Read every message `scripts/skills/validate.mts` and `scripts/skills/new.mts` produce for a name, a frontmatter and a description, and write them unchanged as expectations in `conventions.test.mts` and `template.test.mts`: `name is required`; longer than 64 (counted in code points); bad characters; reserved prefix and reserved name; `name '<name>' must match its directory '<dir>'`; `description is required`; `description is <n> characters (max 1024)`; `description must not contain '<' or '>'`; `description must start with "Use when"`; `metadata must be a map of string values (quote numbers)`; the non-spec keys warning with the list as `show` prints it; the size warning; `description must be at most 1024 characters with no '<' or '>'`.
- [ ] **Step 2: Write the reader tests** in `frontmatter.test.mts`: each supported form and CRLF; and one case each that gives `unreadable`: a byte order mark, an anchor, an alias, a tag (`!foo x`), a flow mapping, a flow sequence, a block sequence, a `|` and a `>` block scalar, a second nesting level, a value continued on the next line, a second document, the plain values `yes`, `No`, `on`, `Y`, `n`, `True`, `~`, `null`, `12`, `-1`, `.5`, `1.5`, `1e3`, `2026-01-01`, a plain value holding `: ` and one holding ` #`, a duplicate key, a tab. No `---` gives `missing`.
- [ ] **Step 3: Write** `check.test.mts` and `new.test.mts`: a missing `SKILL.md`; missing frontmatter; an unreadable frontmatter gives exactly one finding, `frontmatter uses YAML this check does not read`; a clean skill gives none; a new skill passes `checkSkills` with no finding; `new` into a `skills/` folder that does not exist creates it; a reserved name together with a description holding `<` returns code 1 with two messages and writes nothing; the name `demo\n` returns code 1 and writes nothing; an existing skill folder returns code 1 and writes nothing; a description with `—` gives the same file text as `renderTemplate`; for each of the names `3d-tools`, `1e3`, `yes` and `on`, `new` writes the name in double quotes and `checkSkills` on the result has no finding; the descriptions `Use when debugging $$ in shell`, `Use when $& x` and `Use when $' x` are read back unchanged by `readFrontmatter`.
- [ ] **Step 4: Write the skill content test** `modules/skill-authoring/tests/unit/skill-authoring.test.mts`: the skill's files contain no `modules/` and no `scripts/` path; `SKILL.md` names `assets/skill-authoring/cli.mjs`, `new` and `check`; the description starts with `Use when`.
- [ ] **Step 5: Run** `node scripts/unit-tests.mts "modules/skill-authoring/**/*.test.mts"`. Expected: fail.
- [ ] **Step 6: Implement** the `api/` files by moving the code, then the tool. Do not change `scripts/skills/` yet; task 5.2 switches it over, and until then the two copies of the checks exist side by side.
- [ ] **Step 7: Write** `SKILL.md`. Description: "Use when creating a new Agent Skill, or when checking existing skills against the conventions (name, frontmatter keys, description, size and structure): scaffolding a skill folder from the template, reviewing a skills folder before publishing, or explaining a convention finding." Sections: When to use; Create a skill (the `new` command, then what to write); Check skills (the `check` command, how to read findings, and what frontmatter the check does not read); The conventions and why each exists; Keeping a skill small (`references/`). Write `AGENTS.md` (a two-sentence scope and an empty generated block) and `CLAUDE.md` (`@AGENTS.md`).
- [ ] **Step 8: Run** `node scripts/modules.mts map`, then the unit tests, `node scripts/build.mts`, `pnpm run check:modules`, `node scripts/skills.mts validate`, `pnpm dlx @anthropic-ai/claude-code@2.1.330 plugin validate .` and `node .agents/harness/instruction-files/cli.mjs lint`. Expected: pass, and `dist/skills/skill-authoring/assets/skill-authoring/cli.mjs` exists. The pending specs of this change count as owned through the change's `specs/` folder.
- [ ] **Step 9: Run the built tool:** `node dist/skills/skill-authoring/assets/skill-authoring/cli.mjs check modules/planning/skills`. Expected: exit 0 and a summary line with `0 error(s)`.
- [ ] **Step 10: Commit** `feat(skill-authoring): add the module, its shared conventions, tool and skill`.

### Task 5.2: `scripts/skills` uses the shared code

**Files:**
- Modify: `scripts/skills/validate.mts`, `scripts/skills/new.mts`, `scripts/skills/pyformat.mts` (imports `asciiJson` from the `api/` file and exports it again for `pages.mts`), `scripts/skills.mts` (lazy loading and the `new` help line), `tests/support/fixtures/skills-cli/` (the golden help text), and the fixture setup of `scripts/skills/new.test.mts`, `scripts/skills.test.mts` and `tests/integrations/scripts/skills.test.mts`
- Create: `scripts/skills/frontmatter-agreement.test.mts`
- Delete: `template/`

- [ ] **Step 1: Run the existing tests** (`scripts/skills/validate.test.mts`, `new.test.mts`, `pages.test.mts`, `scripts/skills.test.mts`, and after a build `tests/integrations/scripts/skills.test.mts`). Expected: pass. Their expected output is the contract of this task. Only three things in them change, and nothing else may: fixture setup that wrote or copied `template/SKILL.md` (`scripts/skills/new.test.mts`, `scripts/skills.test.mts`, `tests/integrations/scripts/skills.test.mts`) stops doing so, and the expected `SKILL.md` text of a generated skill stays a literal in the test, not a call to the new code; a fixture that copies `scripts/` to run `validate`, `new` or `build-pages` also copies `modules/skill-authoring/api/`, so the module list in its expected `--module must name one of: …` message gains `skill-authoring`; the `new` help line and its golden file stop naming `template/SKILL.md` ("creates a skill from the skill-authoring template"); and a generated skill whose name does not start with a letter, or is a YAML boolean or null word, has that name in double quotes, and a description holding `$$`, `$&` or `$'` is written as given.
- [ ] **Step 2: Write** `scripts/skills/frontmatter-agreement.test.mts` (a repository-script test, so it has `node_modules` and does not run in `test:tools`): for every `modules/*/skills/*/SKILL.md`, the tool's `readFrontmatter` is `ok` and its `data` deep-equals the `data` of `readFrontmatter` from `scripts/skills/frontmatter.mts`; the same for a table of the supported forms (plain, double-quoted with escapes, single-quoted with `''`, one level under `metadata`, CRLF). A byte order mark and `1e3` are not in the table: the tool refuses both, and the repository reader's handling of them is not changed or asserted here. Also assert, for the names `3d-tools`, `1e3`, `yes` and `on`, that `renderTemplate` output read by both readers gives that name as a string; and for the three `$` descriptions of task 5.1, that both readers give the description as it was passed. Run it. Expected: pass already, since task 5.1 built the reader; a failure here is a defect of the reader's subset and is fixed in the reader, by reading the form correctly or by refusing it.
- [ ] **Step 3: Implement.** In `scripts/skills.mts` replace the static imports of `./skills/new.mts`, `./skills/pages.mts` and `./skills/validate.mts` with `await import(...)` inside the three subcommands (keep `MissingYamlError` reachable: import `./skills/frontmatter.mts` the same way, where it is caught); `check-commit-msg` and `install-hooks` keep their static imports. `validate.mts` imports `checkName` and `checkFrontmatter` from `modules/skill-authoring/api/lib/conventions.mts`, passes `pyStr` as `show`, exports `checkName` again for its callers, and loses its own copies and constants; it keeps `checkSkill`, `skillDirs`, `skillFolder`, `moduleNames`, the duplicate check and the marketplace checks. `new.mts` imports `renderTemplate` and `checkNewDescription` and no longer reads a template file.
- [ ] **Step 4: Delete** `template/` and remove it from `README.md`, `AGENTS.md` and any code in `scripts/modules/` that names it.
- [ ] **Step 5: Run** the tests of step 1 and step 2, and `pnpm run check:modules`. Expected: pass, with the existing fresh-clone cases (`check-commit-msg` in a copy of `scripts/` and `.agents/harness/commits/` alone, and `validate` without `node_modules` printing the `yaml` hint) still passing; a search for `MAX_SKILL_LINES =` and `RESERVED_NAMES =` under `scripts/` finds nothing.
- [ ] **Step 6: Commit** `refactor(scripts): take skill conventions and the template from skill-authoring`.

### Task 6.1: Stop generating `docs/modules.md`

**Files:**
- Modify: `scripts/modules/map.mts`, `scripts/modules/map.test.mts`, `scripts/modules.mts`, `scripts/modules.test.mts` (its two expectations that name `docs/modules.md`), `tests/integrations/scripts/modules.test.mts`

**Interfaces:**
- Produces: `MAP_FILE` and `renderMap` are deleted; `checkMap(set)` and `writeMap(set)` take no crossing list and handle only the `AGENTS.md` blocks.

- [ ] **Step 1: Change the tests:** `writeMap` on a fixture changes only `modules/*/AGENTS.md`; `checkMap` reports a stale block naming that module's `AGENTS.md` and reports nothing about `docs/`.
- [ ] **Step 2: Run.** Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests, `pnpm run test:unit` and `node scripts/modules.mts map --check`. Expected: pass.
- [ ] **Step 5: Commit** `refactor(modules): keep the module map in each AGENTS.md only`.

### Task 6.2: Delete `docs/`

**Files:**
- Delete: `docs/modules.md`, `docs/features.md`
- Modify: every file found by `grep -rln "docs/modules.md\|docs/features.md" README.md AGENTS.md modules scripts tests .github .agents/hooked-rules`

- [ ] **Step 1:** Delete the folder and fix each reference: remove it, or point at `modules/<module>/module.json` and the module's `AGENTS.md`. In `scripts/verify.mts` and `scripts/affected.mts` remove `docs/modules.md` from the boundary-check paths, and update their tests (the scenario "A hand-edited or deleted module map" now uses `modules/commits/AGENTS.md`). Leave `openspec/specs/` alone: the archive step syncs this change's deltas into it.
- [ ] **Step 2: Verify.** The grep above prints nothing; `pnpm run check` passes.
- [ ] **Step 3: Commit** `docs: remove the docs folder`.

### Task 7.1: Instructions

**Files:**
- Modify: root `AGENTS.md`, `README.md`, `modules/hooked-rules/AGENTS.md`, `modules/commits/AGENTS.md`, `modules/execution/AGENTS.md`, `modules/superspec-guards/AGENTS.md`, `modules/skill-authoring/AGENTS.md` (hand-written scope lines only)

- [ ] **Step 1:** In the root `AGENTS.md`: the opening paragraph and "Node code" say that tools are source under `modules/<module>/src/<tool>/`, that `pnpm run build` writes the installable skills to the gitignored `dist/`, that `.agents/harness/` is an installed release changed only by `node scripts/harness-pin.mts <version>`, and that a module ships a rule in its `rules/` folder. Remove "committed `.mjs`" and `docs/` mentions. Workflow step 1 names `node scripts/skills.mts new` as before and the `skill-authoring` skill for the conventions. Keep the file within the instruction-file cap.
- [ ] **Step 2:** In each listed module `AGENTS.md`, add one sentence for what the module now also holds (its `rules/`, or the new module's scope). In `modules/superspec-guards/AGENTS.md` replace "it has no skill and no code of its own yet" with a sentence that it ships the `superspec-finalize` rule and still has no skill or tool.
- [ ] **Step 3: Run** `node scripts/modules.mts map`, `node .agents/harness/instruction-files/cli.mjs lint`, `node .agents/harness/hooked-rules/cli.mjs pointers --check`. Expected: pass.
- [ ] **Step 4: Commit** `docs: describe source, built skills and the installed release`.

### Task 7.2: Final checks

- [ ] **Step 1: Run from a clean tree:** `rm -rf dist && pnpm run check`. Expected: exit 0.
- [ ] **Step 2: Run** `node scripts/skills.mts validate` and `pnpm dlx @anthropic-ai/claude-code@2.1.330 plugin validate .` (the version `validate.yml` pins). Expected: no error.
- [ ] **Step 3: Run** `node scripts/harness-pin.mts --check --allow-unpinned`. Expected: `not pinned to a release`, exit 0.
- [ ] **Step 4: Prove nothing built is tracked and the installed copy is untouched:** `git ls-files dist 'modules/*/skills/*/assets/*/*.mjs'` prints nothing; `git diff --stat origin/main -- .agents/harness .agents/harness.json` prints nothing; `git diff --stat origin/main -- .agents/hooked-rules` lists only `repo-harness-tools.md`.
- [ ] **Step 5:** `openspec validate restructure-repo-around-modules`. Expected: valid.

### Task 8.1: One frontmatter reader

Tasks 5.1 and 5.2 built two readers and an agreement test. This task replaces that part of them; where they differ, this task holds.

**Files:**
- Move: `modules/skill-authoring/src/skill-authoring/lib/frontmatter.mts`, `frontmatter.types.mts` and `frontmatter.test.mts` to `modules/skill-authoring/api/lib/`
- Modify: `modules/skill-authoring/module.json` (`offers.api` gains `lib/frontmatter.mts` and `lib/frontmatter.types.mts`; the tool's `copy` gains `skill-authoring/api/lib/frontmatter.mts`), `modules/skill-authoring/src/skill-authoring/lib/check.mts` and the tests that import the reader, `scripts/skills/validate.mts`, `scripts/skills/pages.mts`, `scripts/skills.mts` and its golden help `tests/support/fixtures/skills-cli/help.out`, and the tests `scripts/skills/validate.test.mts`, `scripts/skills/pages.test.mts`, `scripts/skills.test.mts`, `tests/integrations/scripts/skills.test.mts`
- Create: `scripts/skills/yaml.mts` (`loadYaml`, `pyYamlTags`, `MissingYamlError` and what they need, moved unchanged)
- Delete: `scripts/skills/frontmatter.mts`, `scripts/skills/frontmatter.test.mts`, `scripts/skills/frontmatter-agreement.test.mts`

**Interfaces:**
- `readFrontmatter(text: string): FrontmatterResult`, unchanged.
- `export const FRONTMATTER_PROBLEMS: { missing: string; unreadable: string }` in the same file, the two messages `check.mts` holds today as `REASONS`.

- [ ] **Step 1: Write the failing tests.** In `validate.test.mts`: no frontmatter gives `error: modules/demo/skills/a/SKILL.md: frontmatter is missing or not delimited by '---'`; `description: |`, `!foo x`, `? [a, b]`, an unquoted `yes` and `1e3` each give `error: …/SKILL.md: frontmatter uses YAML this check does not read`, the skill is not counted, and there is no other finding for its `SKILL.md`. The existing cases whose input the reader refuses change to this message: the trailing line break in a name, `metadata` with a number, scalar metadata, and every other case the first run shows. Keep a convention finding that only such an input reached (a metadata value that is not a string) covered in `conventions.test.mts`, which takes parsed values; add it there when it is missing. In the reader's test: every `SKILL.md` of this repository is not read there, because `api/` tests run in the Node 24 job on a copy of the repository like the others; put that case in `validate.test.mts`, using `skillDirs`: each is `ok` and its `name` equals the folder. Move the agreement test's cases that hold without `yaml` (names and `$` descriptions from `renderTemplate` read back) into the reader's test.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement.** `checkSkill` in `validate.mts` reads the file as text and passes the text with CRLF turned into LF to `checkFrontmatter`, as `check.mts` does. `stampReadsBack` in `pages.mts` reads the file and uses the shared reader. `isMissingYaml` in `scripts/skills.mts` imports `./skills/yaml.mts`. Remove what nothing uses any more, `PyFloat` handling included only when `yaml.mts` and `pages.mts` do not need it.
- [ ] **Step 4: Dependencies.** In `tests/integrations/scripts/skills.test.mts` the case in which `validate` without `node_modules` prints the `yaml` hint now expects a pass. In `scripts/skills.test.mts` the mocked `MissingYamlError` case moves from `validate` to `build-pages`. `buildThenPages` in `scripts/skills.mts` calls `loadYaml` before `writeBuild`, which needs Biome and would fail first; a new integration case runs `build-pages --version 0.9.0 --out <dir>` in a copy without `node_modules` whose `demo` module has a tool, and expects exit 1, the hint on stderr, no `dist/` and no output directory. The top help in `scripts/skills.mts` and `help.out` say that only `build-pages` needs the `yaml` package.
- [ ] **Step 4a: Pages tests.** `build-pages` validates before it stamps, so in `pages.test.mts` every end-to-end case whose frontmatter the shared reader refuses (the byte order mark case, and the cases of "a stamp failure leaves no catalog" and "rejects frontmatter layouts the stamp cannot place" that it refuses) now expects exit 1 with the validation finding that names the skill, on the stream `validate` prints to, no output directory and no `.build-*` folder. Keep each layout's stamp behavior covered by calling `stampSkill` directly with the same source and the message or output the case expects today. A case the reader accepts keeps its expectation. `skill-distribution-catalogs` still holds: the build exits non-zero and names the skill.
- [ ] **Step 5: Run** `node scripts/modules.mts map`, `pnpm run check:modules`, `pnpm run typecheck`, `pnpm run test:unit`, `node scripts/build.mts`, `tests/integrations/scripts/skills.test.mts`, `node scripts/skills.mts validate`, and `node dist/skills/skill-authoring/assets/skill-authoring/cli.mjs check modules/planning/skills`. Expected: pass. `grep -rn "from 'yaml'\|import('yaml')" scripts` names only `yaml.mts` and `pages.mts`.
- [ ] **Step 6: Commit** `refactor(skill-authoring): read frontmatter with one shared reader`.

### Task 8.2: Format Markdown with Biome

**Files:**
- Modify: `biome.json`, `package.json` (`lint`, `format`), `scripts/affected.mts`, `scripts/verify.mts` (`fullUnits`), `scripts/affected.test.mts`, `scripts/verify.test.mts`, `tests/integrations/scripts/verify.test.mts`, `modules/onboarding/tests/integration/reminder.test.mts`
- Create: `tests/integrations/scripts/markdown-format.test.mts`

**Interfaces:**
- `export const LINT_PATHS: readonly string[]` in `scripts/affected.mts`: `modules`, `scripts`, `tests`, `contracts`, `.agents/hooked-rules`, `README.md`, `CLAUDE.md`. `fullUnits` runs `[BIOME, 'check', '--error-on-warnings', ...LINT_PATHS]`; a recorded turn end runs that unit whenever the plan lints any file, so it must cover the same files as `linted`.

- [ ] **Step 1: Write the planner tests** in `affected.test.mts`: Biome runs on `README.md`, `CLAUDE.md`, `modules/planning/skills/feature-rfc/SKILL.md`, `modules/commits/AGENTS.md`, `modules/commits/rules/commit-types.md`, `.agents/hooked-rules/repo-commit-types.md` and, on an edit, `contracts/harness-events/README.md`; it does not run on `AGENTS.md`, `modules/execution/skills/project-conductor/templates/restart-start.md`, a path under `openspec/`, `.agents/harness/`, `dist/` or a `fixtures/` folder, or on a deleted file. Update the existing expectations for Markdown paths. In `verify.test.mts`: `fullUnits` lints `LINT_PATHS`, `LINT_PATHS` equals the paths of the `lint` script in `package.json`, and a turn end after a pass with only `README.md` changed plans the lint alone. In `tests/integrations/scripts/verify.test.mts`: the exact Biome command in the recorded-run cases; "a docs-only turn end runs no check" uses an `openspec/` document outside any `specs/` folder; the recorded case that changes `README.md` expects the lint alone, then nothing on the same content; line 657's `README.md` case is updated the same way if its expectation changes; and a new case in which the lint fails after a `README.md` change makes the recorded turn end exit 1.
- [ ] **Step 2: Write** `markdown-format.test.mts` (integration: it runs Biome). In a temporary folder with this repository's `biome.json` without its `vcs` block, a Markdown file has the frontmatter line `gates: ["a*b*c_d"]`, a fenced example `---` / `trigger: always_on` / `---`, and an unaligned table. After `biome format --write`, the frontmatter and the lines between the fence markers are unchanged and the table is not. A second case records the boundary: the same example in a fence indented by two spaces still holds `trigger: always_on` between two `---` lines and gains no `##`; its indentation is not asserted. The repository's `lint` paths and exclusions: `biome check` on the root `AGENTS.md` alone reports that no file was processed.
- [ ] **Step 3: Run both.** Expected: fail.
- [ ] **Step 4: Implement.** In `biome.json`: remove `!modules/*/skills/**/*.md` and `!modules/*/rules`; add `!AGENTS.md`, `!contracts/harness-events/contract.json` and `!modules/*/skills/*/templates`; add `"markdown": {"parser": {"frontmatter": true}, "formatter": {"formatEmbeds": false}}`. `!AGENTS.md` matches the root file only. `lint` and `format` run over the paths of `LINT_PATHS`, and `fullUnits` uses `LINT_PATHS`. In `affected.mts`, `linted` accepts the same Markdown files. In `reminder.test.mts`, the policy row comparison splits each row into cells and trims them, and skips the separator row.
- [ ] **Step 5: Run** both tests, `scripts/verify.test.mts`, `tests/integrations/scripts/verify.test.mts` and the reminder test. Expected: pass. `pnpm run lint` fails now only on Markdown layout; task 8.3 fixes that, so commit without waiting for the full gate.
- [ ] **Step 6: Commit** `build: format Markdown with Biome`.

### Task 8.3: Format every Markdown file

- [ ] **Step 1: Run** `pnpm run format`. Change nothing by hand.
- [ ] **Step 2: Check** that the diff holds only `.md` files, that the frontmatter of each changed file is byte for byte what `HEAD` has, and that no text between fence markers changed (a script over `HEAD` and the working tree; the fence markers may).
- [ ] **Step 3: Run** `pnpm run lint`, `node scripts/skills.mts validate`, `node scripts/modules.mts map --check`, `node .agents/harness/hooked-rules/cli.mjs pointers --check`, `node .agents/harness/instruction-files/cli.mjs lint`, `node scripts/harness-contract.mts check`, `tests/unit/shipped-rules.test.mts`, then `pnpm test`. Expected: pass; a second `pnpm run format` changes nothing. The size warning for `harness-audit` stays a warning.
- [ ] **Step 4: Commit** `style: format Markdown` with nothing else in it.

### Task 8.4: Final checks again

- [ ] **Step 1: Run** task 7.2 again. In its step 4, `.agents/hooked-rules` may also list the files task 8.3 formatted, with no change to their frontmatter.
