# Split the Node tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the 835 Node tests into fast, guarded, colocated `*.test.mts` unit tests and `tests/integrations/` integration tests, all strictly type-checked, with the shipped tools moving to Node 24.

**Architecture:** Make the `.mts` source loadable in plain Node by importing shared files by real path (the build rewrites them, so the output does not change). `node:test` then runs `.mts` tests directly: unit tests behind a preload that blocks process spawns and answers git lookups from the file system (in workers too), integration tests with real tools. Tests that install a tool or load a tool's handler read the built assets, which keeps the emitted files exercised; a no-install job runs the tool tests on Node 24.0.0.

**Tech Stack:** Node 26 (dev, `.nvmrc`) / Node 24.0.0 (shipped minimum), `node:test`, TypeScript 7 (`tsc`, strict, `erasableSyntaxOnly`), Biome 2.6, pnpm.

**Spec:** `openspec/changes/split-node-tests/` — `design.md` (D1–D9), `specs/node-test-suites/spec.md`, `specs/code-quality-checks/spec.md`, `specs/harness-source-build/spec.md`, `specs/harness-tool-install/spec.md`, `specs/node-package-management/spec.md`, and issue #91.

## Global Constraints

- Every test and test helper is `.mts`, erasable syntax only, strict-checked by `pnpm run typecheck`. No `*.test.mjs` remains at the end.
- Unit tests: `src/**/*.test.mts`, `scripts/**/*.test.mts`, `tests/support/**/*.test.mts`; import `.mts` source; start no outside program. File workers allowed, eval workers not.
- Integration tests: `tests/integrations/<area>/*.test.mts`, areas `hook-runtime`, `verify-gate`, `hooked-rules`, `build`, `scripts`. They import `.mts` source and run `run`/`pointers` as `node src/<tool>/cli.mts …`. Tests that run `install`, `update` or `check`, need a shipped tool's built handler or an installed copy, or test the build output read `skills/*/assets/` or `.agents/harness/`, loading asset modules only by `await import(pathToFileURL(p).href)` cast to the source types.
- Real handlers in unit tests come from `sourceTool()` (Task 3), not from `skills/*/assets/`.
- Child processes that run `.mts` get `--disable-warning=ExperimentalWarning` (Node 24.0.0 warns on stderr).
- Tool tests (`src/**/*.test.mts`, `tests/support/**`, integration areas `hook-runtime`, `verify-gate`, `hooked-rules`, `build`) import only Node built-ins and run on Node 24.0.0 with no `node_modules`.
- `node:test` only. The only dependency change is `@types/node` to an exact 24.x.
- Emitted `skills/*/assets/**` byte-identical after Task 2; no `*.test.*` under `skills/*/assets/` or `.agents/harness/`.
- Install message, verbatim: `Node 24 or newer is required (found <version>)`.
- No behaviour change in shipped code when no git fake is installed.
- Bump each of the three `tool.json` versions once in this PR, by a minor step; then `pnpm run harness:update`. Never edit `skills/*/assets/` or `.agents/harness/` by hand.
- `pnpm test`, the turn-end gate and CI run every test at every commit: unmoved tests stay in `test:legacy` until Task 7.11.
- `pnpm run test:unit` under 5 s wall clock on the dev machine at the end.
- Conventional Commits; commit messages end with the session's attribution line. `any` only at host and JSON payload boundaries.

## Review Focus

1. **A shared import from a nested and from a top-level tool file** (`src/hook-runtime/lib/x.mts` → `../../shared/lib/state.mts` gives `./state.mjs`; `src/verify-gate/cli.mts` → `../shared/lib/config.mts` gives `./lib/config.mjs`), and **shared-to-shared** (`src/shared/lib/install.mts` → `./config.mts` stays `./config.mjs`) — Task 2.
2. **A git lookup inside a handler worker under the unit preload** — must use the fs lookup and not spawn git — Task 4 (`a handler worker sees the fs git lookup`).
3. **A named `execFileSync` import captured before the guard, and an eval worker** — both must throw — Task 3.
4. **A git fake leaking into the next test** — restore must bring back the previous lookup — Task 4.
5. **A suite silently empty or a test silently lost** — `suites.test.mts` (Task 7.9) and the baseline diff after every move (Task 7).

---

### Task 1: Baseline the test inventory

**Files:**
- Create: `tests/support/list-tests.mts`
- Create: `openspec/changes/split-node-tests/baseline-tests.txt`

- [ ] **Step 1:** Write `tests/support/list-tests.mts`: default export `async function* (source: AsyncIterable<TestEvent>)`. Keep a stack of names from `test:start` by `nesting`; on `test:pass`/`test:fail` whose `details.type !== 'suite'`, yield `` `${relative(repo, data.file)}\t${[...ancestors, data.name].join(' > ')}\n` ``.
- [ ] **Step 2:** `node --test --test-reporter=./tests/support/list-tests.mts scripts/test-*.mts "tests/agent-harness/*.test.mjs" | sort > openspec/changes/split-node-tests/baseline-tests.txt`. Expected: about 835 lines, no duplicate lines (`sort | uniq -d` is empty; if not, the duplicates are recorded as such).
- [ ] **Step 3:** Commit `test: record the Node test baseline for the suite split`.

Comparison used after each move (Task 7): `cut -f2 | sort | uniq -c` of baseline vs current, plus `test-moves.md` mapping old file → new file(s). Same name counts, or a recorded rename/merge/drop with its reason.

### Task 2: Real-path shared imports (D1)

**Files:**
- Modify: `scripts/build.mts` (`rewriteSpecifiers` ~line 46, `emitModule` ~line 103, the per-tool loop ~line 222)
- Modify: every `src/<tool>/**/*.mts` with a shared import (38 specifiers)
- Modify: `tsconfig.json` (drop `rootDirs`)
- Test: `scripts/build.test.mts` (new; the rest of `test-build.mts` moves in 7.1)

**Interfaces:**
- Produces: `rewriteSpecifiers(js: string, sourcePath: string, shared: readonly string[] = []): string`. For `sourcePath = src/<dir>/<rel>`, each relative `.mts` specifier is resolved against `posix.dirname(sourcePath)`. Target `src/shared/<y>`: throw `BuildError(\`${sourcePath} imports ${spec}, but its tool does not list ${y} as shared\`)` unless `dir === 'shared'` or `shared.includes(y)`; otherwise emit the path from `posix.dirname(rel)` to `<y>` with `.mjs` (prefix `./` when needed). Target `src/<dir>/<y>`: same relative computation. Anything else: old behaviour.
- Produces: `emitModule(source, sourcePath, biomeBin, biomeConfigDir, shared: readonly string[] = [])`; the build loop passes the tool's `shared`.

- [ ] **Step 1: Failing tests** in `scripts/build.test.mts` (pure, no Biome):
  - `rewrites a nested shared import`: `rewriteSpecifiers("import { a } from '../../shared/lib/state.mts';", 'src/t1/lib/x.mts', ['lib/state.mts'])` includes `'./state.mjs'`.
  - `rewrites a top-level shared import`: from `src/t1/cli.mts`, `'../shared/lib/config.mts'` with `['lib/config.mts']` → `'./lib/config.mjs'`.
  - `keeps a shared-to-shared import`: from `src/shared/lib/install.mts`, `'./config.mts'` → `'./config.mjs'`.
  - `fails on an unlisted shared import`: from `src/t1/lib/x.mts`, `'../../shared/lib/other.mts'` with `[]` throws `BuildError` whose message includes `src/t1/lib/x.mts` and `../../shared/lib/other.mts`.
- [ ] **Step 2:** `node --test scripts/build.test.mts` → 4 FAIL.
- [ ] **Step 3:** Implement; thread `shared` through `emitModule` and the loop.
- [ ] **Step 4:** Tests PASS; `node --test scripts/test-build.mts` still passes.
- [ ] **Step 5:** Rewrite the 38 imports; remove `rootDirs`. Verify: `pnpm run typecheck` passes; `pnpm run build && git diff --exit-code skills/ .agents/` is clean; `for f in $(find src -name '*.mts' ! -name '*.types.mts' ! -name 'worker-entry.mts'); do node -e "import('./$f')" >/dev/null || echo FAIL $f; done` prints nothing (`worker-entry.mts` needs `workerData`; Task 4's supervisor tests load it).
- [ ] **Step 6:** Add `scripts/build.test.mts` to today's `test` script so the new tests are gated from this commit; `pnpm test` passes. Commit `refactor: import shared harness files by their real path`.

### Task 3: Test support, unit preload, configs, scripts (D2, D3, D5, D7)

**Files:**
- Create: `tests/support/{temp,clock,opencode,claude-payloads,process,verify,source-tool,assets}.mts`; `tests/support/fixtures/noop-worker.mjs` (does nothing) and `spawn-worker.mjs` (posts the message of a `git` spawn error)
- Create: `tests/support/unit-preload.mts`, `tests/support/unit-preload.test.mts`
- Create: `tsconfig.legacy.json`; Modify: `tsconfig.json`, `package.json`, `scripts/test-verify.mts` (import `runNode` from `tests/support/process.mts` instead of `tests/agent-harness/helpers.mjs`, so `allowJs: false` holds)

**Interfaces (Produces):**
- `temp.mts`: `interface TempDir { dir: string; write(rel: string, text: string): Promise<void>; cleanup(): Promise<void> }`; `tempDir(opts?: { git?: boolean }): Promise<TempDir>` (`git: true` creates an empty `.git/` folder, no git run); `tempRepo(opts?: { commit?: boolean; files?: Record<string, string> }): Promise<TempDir & { git(...args: string[]): string }>` and `linkedWorktree(r: { dir: string }, opts?: { branch?: string })` (integration only).
- `clock.mts`: `fakeClock(start?: number)` → `{ now: NonNullable<RuntimeOptions['now']>; setTimer: NonNullable<RuntimeOptions['setTimer']>; clearTimer: NonNullable<RuntimeOptions['clearTimer']>; advance(ms: number): Promise<void> }`, semantics as #84's `helpers.mjs`.
- `opencode.mts`: `fakeOpencodeServer(opts?)`, `fakeOpencodeCtx(dir, opts?)` whose return type is `Parameters<typeof plugin>[0]`-compatible with the plugin in `src/hook-runtime/lib/opencode-adapter.mts`.
- `process.mts`: `runNode`, `directSpawn` (integration only; both add `--disable-warning=ExperimentalWarning` when the script ends in `.mts`), `until(fn, ms?, what?)`.
- `source-tool.mts`: `sourceTool(tool: 'verify-gate' | 'hooked-rules'): Promise<TempDir>` — temp folder with `src/<tool>/tool.json` copied and `handler.mjs` = `` `export { default } from '${pathToFileURL(join(repo, 'src', tool, 'handler.mts')).href}';\n` ``.
- `verify.mts`: the `verify-helpers.mjs` exports, typed.
- `assets.mts`: `ASSETS` (absolute `skills/*/assets/<tool>/` paths, from `helpers.mjs`) and `importAsset<T>(path: string): Promise<T>` doing `(await import(pathToFileURL(path).href)) as T` — the only way installed-copy tests load built modules.
- `unit-preload.mts`: on import, replaces `spawn, spawnSync, execFile, execFileSync, exec, execSync, fork` on `node:child_process` with functions throwing `new Error(\`unit test started an outside program: ${[cmd, ...args].join(' ')}\`)`; replaces `Worker` with a subclass whose constructor throws `unit test started an eval worker` when `options?.eval` and otherwise passes `execArgv: [...(options?.execArgv ?? []), '--disable-warning=ExperimentalWarning', '--import', import.meta.url]` — never `process.execArgv`, which under `node --test` on Node 26 holds flags a Worker rejects (`ERR_WORKER_INVALID_EXEC_ARGV`) and the relative `--import` that breaks after `chdir`; then `syncBuiltinESMExports()`.
- `package.json` scripts:
  - `"test:unit": "node --import ./tests/support/unit-preload.mts --test \"src/**/*.test.mts\" \"scripts/**/*.test.mts\" \"tests/support/**/*.test.mts\""`
  - `"test:integration": "node --test \"tests/integrations/**/*.test.mts\""`
  - `"test:tools": "node --import ./tests/support/unit-preload.mts --test \"src/**/*.test.mts\" \"tests/support/**/*.test.mts\" && node --test \"tests/integrations/hook-runtime/**/*.test.mts\" \"tests/integrations/verify-gate/**/*.test.mts\" \"tests/integrations/hooked-rules/**/*.test.mts\" \"tests/integrations/build/**/*.test.mts\""` — both `node` invocations also get `--disable-warning=ExperimentalWarning`. While tests are moving it also runs `node --test "tests/agent-harness/*.test.mjs"` (they need no packages either); Task 7.11 drops that part.
  - `"test:legacy": <today's test command without scripts/build.test.mts, which test:unit now runs>`
  - `"test": "pnpm run test:unit && pnpm run test:integration && pnpm run test:legacy"`
  - `"typecheck": "tsc -p tsconfig.json && tsc -p tsconfig.legacy.json"`
- `tsconfig.json`: include `src/**/*.mts`, `scripts/**/*.mts`, `scripts/**/*.d.ts`, `tests/**/*.mts`; `allowJs: false`, `checkJs: false`. `tsconfig.legacy.json` = today's `tsconfig.tests.json` limited to `tests/agent-harness/**/*.mjs`; delete `tsconfig.tests.json`.

- [ ] **Step 1: Failing preload tests** (`unit-preload.test.mts`):
  - `a named execFileSync import throws`: `import { execFileSync } from 'node:child_process'`; `assert.throws(() => execFileSync('git', ['status']), /unit test started an outside program: git status/)`.
  - `spawn throws`: same for `spawn('sh', ['-c', 'true'])`.
  - `a file Worker is allowed and guarded`: `new Worker(new URL('./fixtures/noop-worker.mjs', import.meta.url))`; `await once(w, 'exit')` gives `[0]`.
  - `a worker inherits the guard`: worker module `tests/support/fixtures/spawn-worker.mjs` posts the error message of `execFileSync('git', ['status'])`; the message matches `/outside program: git/`.
  - `an eval worker throws`: `assert.throws(() => new Worker('0', { eval: true }), /eval worker/)`.
  - `a worker started after chdir is guarded`: `process.chdir(tmpdir())` (restored in `t.after`), then the `spawn-worker.mjs` check still reports `/outside program: git/`.
  - `a worker given its own execArgv is guarded`: the same check with `{ execArgv: [] }`.
  - `a worker started with no execArgv under node --test is guarded`: the plain `new Worker(url)` case the supervisor uses, run as part of `node --test` (this file is), succeeds and reports `/outside program: git/` with an empty stderr.
- [ ] **Step 2:** `node --import ./tests/support/unit-preload.mts --test tests/support/unit-preload.test.mts` → FAIL (module missing).
- [ ] **Step 3:** Implement the preload and the support modules (port from `helpers.mjs`, `verify-helpers.mjs`, add types), the tsconfigs and scripts. Copy `tests/agent-harness/fixtures/{claude,opencode,capability-handler,spike}` to `tests/support/fixtures/` (the legacy tests keep reading the old copies until 7.11; any fixture only integration tests end up using moves to `tests/integrations/fixtures/` in its Task 7 step). `git.mts` and the `sourceTool` test come in Task 4, once `GitLookup` exists.
- [ ] **Step 4:** Preload tests PASS; `pnpm run typecheck`, `pnpm test` pass (legacy suite included).
- [ ] **Step 5:** Commit `test: add typed test support modules and the unit preload`.

### Task 4: Shipped-code seams (D4, D6)

**Files:**
- Create: `tests/support/git.mts`, `tests/support/git.test.mts`, `tests/support/source-tool.test.mts`, `tests/support/fixtures/git-handler/handler.mjs`
- Modify: `src/shared/lib/state.mts`, `src/hook-runtime/lib/opencode-adapter.mts:155`, `src/{hook-runtime,verify-gate,hooked-rules}/cli.mts` (`git()` helper, `defaultRepo`, `install`), `src/hook-runtime/lib/supervisor.mts:44`, `scripts/build.mts` `buildable()`, `tests/support/unit-preload.mts`, `src/*/tool.json`
- Test: `src/shared/lib/state.test.mts`, `src/hook-runtime/lib/supervisor.test.mts` (seed), `scripts/build.test.mts`

**Interfaces:**
- Consumes: `unit-preload.mts` (Task 3).
- Produces (state.mts):
  ```ts
  export interface GitLookup {
    gitDir(dir: string): string;
    gitCommonDir(dir: string): string;
    showToplevel(dir: string): string | null;
    isWorkTree(dir: string): boolean;
  }
  export function setGitLookup(fake?: Partial<GitLookup>): () => void; // merges over the current lookup; restore puts back the previous one
  ```
- Produces (`tests/support/git.mts`, test code only): `fsGitLookup(): GitLookup` — walks up from the given folder to the nearest folder with a `.git` directory; `gitDir`/`gitCommonDir` → `realpath(<top>/.git)`, `showToplevel` → `realpath(<top>)` or `null`, `isWorkTree` → whether one was found. Unit tests always pass an explicit folder, never rely on `process.cwd()`.
  Default = today's `execFileSync` calls (`--absolute-git-dir`, `--git-common-dir` + `realpathSync`, `--show-toplevel` → `null` on error, `--is-inside-work-tree` → `=== 'true'`). `gitDir`/`gitCommonDir` exports keep their signatures. The CLIs and `findRepoRoot` call `showToplevel`/`isWorkTree`.
- `unit-preload.mts` adds `setGitLookup(fsGitLookup())`.
- `supervisor.mts`: `const ENTRY = fileURLToPath(new URL(\`./worker-entry${extname(fileURLToPath(import.meta.url))}\`, import.meta.url))`.
- `buildable()` returns `false` for `.test.mts`.

- [ ] **Step 1: Failing tests:**
  - `tests/support/git.test.mts`: `the fs lookup finds .git` — `tempDir({ git: true })`, nested folder `a/b`; `gitDir(join(dir,'a/b'))` equals `realpath(dir)/.git`, `showToplevel` equals `realpath(dir)`, `isWorkTree` is `true`; outside any `.git`, `showToplevel` is `null`. 
  - `state.test.mts`: `a partial fake keeps the other lookups` — `const r = setGitLookup({ gitDir: () => '/a' })`; `gitDir(dir)` is `/a` and `gitCommonDir(dir)` is still the fs answer; `restore brings back the previous lookup` — after `r()`, `gitDir(dir)` is the fs answer, not `/a`.
  - `supervisor.test.mts`: `a handler worker sees the fs git lookup` — start the supervisor on a fixture handler `tests/support/fixtures/git-handler/handler.mjs` that answers with `gitCommonDir(ctx.repoRoot)` (imports `src/shared/lib/state.mts`); the answer is the fixture's `.git` and no spawn error.
  - `tests/support/source-tool.test.mts`: `a real handler runs from source` — `sourceTool('hooked-rules')` in a `tempDir({ git: true })` with one invalid rule file; `const tool = await sourceTool('hooked-rules')`, `const repo = await tempDir({ git: true })`; `const h = await startWorker(tool.dir, { tool: 'hooked-rules' })`; `createRuntime({ repoRoot: repo.dir, host: 'claude', handlers: [h] })` (`loadHandlers` needs a lock and `checkTool`, which a temp folder lacks); `dispatch({ type: 'session.start', … }, { sessionId: 's1' })` (fs-only, spawns nothing); the result text contains `hooked-rules: 1 issue found` and the rule file's path.
  - `build.test.mts`: `does not emit a colocated test` and `does not emit a shared test` (pure: call `buildable('lib/a.test.mts', 'src/t1/lib/a.test.mts')` → `false`; export `buildable` for the test).
- [ ] **Step 2:** `pnpm run test:unit` → those FAIL.
- [ ] **Step 3:** Implement the seams, the worker entry and `buildable()`.
- [ ] **Step 4:** `pnpm run test:unit` passes; `pnpm test` passes.
- [ ] **Step 5:** Minor-bump the three `tool.json`; `pnpm run harness:update`; `pnpm run build:check` clean; the three `cli.mjs check` pass.
- [ ] **Step 6:** Commit `feat: let tests swap the harness git lookups and keep tests out of the build`.

### Task 5: Node 24 minimum (D8)

**Files:** `src/shared/lib/install.mts:100`, the three `cli.mts`, `tests/agent-harness/host-config.test.mjs`, `.github/workflows/validate.yml`, `package.json`/`pnpm-lock.yaml` (`@types/node`), `skills/agent-harness-hook-runtime/SKILL.md:21,167` and any other SKILL.md naming Node 22; Test: `src/shared/lib/install.test.mts`

**Interfaces:** `requireNode24(version: string = process.versions.node): string | null`.

- [ ] **Step 1: Failing tests:** `requireNode24('24.0.0')` → `null`; `requireNode24('22.0.0')` → `'Node 24 or newer is required (found 22.0.0)'`.
- [ ] **Step 2:** FAIL → implement, rename callers → PASS. Callers include the legacy `tests/agent-harness/host-config.test.mjs` (lines 8, 88–89): move that `requireNode22` test now into `src/shared/lib/install.test.mts` as the two tests above and record it in `test-moves.md`, so `test:legacy` stays green.
- [ ] **Step 3:** Pin `@types/node` exact 24.x; `pnpm install`; `pnpm run typecheck`; update SKILL.md; `python3 scripts/skills.py validate`; `pnpm run harness:update`.
- [ ] **Step 3b:** In the same commit, swap the CI job (the old 22.0.0 job would fail on `requireNode24` from here on): in `.github/workflows/validate.yml`, `harness-node22` → `harness-node24`: checkout, `setup-node` with `node-version: "24.0.0"`, job `env: NODE_OPTIONS: --disable-warning=ExperimentalWarning` (covers grandchildren started through `sh -c` and `fs.globSync`'s own warning), step `node --run test:tools`; no pnpm, no install; update the job comment.
- [ ] **Step 4:** Commit `feat!: require Node 24 for the harness tools` (the PR title carries the `!` too, Task 9 Step 5).

### Task 6: Verify gate runs the unit suite (D9)

**Files:** `scripts/verify.mts` (`editChecks`); Test: `scripts/verify.test.mts` (this task moves the `editChecks`/`FULL_CHECKS` tests from `scripts/test-verify.mts`)

**Interfaces:** `editChecks(relPath)` appends `['pnpm', 'run', 'test:unit']` last when `linted(relPath)` or `relPath.startsWith('tests/support/fixtures/')`.

- [ ] **Step 1: Failing tests:** `editChecks('src/verify-gate/lib/run.mts')` deep-equals `[[BIOME,'check','src/verify-gate/lib/run.mts'], ['node','scripts/build.mts'], ['pnpm','run','test:unit']]`; `editChecks('tests/integrations/verify-gate/tree.test.mts')` ends with `['pnpm','run','test:unit']` and has no `test:integration`; `editChecks('tests/integrations/fixtures/x.mjs')` has no `test:unit`; `editChecks('tests/support/fixtures/claude/Stop.json')` deep-equals `[['pnpm','run','test:unit']]`; `FULL_CHECKS` contains `['pnpm','run','check']`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Commit `feat: run the unit suite on verify edit checks`.

### Task 7: Move the tests

Per file, the same loop:
1. Create the target `.mts` file(s): imports of `ASSETS` modules → relative `.mts` source (except installed-copy tests); helpers → `tests/support/*`; add types.
2. `tempRepo()` → `tempDir({ git: true })` where git only made the fixture or answered a lookup; real handler folders from `ASSETS` → `sourceTool()`; discovery from `process.cwd()` → an explicit folder.
3. Run under the preload: `node --import ./tests/support/unit-preload.mts --test <file>`. A test that throws `unit test started an outside program` moves, unchanged in substance, to `tests/integrations/<area>/`. A test that installs a tool or loads a handler from a tool folder goes to integration and uses `skills/*/assets/`.
4. `pnpm run typecheck`; `node_modules/.bin/biome check` on the moved `.mts` files (not fixtures: Biome exits 1 when every path given is ignored).
5. Remove the old file from `tests/agent-harness/` (so `test:legacy` drops it); run the reporter over all suites; compare with the baseline as in Task 1; record moves in `test-moves.md`.
6. `pnpm test` passes. Commit `test: move <area> tests to the unit and integration suites`.

Targets:

- [ ] **7.1 scripts** — `test-build` → `scripts/build.test.mts` (pure checks) + `tests/integrations/scripts/build.test.mts` (Biome-backed); remaining `test-verify` → `scripts/verify.test.mts` + `tests/integrations/scripts/verify.test.mts` (`main()` runs); `test-release-rules` → `scripts/release-rules.test.mts` (integration if anything spawns); `test-project-ready` → `scripts/project-ready.test.mts`; `test-release-lifecycle` → `tests/integrations/scripts/release-lifecycle.test.mts`. Delete `scripts/test-*.mts` and drop them from `test:legacy`.
- [ ] **7.2 verify-gate unit** — `triggers` → `src/verify-gate/lib/triggers.test.mts`; `run` → `src/verify-gate/lib/run.test.mts`; in-process parts of `verify-hosts`, `cli-verify` → `src/verify-gate/handler.test.mts`, `src/verify-gate/cli.test.mts`.
- [ ] **7.3 verify-gate integration** — `tree`, `verify-handler`, `verify-proof`, the install and CLI parts of `cli-verify`, the `installBoth()` parts of `verify-hosts` → `tests/integrations/verify-gate/`.
- [ ] **7.4 hooked-rules unit** — `hooked-rules-grammar` → `src/hooked-rules/lib/rules.test.mts`; `-delivery` (in process) → `lib/deliver.test.mts`; `-session` → `lib/session.test.mts`; `-stops` (in process) → `lib/stops.test.mts`; `-stop-gate` → `handler.test.mts`; `-cli` (no install) → `cli.test.mts`.
- [ ] **7.5 hooked-rules integration** — `ledger-worktree`, real-git `-stops`, the `startWorker(ASSETS.hookedRules)` tests of `-delivery`, `-cli` install → `tests/integrations/hooked-rules/`.
- [ ] **7.6 shared unit** — `state` → `src/shared/lib/state.test.mts`; `config` → `config.test.mts`; `host-config` and `install` → `install.test.mts` (install from a small fixture tool folder of `.mjs` files under `tests/support/fixtures/`).
- [ ] **7.7 hook-runtime unit** — `runtime` → `src/hook-runtime/lib/runtime.test.mts`; `failure` (in process) → `lib/runtime-failure.test.mts`; `capability-handler` → `lib/capabilities.test.mts`; `claude-adapter` (recorded payloads, fake `spawn`) → `lib/claude-adapter.test.mts`; `opencode-adapter` → `lib/opencode-adapter.test.mts` (split by area if over ~1500 lines); `supervisor` → `lib/supervisor.test.mts`; `cli-runtime` (no install) → `src/hook-runtime/cli.test.mts`.
- [ ] **7.8 hook-runtime integration** — `claude-checkout`, `claude-signals`, spawned-entry parts of `failure` and `claude-adapter` (spawn `node src/hook-runtime/claude.mts`), `cli-runtime` installs → `tests/integrations/hook-runtime/`.
- [ ] **7.9 build output** — `tests/integrations/build/`: `vendored.test.mts` (moved); `no-tests-shipped.test.mts` (walk `skills/*/assets/` and `.agents/harness/`, no name containing `.test.`); `smoke.test.mts` (import every emitted `.mjs`; install the three built tools into a `tempRepo()`; pipe `tests/support/fixtures/claude/Stop.json` into the installed `claude.mjs` and assert exit 0); `suites.test.mts` (read `package.json`, for every `--test` glob assert `fs.globSync` finds ≥1 file, naming the glob on failure). Uses only Node built-ins and git.
- [ ] **7.10 helpers and bench** (same commit as 7.11: after it no `tests/agent-harness/*.test.mjs` remains, so the legacy globs would match nothing and `suites.test.mts` would fail) — `helpers.test.mjs` → `tests/support/*.test.mts` (in process) or `tests/integrations/build/support.test.mts` (git); `bench-no-change.mjs` → `tests/integrations/bench/no-change.mts` (not a `*.test.mts`).
- [ ] **7.11 close out** (one commit with 7.10) — delete `tests/agent-harness/` (including the old fixture copies), `test:legacy`, the legacy part of `test:tools`, `tsconfig.legacy.json` (and its `typecheck` part); `test` = `pnpm run test:unit && pnpm run test:integration`. Baseline comparison clean apart from recorded moves. `time pnpm run test:unit` < 5 s — if not, fake or move the slowest tests (reporter durations). Record counts and times in `test-moves.md`. `node --run test:tools` passes in a copy of the checkout without `node_modules`, with the Node 24.0.0 `bin` first on `PATH` (`node --run` starts `node` from `PATH`).

### Task 8: Lint and CI

**Files:** `biome.json`, `.github/workflows/validate.yml`

- [ ] **Step 1:** `biome.json` keeps `!tests/**/fixtures` (covers `tests/support/fixtures/` and `tests/integrations/fixtures/`). `pnpm run lint` exits 0.
- [ ] **Step 2:** `validate.yml`: the test step is named `Run Node tests` and runs `pnpm test`; confirm `harness-node24` (Task 5) runs the final `test:tools`.
- [ ] **Step 3:** Commit `ci: name the Node test step`.

### Task 9: Docs, final checks, archive

**Files:** `AGENTS.md` (Node code bullets, Workflow step 3), `README.md:111-112` and test commands, `.agents/hooked-rules/repo-harness-tools.md:10`

- [ ] **Step 1:** AGENTS.md: replace "Tests of shipped tools stay `.mjs` …" with: unit tests `*.test.mts` next to their source, no outside programs (preload-enforced); integration tests in `tests/integrations/`; all strict `.mts`; tool tests use only Node built-ins and run on Node 24.0.0; shipped tools need Node 24. Step 3 keeps `pnpm run check` and names `pnpm run test:unit` for the fast loop.
- [ ] **Step 2:** README script lines point at the new files; the hooked rule names `tests/integrations/build/vendored.test.mts`; `node .agents/harness/hooked-rules/cli.mjs pointers` then `pointers --check` passes.
- [ ] **Step 3:** `pnpm run check`, `python3 scripts/skills.py validate`, `claude plugin validate .`, `python3 -m unittest discover -s scripts -p 'test_*.py'`, `node .agents/harness/verify-gate/cli.mjs run` — all exit 0.
- [ ] **Step 4:** `openspec validate split-node-tests`; sync the delta specs into `openspec/specs/`; archive the change; commit `docs: document the split Node test suites` and the archive.
- [ ] **Step 5:** The PR body states the unit and integration counts and times from `test-moves.md` and the baseline total, and lists every merged or deleted test with its reason (issue #91 "Done when"). It also states that the Done-when item "still tested on Node 22.0.0 in CI" is met by `harness-node24`, because the minimum was raised to Node 24 (design D8). The PR title is `feat!: split the Node tests into unit and integration suites and require Node 24` and the body ends with a `BREAKING CHANGE: the harness tools require Node 24` footer, because main squashes each PR into one commit titled by the PR and release-rules reads that commit.
