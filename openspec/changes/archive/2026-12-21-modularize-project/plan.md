Planning: detailed

# Modularize the project: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move every skill, tool, test and spec of this repository into ten named modules under `modules/`, with manifests and a boundary check that fails on an undeclared crossing.

**Architecture:** A module is a folder with `module.json`, `AGENTS.md`, `api/`, `src/<tool>/`, `skills/<skill>/` and `tests/`. The repo scripts in `scripts/` stay at the top level; a new `scripts/modules.mts` checks the boundaries and writes the module map, and `scripts/build.mts` reads its tool list from the manifests. The move is one step with `git mv`, followed by switching each repo tool to the new paths.

**Tech Stack:** Node 26 for repo scripts (`.mts`, run without a build), Node 24 for the shipped tools' tests, `node:test`, Biome, `tsc` strict, pnpm. No new dependency.

**Spec:** `openspec/changes/modularize-project/` — `design.md` (D1–D9), `specs/module-structure/spec.md`, `specs/module-boundary-checks/spec.md`, and the sixteen delta specs under `specs/`. Read `tasks.md` for the task list; this plan's tasks carry the same numbers.

## Global Constraints

- No new dependency in `package.json`; the check starts no outside program other than `git`.
- Repo scripts are strict `.mts` with erasable syntax only; type-only declarations in `*.types.mts`.
- Unit tests (`*.test.mts` next to their source) start no outside program: the `--import` preload blocks it. Anything that needs `git` is an integration test.
- Tests never assert on wall-clock time.
- Biome: cognitive complexity at most 15 and at most 80 lines per function; never add or raise a `biome.json` override, never add `biome-ignore`.
- Never edit `modules/*/skills/*/assets/` or `.agents/harness/` by hand; `pnpm run build` and `pnpm run harness:update` write them.
- Each of the five `tool.json` files gets exactly one version bump in this pull request.
- The harness event contract acknowledgement waits for the owner's agreement (task 3.7).
- Commits follow Conventional Commits; the move is `refactor:`. Commit only when the owner has asked for commits in the session; otherwise keep the commit steps as checkpoints and leave the work uncommitted.
- Module names and order (map, features): `telemetry`, `hook-runtime`, `verify-gate`, `hooked-rules`, `commits`, `instruction-files`, `superspec-guards`, `planning`, `execution`, `onboarding`.
- File names fixed by the specs: `modules/<name>/module.json`, `modules/repo.json`, `modules/crossings.json`, `docs/modules.md`, `scripts/modules.mts`, generated block markers `<!-- modules:generated -->` / `<!-- /modules:generated -->`.

## Review Focus

1. A skill name inside a longer hyphenated word (`task-runner`, `agent-harness-verify-gate-x`) must not count as a mention — test in Task 1.4.
2. A Windows-style or `./`-prefixed relative specifier and a specifier with a query or `#` suffix must resolve like the plain form or be ignored, never crash — test in Task 1.3.
3. A `module.json` that is not valid JSON must give one finding naming the file, not a stack trace — test in Task 1.1.
4. `--write-crossings` run twice must give byte-identical output (stable sort, stable key order) — test in Task 1.5.
5. A repository with no `origin/main` and no `VERIFY_BASE` (a fresh clone of a fork) must fall back to `HEAD` and still pass on an unchanged list — test in Task 1.6.

## Dependencies and intermediate states

- Group 1 only adds files under `scripts/modules/`, `scripts/modules.mts` and one integration test. The tree passes every check after each task of group 1. `check:modules` exists as a script but is not part of `check`.
- Group 2, group 3 and 4.1–4.4 form the move. From 2.2 until 4.4 the tree does not pass its checks; each task's outcome is the narrower one it states. The verify gate compares against the merge base with `origin/main`, so a commit does not clear it, and it blocks turn end while a selected check fails. Run 2.2 to 4.4 as one uninterrupted stretch and treat the gate's block messages in that stretch as expected; do not end the turn in it, and do not stop to ask anything in it.
- The owner's agreement to the contract acknowledgement is asked before 2.2 (Task 2.1, Step 0), because no question can wait inside the stretch; 3.7 then acknowledges with that agreement.
- 3.2 needs 3.1 (the build reads manifests), 2.2 (the `harness:update` paths) and every edit of shipped source, comments included (2.3, 2.4). 3.4 needs 3.2 (`suites.test.mts`). 3.6 needs 1.6 (the base resolver). 3.7 needs the agreement asked in 2.1.
- Group 4 needs every task of 3. `pnpm run check` passes again after 4.5.
- Groups 5 and 6 need group 4.

---

## Task 1.1: Manifest loader

**Files:**
- Create: `scripts/modules/manifest.mts`, `scripts/modules/manifest.types.mts`, `scripts/modules/finding.types.mts`
- Test: `scripts/modules/manifest.test.mts`

**Interfaces:**
- Produces (`finding.types.mts`):
  ```ts
  export type Rule = 'files' | 'spec-owner' | 'cycle' | 'import' | 'api' | 'skill-name' | 'link' | 'link-broken'
    | 'misplaced' | 'crossings' | 'shrink' | 'map';
  export interface Finding { rule: Rule; file: string; target: string; module?: string; }
  ```
- Produces (`manifest.types.mts`): `Manifest` with exactly the fields of `module-structure` "Module manifest" (`name`, `description`, `layer: 'foundation'|'checks'|'workflow'|'onboarding'`, `uses: string[]`, `external: string[]`, `offers: { api: string[]; contracts: string[]; extensionPoints: { name: string; description: string }[] }`, `specs: string[]`, `tools: Record<string, { skill: string; copy: string[] }>`, `misplaced: { path: string; target: string; reason: string; marker?: string }[]`); `RepoManifest { specs: string[] }`; `ModuleSet { root: string; modules: Map<string, Manifest>; repo: RepoManifest; findings: Finding[] }`.
- Produces (`manifest.mts`): `loadModules(root: string): ModuleSet` — reads `modules/*/module.json` and `modules/repo.json`; every validation problem becomes a `files` finding whose `file` is the manifest path and whose `target` names the field.

- [ ] **Step 1: Write the failing tests** in `manifest.test.mts`, each on a fixture tree written with `tempDir({ files })` from `tests/support/temp.mts`:
  - `accepts a complete manifest` — the commits manifest from the spec's example, with a valid `hook-runtime` and `telemetry` manifest and a `modules/repo.json` in the same fixture; `findings` is `[]`, `modules.get('commits')!.uses` deep-equals `['hook-runtime']`.
  - `reports an unknown field` — extra `"owner": "x"`; one finding `{ rule: 'files', file: 'modules/commits/module.json', target: 'owner' }`.
  - `reports a wrong type` — `"uses": "hook-runtime"`; target `uses`.
  - `reports an unknown layer` — `"layer": "core"`; target `layer`.
  - `reports a name that differs from its folder` — folder `commits`, `"name": "commit"`; target `name`.
  - `reports a use or target naming no module` — `uses: ['reporting']` and a `misplaced` target `nowhere`; targets `reporting` and `nowhere`.
  - `reports invalid JSON once` — file content `{`; one finding with target `json`.
  - `reads repo.json` — `{"specs":["a"]}` gives `repo.specs` `['a']`; an extra field gives a finding on `modules/repo.json`.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts "scripts/modules/**/*.test.mts"` — expected: FAIL, module not found.
- [ ] **Step 3: Implement** `loadModules` with one small validator per field group (`validateTop`, `validateOffers`, `validateTools`, `validateMisplaced`), each under the Biome limits.
- [ ] **Step 4: Run** the same command — expected: PASS. Run `node_modules/.bin/biome check scripts/modules` and `pnpm run typecheck` — expected: clean.
- [ ] **Step 5: Commit** `feat(modules): load and validate module manifests`.

## Task 1.2: Structural rules

**Files:**
- Create: `scripts/modules/structure.mts`
- Test: `scripts/modules/structure.test.mts`

**Interfaces:**
- Consumes: `ModuleSet`, `Finding`.
- Produces: `checkFiles(set: ModuleSet): Finding[]`, `checkSpecOwners(set: ModuleSet): Finding[]`, `checkCycles(set: ModuleSet): Finding[]`.
  - A pending capability is `openspec/changes/<change>/specs/<name>/spec.md` containing a line `## ADDED Requirements`, with `<change>` not `archive`.
  - A cycle finding: `rule: 'cycle'`, `file: 'modules/<first>/module.json'`, `target` the cycle joined with ` -> ` starting at the alphabetically first module.

- [ ] **Step 1: Write the failing tests**, one per scenario of `module-boundary-checks` "Files and manifests are valid", "Every spec has one owner" and "Declared uses have no cycle": `a stray file` (`modules/notes.md` → `{rule:'files', file:'modules/notes.md'}`), `a folder without manifest`, `an offers.api path that does not exist`, `a new spec without an owner` (target `new-thing`), `a spec claimed twice` (two findings naming both modules), `a capability added by an open change` (no finding), `an abandoned capability` (finding), `an archived change does not count` (`openspec/changes/archive/x/specs/new-thing/spec.md` → finding), `a cycle` (target `hook-runtime -> hooked-rules -> hook-runtime`), `a use within a layer` (no finding).
- [ ] **Step 2: Run** `node scripts/unit-tests.mts "scripts/modules/**/*.test.mts"` — expected: the new tests FAIL.
- [ ] **Step 3: Implement** the three functions; cycles by depth-first search over `uses`.
- [ ] **Step 4: Run** — expected: PASS; Biome and typecheck clean.
- [ ] **Step 5: Commit** `feat(modules): check module files, spec owners and cycles`.

## Task 1.3: Import rule

**Files:**
- Create: `scripts/modules/imports.mts`
- Test: `scripts/modules/imports.test.mts`

**Interfaces:**
- Produces: `specifiers(source: string): string[]` — the string-literal specifiers of `import … from '<s>'`, `import '<s>'`, `import type … from '<s>'`, `export … from '<s>'` and `import('<s>')`; ignores computed `import(expr)`, comments and strings that are not specifiers. Strip a `?…` or `#…` suffix.
- Produces: `moduleOf(set: ModuleSet, rel: string): string | null` (module name for a repo-relative path under `modules/<name>/`), `checkImports(set: ModuleSet): Finding[]`. Every finding of this rule has `target` = the repo-relative resolved import path and `module` = the module that path lies in (`'scripts'` or `'tests/support'` for those folders): `rule: 'import'` for an undeclared module, an import into `scripts/`, or a top-level helper imported outside the module's `tests/` folder by a file that is not `*.test.mts`; `rule: 'api'` for a target not in `offers.api`. Two imports from one file into one module are two findings.

- [ ] **Step 1: Write the failing tests**:
  - `specifiers` cases: a static import, `import type`, `export { x } from`, literal `import('…')`, `import(pathToFileURL(x).href)` (ignored), a specifier with `?raw` (suffix stripped), one in a comment (ignored).
  - `checkImports` cases, one per scenario of "Imports stay within declared uses": an undeclared use, past the public entry, an api file not offered, a re-export of private code, a literal dynamic import, a computed load of a built asset (no finding), a test helper (`tests/support/temp.mts` from a `*.test.mts`: no finding), a module's helper uses a shared helper (`modules/execution/tests/support/doc-fence.mts` → no finding), source importing `tests/support/temp.mts` from `modules/commits/src/commits/cli.mts` (finding), a `./`-prefixed specifier resolves like the plain form, a specifier with a backslash (`'..\\x.mts'`) is ignored without an error, a `#fragment` suffix is stripped like `?raw`, and `two imports into one undeclared module are two findings` with distinct `target` values.
- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement**; scan only `.mts` files under `modules/`; resolve each relative specifier with `path.posix` from the importing file.
- [ ] **Step 4: Run** — expected PASS; Biome and typecheck clean.
- [ ] **Step 5: Commit** `feat(modules): check imports against declared uses and offers`.

## Task 1.4: Skill-name and link rules

**Files:**
- Create: `scripts/modules/skill-text.mts`
- Test: `scripts/modules/skill-text.test.mts`

**Interfaces:**
- Produces: `skillOwners(set: ModuleSet): Map<string, string>` (skill name → module, from `modules/*/skills/*/`), `mentions(text: string, name: string): boolean` (whole word with `[a-z0-9-]` as word characters), `checkSkillNames(set): Finding[]` (`rule: 'skill-name'`, `file` the skill file, `target` the skill name), `checkLinks(set): Finding[]` (`rule: 'link'`, `target` the link as written; a missing target or a target outside every skill is `rule: 'link-broken'`).
- Links are markdown `](<target>)` with a relative target. Strip a `#…` or `?…` suffix for the file lookup; the finding's `target` keeps the link as written. Resolve `../<skill>/<rest>` from the skill root to `modules/<owner>/skills/<skill>/<rest>`; a link from a nested file (`references/x.md`) is resolved from that file and then mapped the same way.

- [ ] **Step 1: Write the failing tests** for every scenario of "Skill text names only used modules' skills" and "Links between skills use the published layout", plus: `mentions('see task-runner', 'task-run')` is `false`; `mentions('use task-run.', 'task-run')` is `true`; `mentions('agent-harness-verify-gate-x', 'agent-harness-verify-gate')` is `false`; files under `assets/` are skipped; a link from `references/a.md` to `../../rfc-breakdown/SKILL.md` resolves to the planning skill; `../task-publishing/SKILL.md#publish` resolves and is a crossing with that exact target; `references/x.md#part` inside the same skill gives no finding.
- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — expected PASS; Biome and typecheck clean.
- [ ] **Step 5: Commit** `feat(modules): check skill-name mentions and links between skills`.

## Task 1.5: Misplaced entries and the known-crossings list

**Files:**
- Create: `scripts/modules/crossings.mts`, `scripts/modules/crossings.types.mts`
- Test: `scripts/modules/crossings.test.mts`

**Interfaces:**
- Produces (`crossings.types.mts`): `Crossing { rule: 'import' | 'api' | 'skill-name' | 'link'; file: string; target: string; module: string; removedBy: string }`, `CrossingList { crossings: Crossing[] }`.
- Produces: `checkMisplaced(set): Finding[]` (`rule: 'misplaced'`, `file` the entry's path, `target` the marker or `file`); `readCrossings(root, opts: { allowMissing: boolean }): CrossingList | Finding` (an absent file is an empty list only when `allowMissing`, which only `--write-crossings` sets; otherwise it is `{ rule: 'crossings', file: 'modules/crossings.json', target: 'missing' }`, so deleting an empty list cannot reset the shrink-only baseline); `applyCrossings(findings: Finding[], list: CrossingList): Finding[]` — removes findings an entry matches by rule, file and target; adds `rule: 'crossings'` findings for stale entries (`target: 'stale'`) and empty `removedBy` (`target: 'removedBy'`); never matches `link-broken`; `writeCrossings(root, findings, old: CrossingList, set): void` — rewrites with the four listable rules, sorted by file then rule then target, key order `rule, file, target, module, removedBy`, `removedBy` kept from a matching old entry or `''`, two-space JSON plus newline.

- [ ] **Step 1: Write the failing tests** for every scenario of "Misplaced entries stay true" and "Known crossings are listed", plus `writes the same bytes twice` (run `writeCrossings` twice, compare file contents), `a broken link is never accepted`, `a missing list fails in check` (also when every crossing is gone and misplaced entries remain) and `write-crossings creates a missing list`.
- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — expected PASS; Biome and typecheck clean.
- [ ] **Step 5: Commit** `feat(modules): check misplaced entries and the known-crossings list`.

## Task 1.6: Shrink-only rule and the base resolver

**Files:**
- Create: `scripts/modules/base.mts`, `scripts/modules/base.types.mts`
- Test: `scripts/modules/base.test.mts`, `tests/integrations/scripts/modules.test.mts`

**Interfaces:**
- Produces (`base.types.mts`): `type GitRun = (args: string[]) => { code: number; stdout: string; stderr: string }`.
- Produces: `resolveBase(run: GitRun, env: NodeJS.ProcessEnv): string` — the commit sha of `env.VERIFY_BASE` when non-empty (`git rev-parse --verify <base>^{commit}`; failure throws `Error('VERIFY_BASE <value> is not a commit')`); else of `git merge-base HEAD origin/main`; else of `HEAD`; else `''` (no commit at all). Always a full sha or `''`, so a cache key never holds a symbolic name. `gitRun(root: string): GitRun` (the real runner, `spawnSync('git', …)`), `checkShrink(set: ModuleSet, run: GitRun, base: string): Finding[]` — `base === ''` → `[]`. Presence is read with `git ls-tree --name-only <base> -- <path>`: exit 0 with empty output means absent; a non-zero exit is an unreadable base and gives `rule: 'shrink'`, `target: 'base-unreadable'` (fail). `modules/crossings.json` absent at the base → `[]` (baseline). Otherwise read it and each module's manifest with `git show <base>:<path>`; any non-zero exit there, or invalid JSON, is `base-unreadable`. A module whose manifest is absent at the base has all its misplaced entries counted as added. each working-tree crossing not at the base (rule, file, target) and each misplaced entry not at the base (path, target, marker) → `rule: 'shrink'`, `file` the list or manifest path, `target` a short key of the entry.
- Consumers: Task 1.8 (CLI) and Task 3.6 (`scripts/verify-cache.mts`).

- [ ] **Step 1: Write the failing unit tests** with a fake `GitRun` that maps argument strings to outputs: `the baseline passes` (`ls-tree` exit 0, empty output → `[]`), `an unreadable base fails` (`ls-tree` exit 128 → one `base-unreadable` finding), `an invalid VERIFY_BASE throws`, `an added crossing fails`, `a substituted entry fails` (same count, one different → one finding), `a removed crossing passes`, `an added misplaced entry fails`, `VERIFY_BASE wins`, `falls back to merge-base`, `falls back to HEAD when origin/main is missing` (and an unchanged list then passes), `empty base when there is no HEAD`.
- [ ] **Step 2: Write the failing integration test** `tests/integrations/scripts/modules.test.mts` with `tempRepo()`: commit a minimal tree with one module and a one-entry `modules/crossings.json`, branch, add a second entry, run `checkShrink(loadModules(dir), gitRun(dir), resolveBase(gitRun(dir), { VERIFY_BASE: <first commit> }))` and expect one `shrink` finding; then remove the added entry and expect `[]`.
- [ ] **Step 3: Run** `node scripts/unit-tests.mts "scripts/modules/**/*.test.mts"` and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/modules.test.mts` — expected FAIL.
- [ ] **Step 4: Implement**.
- [ ] **Step 5: Run** both — expected PASS; Biome and typecheck clean.
- [ ] **Step 6: Commit** `feat(modules): keep known crossings and misplaced entries shrink-only`.

## Task 1.7: Module map and generated blocks

**Files:**
- Create: `scripts/modules/map.mts`
- Test: `scripts/modules/map.test.mts`

**Interfaces:**
- Produces: `MODULE_ORDER: readonly string[]` (the order of the Global Constraints, then other modules by name), `renderMap(set: ModuleSet, list: CrossingList): string` (title, one `##` section per module with description, layer, uses, external, offers, skills, tools, specs, misplaced entries and `Known crossings: <n>`, then `## Repo group` with its specs, then a line linking `features.md`; crossings counted under the module that holds the entry's `file`; a first line comment saying the file is generated by `node scripts/modules.mts map`), `renderBlock(m: Manifest): string`, `applyBlock(agents: string, block: string): string` (replaces the text between the two markers, markers kept; throws when a marker is missing), `checkMap(set, list): Finding[]` (`rule: 'map'`, `file` the stale file).

- [ ] **Step 1: Write the failing tests**: `renders modules in the fixed order` (telemetry before hook-runtime before an extra module `zeta`), `shows the layer`, `counts crossings per module` (two entries whose `file` is under `modules/execution/` → `Known crossings: 2` for `execution`, whatever their destination `module`), `keeps hand-written text` (text above and below the block unchanged), `reports a stale map` and `reports a stale block` (finding names `docs/modules.md` / `modules/<m>/AGENTS.md`), `reports a missing map`.
- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — expected PASS; Biome and typecheck clean.
- [ ] **Step 5: Commit** `feat(modules): generate the module map and AGENTS.md blocks`.

## Task 1.8: The `modules` CLI

**Files:**
- Create: `scripts/modules.mts`
- Modify: `package.json` (add `"check:modules": "node scripts/modules.mts check"`; not in `check`)
- Test: `scripts/modules.test.mts`

**Interfaces:**
- Consumes: every function above.
- Produces: `runCheck(root: string, opts: { writeCrossings: boolean; env: NodeJS.ProcessEnv; run: GitRun }): Finding[]` (order: load, structure, imports, skill text → `applyCrossings` (or `writeCrossings` then re-read), misplaced, shrink, map), `runMap(root: string, check: boolean): Finding[]`, `formatFinding(f: Finding): string` = `` `${f.rule}: ${f.file} -> ${f.target}` ``, `main(argv: string[], deps: { root: string; env: NodeJS.ProcessEnv; run: GitRun; err: (line: string) => void }): Promise<number>` (`check`, `check --write-crossings`, `map`, `map --check`; one `err` line per finding; exit 1 on any finding, else 0 and nothing printed; unknown command → usage through `err`, exit 2). `formatFinding` appends `` ` (${f.module})` `` when `module` is set. With `--write-crossings`, `runCheck` writes the list, reads it back and applies it, so an empty `removedBy` fails in the same run.

- [ ] **Step 1: Write the failing tests** with a fixture tree and a fake `GitRun`: `a clean tree exits 0 and prints nothing`, `two findings print two lines` (each `rule: file -> target`), `map writes then map --check passes`, `unknown command exits 2`.
- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement**; only the `import.meta.main` entry builds the real deps (`process.cwd()`, `process.env`, `gitRun(process.cwd())`, `console.error`). Add the test `write-crossings fails on its new empty removedBy`.
- [ ] **Step 4: Run** — expected PASS; `pnpm run check` passes (the new script is not yet part of it).
- [ ] **Step 5: Commit** `feat(modules): add the modules check and map command`.

---

## Task 2.1: Manifests

**Files:**
- Create: `modules/<name>/module.json` and `modules/<name>/AGENTS.md` for the ten modules; `modules/repo.json`.

- [ ] **Step 0:** Ask the owner now, before the move starts: "The move changes the paths of the three harness contract tests. No event, attribute or example changes, so stored events and the agent-stats parser are unaffected. May I acknowledge the contract fingerprint once the files have moved?" Wait for the answer (decision policy: Ask). Without agreement, stop before 2.2.
- [ ] **Step 1:** Write each `module.json` from design D2 (layer) and the assignment table of `module-structure` (`uses`, `specs`; `external: ["superspec"]` for `execution`, also for `planning`). `tools`: from `src/build.json`, `copy` = `["hook-runtime/api/lib/config.mts", "hook-runtime/api/lib/state.mts", "hook-runtime/api/lib/install.mts", "telemetry/api/lib/telemetry.mts"]` for the five harness tools, `[]` for `conductor` (in `execution`). `offers.api`: list the files other modules import (find them with `grep -rn "shared/lib/" src --include=*.mts` before the move: every distinct file, type files included); `telemetry` offers `lib/telemetry.mts` and `lib/telemetry.types.mts` and `offers.contracts: ["contracts/harness-events/"]`. `misplaced: []` for now (filled in 4.2). `onboarding.uses` lists the nine other modules.
- [ ] **Step 2:** Write each `AGENTS.md`: two to four hand-written lines of scope, then an empty generated block (`<!-- modules:generated -->\n<!-- /modules:generated -->`). Beside it write `CLAUDE.md` with the single line `@AGENTS.md` (this repository sets `claudeMd: "import"`). Add to the root `AGENTS.md` a `## Modules` node map with one line per module, `` - `modules/<name>/` — <description> ``, in the module order; the root must stay within its 60-line cap, so shorten existing root text by as many lines as needed, moving detail into the module files, never dropping a rule.
- [ ] **Step 3:** Write `modules/repo.json` with the repo group's specs from `module-structure` "The repo group stays at the top level".
- [ ] **Step 4: Verify:** `node -e "import('./scripts/modules/manifest.mts').then(m=>{const s=m.loadModules('.');console.log(s.findings)})"` prints `[]`; after `git add modules AGENTS.md` (the checker reads tracked files), `node .agents/harness/instruction-files/cli.mjs check` and `node .agents/harness/instruction-files/cli.mjs lint` pass.

## Task 2.2: Move the skills

- [ ] **Step 1:** For each skill in the path table of the assignment, `git mv skills/<name> modules/<module>/skills/<name>`.
- [ ] **Step 2:** In `.claude-plugin/marketplace.json` set each `source` to `./modules/<module>/skills/<name>`; in `package.json` `harness:update` replace each `skills/<skill>/assets/` with `modules/<module>/skills/<skill>/assets/`.
- [ ] **Step 3: Verify:** `test ! -e skills`; `git status --short | grep -c '^R'` is at least the number of skill files; a small `node -e` reading both files confirms every named path exists.

## Task 2.3: Move tool source and shared code

- [ ] **Step 1:** `git mv src/<tool> modules/<module>/src/<tool>` for the six tools; `git mv src/shared/lib/telemetry*.mts modules/telemetry/api/lib/`; `git mv src/shared/lib/harness-contract.test.mts tests/unit/`; `git mv` the rest of `src/shared/lib/*` to `modules/hook-runtime/api/lib/`.
- [ ] **Step 2:** Rewrite the broken relative specifiers in the moved files. Examples: from `modules/commits/src/commits/cli.mts` to `../../../hook-runtime/api/lib/install.mts`; from `modules/commits/src/commits/lib/settings.mts` to `../../../../hook-runtime/api/lib/config.mts`; from `modules/hook-runtime/src/hook-runtime/cli.mts` to `../../api/lib/config.mts`; from `modules/hook-runtime/src/hook-runtime/lib/supervisor.mts` to `../../../api/lib/state.mts`; from `modules/verify-gate/src/verify-gate/handler.mts` to `../../../telemetry/api/lib/telemetry.types.mts` and `../../../hook-runtime/api/lib/handler.types.mts`; from `modules/hook-runtime/api/lib/install.mts` to `../../../telemetry/api/lib/telemetry.mts`. In the same pass, update source comments in the moved files that name a moved path, so the rebuild in 3.2 includes them.
- [ ] **Step 3:** Add `modules/**/*.mts` and `tests/unit/**/*.mts` to `tsconfig.json` `include`, and remove `src/**`.
- [ ] **Step 4: Verify:** `ls src` shows only `build.json`; `grep -rnE "from '[./]*src/" modules tests/unit` finds nothing.

## Task 2.4: Move the tests and repair paths

- [ ] **Step 1:** Scan every integration test for what it imports or loads, including the tools that the helpers it calls install (`tests/support/verify.mts` `installBoth` installs verify-gate). Confirm the cross-module list of tasks.md 2.4 and add any further one; record the final list in design D2.
- [ ] **Step 2:** `git mv` the integration folders and single tests as tasks.md 2.4 lists; `git mv scripts/skill-tests/<skill>.test.mts modules/<module>/tests/unit/`; `git mv scripts/skill-tests/telemetry-events.mts modules/telemetry/tests/support/`; `git mv` the one-module helpers and fixture folders listed there.
- [ ] **Step 3:** Repair import specifiers (`typeof import(...)` included) and run-time paths (`import.meta.dirname` joins, `new URL(..., import.meta.url)`, `ASSETS` paths in `tests/support/assets.mts`) in every file under `scripts/` and `tests/` and in every moved test. Find them with `grep -rnE "src/|skills/|scripts/skill-tests|tests/support/(commit-cases|doc-fence|instruction-snapshot|lock-seen)|fixtures/conductor" scripts tests modules --include=*.mts`.
- [ ] **Step 4: Verify:** `pnpm run typecheck` passes; for each moved unit test that builds a run-time path, `node --import ./tests/support/unit-preload.mts --test <file>` passes.

## Task 3.1: Build from the manifests

**Files:**
- Modify: `scripts/build.mts`, `scripts/build.test.mts`, `tests/integrations/scripts/build.test.mts`, `tests/integrations/build/*.test.mts` that name `src/`
- Delete: `src/build.json`

**Interfaces:**
- Consumes: `loadModules` (Task 1.1).
- Produces: `readTools(root: string): ToolPlan[]` with `ToolPlan { module: string; tool: string; skill: string; copy: string[]; sourceDir: string; assetsDir: string }`; `reachable(set: ModuleSet, from: string): Set<string>` (the module and every module reachable through `uses`). Keep `BuildError`, `buildable`, `rewriteSpecifiers` exported; `rewriteSpecifiers(js, sourceRel, copied)` now takes `copied` as `modules/`-relative paths.

- [ ] **Step 1: Write the failing tests.** In `scripts/build.test.mts` (no formatter, no outside program): `readTools` output mapping on the new paths, `reachable`, `a file from a module not reached`, `a missing file`, `a tool names a skill of another module`, `an unlisted tool folder`, two copied files on one output path, and `rewriteSpecifiers` for `an import between copied files of two modules` (→ `'./telemetry.mjs'`). In `tests/integrations/scripts/build.test.mts`, whose fixtures now write `modules/*/module.json` instead of `src/build.json`: successful emission of a tool, `a tool without copied files`, `a type-only import of an unlisted file` builds, and the emitted output layout.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts scripts/build.test.mts` and the integration file — expected FAIL.
- [ ] **Step 3: Implement**: replace the `src/build.json` reader and `checkToolFolders` with `readTools` (a folder under `modules/*/src/` without a `tools` entry fails with `modules/<m>/src/<tool> is not listed in modules/<m>/module.json`); apply the copy-list check to the emitted JavaScript (after types are stripped); add the reachability and same-module-skill checks. Keep each function under the Biome limits; the existing override of `scripts/build.mts` must not rise.
- [ ] **Step 4:** `git rm src/build.json`.
- [ ] **Step 5: Run** the unit test and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/build.test.mts` — expected PASS; `test ! -e src`.

## Task 3.2: Rebuild, compare, bump, refresh

- [ ] **Step 1:** `pnpm run build`.
- [ ] **Step 2:** Write a throwaway script in the session scratchpad (not committed) that first compares the inventories (every file under `skills/*/assets/` on `origin/main`, by `git ls-tree -r`, maps to exactly one file under `modules/*/skills/*/assets/`, and no extra file exists), then diffs each built `.mjs` against `git show origin/main:skills/<skill>/assets/<rel>` after dropping the generated header and lines that are only comments; expected: no other difference.
- [ ] **Step 3:** Bump `version` (patch) in the five `modules/*/src/*/tool.json`; `pnpm run harness:update`.
- [ ] **Step 4: Verify:** `node scripts/build.mts --check` passes; each copied `tool.json` differs from `origin/main` only in `version`; `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test "tests/integrations/build/*.test.mts"` passes except `suites.test.mts`.
- [ ] **Step 5:** Optional local checkpoint commit `refactor: move skills and tools into modules` (only if commits are allowed; the tree still fails checks here, so do not push and do not end the turn).

## Task 3.3: Skill tooling

**Files:** Modify `scripts/skills.mts`, `scripts/skills/new.mts`, `scripts/skills/validate.mts`, `scripts/skills/pages.mts` and their `*.test.mts`; `tests/integrations/scripts/skills.test.mts`, `tests/integrations/scripts/pages-release.test.mts`.

**Interfaces:**
- Produces: `newSkill(name: string, description: string, category: string, root: string, module: string, log: (line: string) => void = console.log): Promise<number>` — the existing contract plus `module`; an empty or unknown `module` is a validation error like the others: it logs `--module must name one of: <modules/* names>` and returns 1 before writing anything. `dispatch` passes `state.values['--module']`, and `--module` joins the recognised options; `skillDirs(root: string): { module: string; name: string; dir: string }[]` in `validate.mts`, reused by `pages.mts`.

- [ ] **Step 1: Write the failing tests** for each changed or added scenario of `repo-script-tooling` ("Skill tooling CLI": a broken skill names `modules/<module>/skills/<dir>/SKILL.md`; a marketplace source with the old path fails; one skill name in two modules fails; scaffold into a module with an explicit `--category` and with the default category; scaffold without a module; scaffold into an unknown module — each through `dispatch`, asserting the exit code, the logged line and that nothing was written) and of `skill-distribution-catalogs` (catalog finds module skills, flat `opencode/<name>/`, `git-subdir` path `modules/<module>/skills/<name>`); update the help fixture for `new <name> "<description>" --module <module>`.
- [ ] **Step 2: Run** the skills unit tests — expected FAIL.
- [ ] **Step 3: Implement**: `--module` option in `scripts/skills.mts` option parsing, help text and the `new` dispatch; `skillDirs` walks `modules/*/skills/*`.
- [ ] **Step 4: Run** the unit tests and both integration files — expected PASS; `node scripts/skills.mts validate` and `claude plugin validate .` pass.

## Task 3.4: Test runners

- [ ] **Step 1:** Before changing anything, save the test listing of `origin/main`: in a temporary worktree of `origin/main` (`git worktree add <scratch>/base origin/main`), list the files each of `test:unit`, `test:integration` and `test:tools` globs match (`node -e` with `fs.globSync` over the script's globs) into the scratchpad; remove the worktree.
- [ ] **Step 2:** Update `scripts/unit-tests.mts` and `package.json`: `test:unit` globs `"modules/*/src/**/*.test.mts" "modules/*/api/**/*.test.mts" "modules/*/tests/unit/**/*.test.mts" "modules/*/tests/support/**/*.test.mts" "scripts/**/*.test.mts" "tests/support/**/*.test.mts" "tests/unit/**/*.test.mts"`; `test:integration` `"modules/*/tests/integration/**/*.test.mts" "tests/integrations/**/*.test.mts"`; `test:tools` as in `node-test-suites` "Test commands: tool tests and globs".
- [ ] **Step 3: Verify:** the same listing on the working tree, with old paths mapped to new ones, contains every original file exactly once in the same suite, plus only the files this change adds (`scripts/modules/*.test.mts`, `scripts/modules.test.mts`, `tests/integrations/scripts/modules.test.mts`); `tests/integrations/build/suites.test.mts` passes.

## Task 3.5: Lint and format settings

- [ ] **Step 1:** In `biome.json` `files.includes`, change `!skills/*/assets` to `!modules/*/skills/*/assets` and add `!modules/*/tests/**/fixtures`; rename each override's `includes` path to the file's new path at the same value (lower or remove one only where the file's worst score allows). In `package.json`, `lint` and `format` take `modules scripts tests`. Update `.sembleignore` paths.
- [ ] **Step 2: Verify:** `pnpm run lint` passes; a `node -e` comparison of `biome.json` overrides with `git show origin/main:biome.json` maps each new path to an old one with an equal or lower value and finds no extra entry; for each remaining override, a scratch copy of `biome.json` with that value lowered by one makes `node_modules/.bin/biome lint --config-path <scratch> <file>` fail on that file.

## Task 3.6: Verify selection and the base in the pass record

**Files:** Modify `scripts/affected.mts`, `scripts/verify.mts`, `scripts/verify-cache.mts` and `scripts/affected.test.mts`, `scripts/verify.test.mts`, `scripts/verify-cache.test.mts`, `tests/integrations/scripts/verify.test.mts`.

**Interfaces:**
- Consumes: `resolveBase`, `gitRun` (Task 1.6).
- Produces: `MODULES_CHECK: string[] = ['node', 'scripts/modules.mts', 'check']` in `affected.mts`; `selectsModulesCheck(path: string): boolean` (true under `modules/`, for `docs/modules.md`, under `openspec/specs/`, and under `openspec/changes/<c>/specs/` with `<c>` not `archive`). In `verify-cache.mts`, `unitsOf(argv: readonly string[], base = ''): Unit[]` gives the boundary check the key `` `${argv.join(' ')}@${base}` ``; other units ignore `base`. `scripts/verify.mts` resolves `const base = resolveBase(gitRun(root), process.env)` once per run, passes the same `base` to every `unitsOf` call (narrowing and recording), and runs the boundary check with `VERIFY_BASE=<base>` in its environment, so the checked base and the recorded one are the same commit. Selection still compares plans by the original argv. Unit tests pass `base` as a string and start no git.
- Also change, each with a test: the integration filter in `scripts/verify.mts` (no test under `modules/*/tests/integration/` or `tests/integrations/` is ever run); `FULL_CHECKS` and `fullUnits` (include `MODULES_CHECK`); the edit-trigger branches' existence checks for source files (`modules/*/src/`, `modules/*/api/`); and the source-path and fixture tests in `affected.mts` (`/^(src|scripts|tests)\//` becomes `/^(modules|scripts|tests)\//`, with `modules/*/skills/*/assets/` excluded from the Biome set; a path under `modules/*/tests/**/fixtures/` is a fixture and runs `FULL_CHECKS`). For an edit of a generated asset the order is validation, then the boundary check, then the build check, because `verify.mts` stops at the first failing check and a hand-edited asset fails the build check. Boundary selection does not depend on whether the path exists or on the global-edit shortcut: the edit branches of `verify.mts` add `MODULES_CHECK` for a selecting path before rejecting a missing file, and `quickPlan` keeps `MODULES_CHECK` when it returns early for a fixture edit.

- [ ] **Step 1: Write the failing tests** for every scenario of `code-quality-checks` "The verify gate runs the boundary check" and for the changed scenarios of the other verify requirements (new paths, the boundary check in the plans, the `other` phase), plus: a cached and an uncached run with a module source change, a changed module integration test that runs no integration test, a deleted module path, a module fixture path that runs `FULL_CHECKS` on task and turn end, an edit of a generated asset under `modules/*/skills/*/assets/` that selects validation, the boundary check and the build check in that order with no Biome argument, and, with a failing build-check stub, still runs the first two (cached and uncached), edit-trigger cases for a deleted `docs/modules.md`, a deleted active-change spec and a module fixture (each selects the boundary check; the fixture edit runs no test), each cached and uncached, and the same pass record reused with the same `base` and not with another; update the fixture paths (`modules/m/src/tool/...`).
- [ ] **Step 2: Run** `node scripts/unit-tests.mts scripts/affected.test.mts scripts/verify.test.mts scripts/verify-cache.test.mts` — expected FAIL.
- [ ] **Step 3: Implement**: path mapping for `modules/*/src/`, `modules/*/api/`, `module.json`, skill content tests under `modules/<m>/tests/unit/<name>.test.mts`; `selectsModulesCheck` in `planChecks` and `editChecks`; the base-keyed unit; the boundary check in the `other` phase.
- [ ] **Step 4: Run** the unit tests and `tests/integrations/scripts/verify.test.mts` — expected PASS.

## Task 3.7: Harness event contract

- [ ] **Step 1:** In `scripts/harness-contract.mts` set the three paths to `tests/unit/harness-contract.test.mts`, `modules/verify-gate/tests/integration/contract.test.mts`, `modules/hook-runtime/tests/integration/contract.test.mts`; update the old path in `scripts/harness-contract.test.mts`.
- [ ] **Step 2:** `pnpm run contract:check` — expected: the fingerprint warning.
- [ ] **Step 3:** With the agreement asked in Task 2.1 Step 0, run `node scripts/harness-contract.mts acknowledge --note "Told the user: the move changes the paths of the three harness contract tests; no event, attribute or example changes, so stored events and the agent-stats parser are unaffected. The user agreed on <date>."`
- [ ] **Step 4: Verify:** `pnpm run contract:check` passes.

## Task 3.8: CI and rules

- [ ] **Step 1:** In `.github/workflows/validate.yml` add, after the step that runs `git fetch --no-tags origin +refs/heads/main:refs/remotes/origin/main`, a step `- name: Module boundaries` / `run: pnpm run check:modules`. Update other path mentions in `.github/workflows/*.yml` and `.agents/hooked-rules/*.md`.
- [ ] **Step 2: Verify:** run `actionlint` on the workflows when it is installed (no new tool is added for this); otherwise confirm with `git diff` that the workflow edits are the new step and path edits only, with indentation matching the neighbouring steps, and with `grep -n` that the new step comes after the fetch; `grep -rnE "skills/[a-z-]+/|src/|scripts/skill-tests" .github .agents/hooked-rules` finds nothing that moved.

---

## Task 4.1: Skill text paths

- [ ] **Step 1:** `grep -rnE "(^|[ \`(])(skills/[a-z-]+|src/[a-z-]+)" modules/*/skills --include=*.md --exclude-dir=assets` and update each repository path (commands run from this checkout, source paths) to its new place; keep `../<skill>/…` links.
- [ ] **Step 2: Verify:** the grep finds only paths that do not refer to this repository's moved files; `node scripts/unit-tests.mts "modules/*/tests/unit/**/*.test.mts"` passes.

## Task 4.2: Misplaced entries

- [ ] **Step 1:** Fill `misplaced` in `modules/hooked-rules/module.json`, `modules/planning/module.json` and `modules/onboarding/module.json` with the entries of tasks.md 4.2. For a marker, copy the exact text from the file (for example the predicate literal `'superspec-finalize-pending'` in `lib/stops-config.mts`, the function headers `export function changeRoots` and `export function finalizePending` in `lib/stops.mts`, the heading `## In a conductor run` as written in each planning skill). Each entry gets a one-line `reason`.
- [ ] **Step 2: Verify:** `node scripts/modules.mts check 2>&1 | grep '^misplaced:'` prints nothing.

## Task 4.3: Known crossings

- [ ] **Step 1:** `node scripts/modules.mts check --write-crossings`.
- [ ] **Step 2:** Compare `modules/crossings.json` with the table in design D5. For each entry the table did not expect, read the file: a real crossing stays; a false hit is fixed at its cause (reword, or declare the use when it is a real dependency without a cycle) and the list is written again.
- [ ] **Step 3:** Fill every `removedBy` with the later change of design D9 that removes it: `hooked-rules plug-in stops`, `planning and execution contract`, `telemetry API`, `assembled onboarding skill`.
- [ ] **Step 4: Verify:** `node scripts/modules.mts check 2>&1 | grep -E '^(import|api|skill-name|link|link-broken|crossings|misplaced):'` prints nothing.

## Task 4.4: Generate the map

- [ ] **Step 1:** `node scripts/modules.mts map`.
- [ ] **Step 2: Verify:** `node scripts/modules.mts map --check` and `node scripts/modules.mts check` exit 0.

## Task 4.5: Wire the check into `pnpm run check`

- [ ] **Step 1:** In `package.json`, `check` becomes `pnpm run build:check && pnpm run check:modules && pnpm run typecheck && pnpm run lint && pnpm test && pnpm run contract:check`.
- [ ] **Step 2: Verify:** `pnpm run test:unit`, `pnpm run test:integration` and `pnpm run check` pass.
- [ ] **Step 3:** Checkpoint commit `refactor: check module boundaries` (if commits are allowed).

---

## Task 5.1: Feature inventory by module

- [ ] **Step 1:** Before editing, save the list of feature rows of `docs/features.md` (`grep -c '^|'` and the rows themselves) to the scratchpad.
- [ ] **Step 2:** Regroup the file: one `##` section per module in the map order, then `## Repo group`; misplaced rows stay under the holding module and add "belongs to `<module>`"; paths updated.
- [ ] **Step 3: Verify:** a `node -e` comparison finds every saved row's feature name exactly once; `grep -nE "(^|[ \`(])(skills|src)/" docs/features.md` finds nothing outside `modules/`.

## Task 5.2: README and AGENTS.md

- [ ] **Step 1:** `README.md`: skills table links to `modules/<module>/skills/<name>`, the manual-copy install path, the scaffolder command with `--module`. Root `AGENTS.md`: marketplace `source` form, the `modules/` layout in a few lines, the Node code section (`modules/<module>/src/<tool>/`, `api/`, manifests instead of `src/build.json`), the scaffolder command, `pnpm run check:modules` and `docs/modules.md`; no exact counts.
- [ ] **Step 2: Verify:** `node .agents/harness/hooked-rules/cli.mjs pointers --check` and `node .agents/harness/instruction-files/cli.mjs lint` pass (run `pointers` without `--check` first if it reports drift); grep finds no old layout path in either file.

## Task 5.3: Purpose paragraphs

- [ ] **Step 1:** Edit the Purpose paragraph of `openspec/specs/harness-source-build/spec.md` (source under `modules/<module>/src/<tool>/`, copied `api/` files) and of `openspec/specs/node-test-suites/spec.md` (the test roots of the new layout).
- [ ] **Step 2: Verify:** in the Purpose section of each file (the text between `## Purpose` and the next `##`), `grep -nE "(^|[^/a-z])src/|build\.json" ` finds nothing.

---

## Task 6.1: Sweep for old paths

- [ ] **Step 1:** `grep -rnE "(^|[^a-z/])(skills/[a-z-]+/|src/|src/build\.json|scripts/skill-tests)" --include=*.mts --include=*.json --include=*.yml --include=*.md . --exclude-dir=node_modules --exclude-dir=openspec --exclude-dir=.git --exclude-dir=assets` plus the moved `tests/integrations/<name>` and `tests/support/<helper>` paths.
- [ ] **Step 2:** Fix each hit that names a moved path; leave the exceptions tasks.md 6.1 lists (live and change specs, generated assets, tests that use an old path on purpose, placeholder paths in fixture repositories).
- [ ] **Step 3:** If a fix touched a file under `modules/*/src/` or `modules/*/api/`, run `pnpm run build`, the comparison script of 3.2 and `pnpm run harness:update` again, without another version bump.
- [ ] **Step 4: Verify:** every remaining hit is one of those exceptions, and `node scripts/build.mts --check` passes.

## Task 6.2: Full validation

- [ ] **Step 1:** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`.
- [ ] **Step 2:** Run `node scripts/skills.mts build-pages --version 0.0.0 --out <scratchpad>/pages` on an empty folder; check that `opencode/<name>/SKILL.md` exists for every skill and that every `claude/marketplace.json` `source.path` starts with `modules/`.
- [ ] **Step 3: Verify:** all pass. Then follow the closing line of `tasks.md` (apply receipt, then verify).
