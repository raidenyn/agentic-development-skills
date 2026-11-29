## Context

- 835 Node tests, about 75 s: 31 `.mjs` files in `tests/agent-harness/` (16k lines with helpers) and five
  `scripts/test-*.mts`. The `.mjs` tests import the built tools through `ASSETS` in `helpers.mjs`
  (`skills/*/assets/<tool>/`). `tempRepo()` runs `git init/config/add/commit` for every test.
- Measured on main + #84 (issue #91): 589 tests run git — 223 only to make the fixture repo, 235 because the
  code asks git where things are, 131 for real git work. Of the 246 without git, 190 are in process.
- `tsconfig.json` checks `src/**/*.mts` and `scripts/**/*.mts` strictly, with
  `rootDirs: [src/hook-runtime, src/verify-gate, src/shared, src/hooked-rules]`. `tsconfig.tests.json`
  checks `tests/**/*.mjs` with `checkJs`, `strict: false`.
- **38 relative imports in `src/<tool>/` name files that do not exist there** (`./state.mts`,
  `./config.mts`, `./install.mts`, …). `rootDirs` hides this from `tsc`; the build copies shared files in.
  `node -e "import('./src/hook-runtime/lib/supervisor.mts')"` fails with `ERR_MODULE_NOT_FOUND`.
- `scripts/build.mts` emits every `.mts` under `src/<tool>/` except `*.types.mts`, rewrites relative
  `.mts` specifiers to `.mjs`, and fails on a relative specifier that names no emitted file.
- The `harness-node22` CI job runs `node --test "tests/agent-harness/*.test.mjs"` on Node 22.0.0 with no
  install. `src/shared/lib/install.mts` `requireNode22()` gates install.
- #84 added `fakeClock()` in `helpers.mjs` and `now`/`setTimer`/`clearTimer` on `RuntimeOptions`.
- Git lookups: `gitDir`/`gitCommonDir` in `src/shared/lib/state.mts` (`execFileSync`), `findRepoRoot` in
  `src/hook-runtime/lib/opencode-adapter.mts:156`, and `findRepoRoot`/`gitDirs` in
  `src/hook-runtime/claude.mts`, which already go through an injected `spawn`.

## Goals / Non-Goals

**Goals:**
- A unit suite next to the source that starts no outside program and finishes in a few seconds.
- An integration suite under `tests/integrations/` with real tools and minimal mocks.
- Every test is `.mts`, strict-type-checked, erasable syntax only, run by `node:test` with no build.
- Source `.mts` loads in plain Node, so any runner or a REPL can import it.
- No test file is ever emitted into `skills/*/assets/` or `.agents/harness/`.
- The test count does not drop; each test is moved, rewritten or knowingly merged.

**Non-Goals:**
- A new test runner (Vitest, Jest).
- Changing any shipped behaviour other than the Node minimum.
- The Python tests under `scripts/test_*.py`.
- Coverage reporting or watch mode.

## Decisions

### D1. Shared files are imported by their real path; the build rewrites the specifier
A file in `src/<tool>/` imports a shared module as `../shared/lib/x.mts` (relative to its own folder, e.g.
`src/hook-runtime/lib/supervisor.mts` → `../../shared/lib/state.mts`). `rewriteSpecifiers(js, sourcePath,
shared)` receives the tool's `shared` list: a relative specifier that resolves into `src/shared/<rel>` is
rewritten to the relative path of the emitted `<rel>` inside the same tool (`./state.mjs`), and throws a
`BuildError` naming the source file and the original specifier when `<rel>` is not listed. The check runs
before Biome, so it cannot be bypassed by a tool's own file that happens to have the same emitted name, and
its test needs no outside program. Shared files import each other by plain relative paths, which stay valid.
`rootDirs` is removed from `tsconfig.json`. The emitted output of Task 2 is byte-identical, which
`pnpm run build:check` proves.
- *Over a `registerHooks` preload that mirrors `rootDirs`:* that keeps the source unloadable outside one
  command and hides the mismatch. *Over Vitest/Jest:* neither resolves `rootDirs` by itself (Vitest also
  needs Node ≥22.12, Jest fights `.mts`, ESM, real workers and TS 7), and both add dependencies.

### D2. `node:test` runs both suites
Node 24 and 26 strip types by default, so `node --test` runs `.mts` directly. Commands:
- `test:unit`: `node --import ./tests/support/unit-preload.mts --test "src/**/*.test.mts" "scripts/**/*.test.mts" "tests/support/**/*.test.mts"`
- `test:integration`: `node --test "tests/integrations/**/*.test.mts"`
- `test:tools`: the unit tests under `src/` and `tests/support/` plus the integration areas `hook-runtime`, `verify-gate`,
  `hooked-rules` and `build` — the tests of the shipped tools, which need no npm package (D8).
- `test`: `pnpm run test:unit && pnpm run test:integration` (plus `test:legacy` while tests are moving).
`check` stays build check → typecheck → lint → test. Because `node --test` exits 0 when a glob matches
nothing, `tests/integrations/build/suites.test.mts` asserts that every glob in these scripts matches at
least one file.

### D3. The unit preload: no-spawn guard and an fs git lookup
`tests/support/unit-preload.mts`, loaded with `--import` by `test:unit`. Node loads an `--import` preload in
every file-based `Worker` too, so both parts reach handler workers.
- **Guard:** replaces `child_process.{spawn,spawnSync,execFile,execFileSync,exec,execSync,fork}` with
  functions that throw `unit test started an outside program: <argv>`, wraps `worker_threads.Worker` so an
  `eval: true` worker (which does not inherit the preload) throws and every file worker gets
  `execArgv: [...(options.execArgv ?? []), '--disable-warning=ExperimentalWarning', '--import', import.meta.url]`,
  never `process.execArgv`: under `node --test` on Node 26 it holds flags a Worker rejects
  (`ERR_WORKER_INVALID_EXEC_ARGV`) and the relative `--import` path, which a worker resolves again against
  the current folder and so breaks after `process.chdir`. Then it calls `syncBuiltinESMExports()` so named imports see the patched bindings.
- **Git lookup:** calls `setGitLookup(fsGitLookup())` (D4) with `fsGitLookup` from `tests/support/git.mts`
  (test code, never shipped): a pure-fs lookup that walks up from the given folder to the nearest `.git`
  *directory*; `gitCommonDir` equals `gitDir`. Unit fixtures create `<dir>/.git/` with `mkdir`; no git runs.
  Linked worktrees (`.git` is a file) are integration territory. Unit tests pass an explicit folder
  (`--repo`, `repoRoot`, `ctx.directory`) and never rely on the process's current folder.
The preload has its own unit tests. Real timers are not blocked; tests use the fake clock where #84 made
one available. A test that the guard rejects belongs in `tests/integrations/` or needs a fake; the guard is
the arbiter of the per-file split listed in issue #91.

### D4. Injectable git lookups (no behaviour change without injection)
- `src/shared/lib/state.mts` gets
  `GitLookup { gitDir(dir): string; gitCommonDir(dir): string; showToplevel(dir): string | null; isWorkTree(dir): boolean }`
  with the current `execFileSync` calls as the default, and
  `setGitLookup(fake?: Partial<GitLookup>): () => void`, which merges a fake over the *current* lookup and
  returns a restore that puts back the previous one (so a partial fake under the preload keeps the fs
  answers for the other methods). A module seam rather than an option: the lookups run deep inside every dispatch, in handler
  workers too, and three tools share them; the unit preload installs the fs lookup in every thread (D3).
- Callers that only locate things use it: `gitDir`/`gitCommonDir` in `state.mts`, `findRepoRoot` in
  `opencode-adapter.mts`, and the CLIs' `defaultRepo()` (`--show-toplevel`) and `install()`
  (`--is-inside-work-tree`) in `src/{hook-runtime,verify-gate,hooked-rules}/cli.mts`.
- `claude.mts`: already injectable through `spawn`; unit tests pass a fake `spawn`. No change.
- `src/hook-runtime/lib/supervisor.mts` resolves its worker entry by its own extension
  (`worker-entry.mts` from source, `worker-entry.mjs` when built), so supervisor and runtime unit tests can
  start workers from source. Handler folders it loads stay `handler.mjs` (installed tools or fixtures).
- The `--git-path` lookup stays as it is unless a unit test needs it.
- Bump `version` in each tool's `tool.json` once, by a minor step (the Node 24 floor, D8, breaks target
  repos on Node 22), then `pnpm run harness:update`.

### D5. Where tests live and what they import
- Unit: `src/<tool>/**/<module>.test.mts` and `scripts/<script>.test.mts` (the old `scripts/test-*.mts`
  become `scripts/<name>.test.mts`, split where a file mixes unit and integration). Shared-file tests go
  next to `src/shared/lib/*.mts`. They import `.mts` source.
- Integration: `tests/integrations/<area>/*.test.mts`, areas `hook-runtime/`, `verify-gate/`,
  `hooked-rules/`, `build/` (tool tests) and `scripts/` (repo scripts), fixtures only they use under
  `tests/integrations/fixtures/`. They import `.mts` source and spawn the CLI commands that do not touch
  the tool's own folder (`run`, `pointers`) as `node src/<tool>/cli.mts …`.
- **Installed-copy tests read the build output.** `install`, `update` and `check` copy or compare the CLI's
  own folder (`installTool({ sourceDir: HERE })`, `checkTool({ toolDir: HERE })`), so from `src/` they would
  copy `.mts` source or always report drift. Every test that runs `install`, `update` or `check`, or that
  needs a shipped tool's built handler or an installed copy, uses `skills/*/assets/<tool>/`. Such tests load
  asset modules only through `await import(pathToFileURL(path).href)` with a computed path, cast to the
  source types (`as typeof import('../../../src/…mts')`), never a static `.mjs` import (tsconfig has
  `allowJs: false`).
- **Real handlers from source.** `tests/support/source-tool.mts` exports
  `sourceTool(tool: 'verify-gate' | 'hooked-rules'): Promise<TempDir>`: a temp tool folder with the tool's
  `tool.json` and a `handler.mjs` of one line, `export { default } from '<repo>/src/<tool>/handler.mts';`.
  Runtime, supervisor, `verify-hosts` and hooked-rules delivery tests load it, so real handlers run from
  source under the unit preload and stay unit tests. Fixture handlers under `tests/support/fixtures/` are
  fine in unit tests too. These tests, plus `tests/integrations/build/smoke.test.mts` (imports every emitted `.mjs`, installs
  the built tools into a fixture, dispatches one Claude event through the built `claude.mjs`), keep the
  emitted files exercised.
- Helpers shared by both suites: typed `.mts` modules under `tests/support/` (`temp.mts`, `clock.mts`,
  `opencode.mts`, `claude-payloads.mts`, `process.mts`, `verify.mts`), fixtures both suites read under
  `tests/support/fixtures/`. Nothing under `tests/` is emitted. Fakes are typed against the real interfaces
  (`RuntimeOptions['now' | 'setTimer' | 'clearTimer']`, `PluginOptions`, `GitLookup`).

### D6. Tests never ship
`buildable()` in `scripts/build.mts` skips `*.test.mts` (and any `__tests__`/test-support file if one is
ever placed under `src/`). `src/build.json` never lists a test. A build unit test proves that a
`*.test.mts` under `src/<tool>/` and under `src/shared/` produces no output, and an integration test lists
`skills/*/assets/` and `.agents/harness/` and finds no `*.test.*`.

### D7. Strict type check of tests
One strict `tsconfig.json` covers `src/**/*.mts`, `scripts/**/*.mts` and `tests/**/*.mts`, with
`allowJs: false`. While `.mjs` tests are still moving, `tsconfig.legacy.json` (which replaces `tsconfig.tests.json`)
keeps checking `tests/agent-harness/**/*.mjs` as today; it is deleted when the last file moves.
`@types/node` moves to major 24 to match the new minimum (types that need 26 would otherwise pass the
check and break on 24).

### D8. Node 24.0.0 minimum
- `requireNode22` becomes `requireNode24(version = process.versions.node)` with message
  `Node 24 or newer is required (found <version>)`.
- SKILL.md lines and specs say Node 24.
- The repo's own tooling stays on `.nvmrc` (26): semantic-release and its plugins require Node ≥26.13, so
  repo-script tests do not run on 24.
- CI: the `harness-node22` job becomes `harness-node24`, pinned to exactly `24.0.0` (the floor
  `requireNode24` accepts), with no install, running `node --run test:tools`. The tool tests and
  `tests/support` import only Node built-ins, so no `node_modules` is needed. The `validate` job keeps
  `.nvmrc` and runs `pnpm test`.
- The release notes get the breaking call-out from the squash commit: the PR title is `feat!: …` and the
  body carries `BREAKING CHANGE: the harness tools require Node 24`; the job also sets
  `NODE_OPTIONS=--disable-warning=ExperimentalWarning`.
- `package.json` `engines` stays `>=26.13` (repo dev tooling); the shipped promise is in the specs and SKILL.md.

### D9. Verify gate
`editChecks()` in `scripts/verify.mts` adds `['pnpm', 'run', 'test:unit']` for a non-generated,
non-fixture `.mts`/`.mjs` under `src/`, `scripts/` or `tests/`, after Biome and the build, and for any
file under `tests/support/fixtures/` (fixtures the unit suite reads; no Biome). Fixtures under
`tests/integrations/fixtures/` run nothing on edit; turn end covers them. It goes through
pnpm because the `node-package-management` spec says the verify command starts Node checks through pnpm.
Budget: `pnpm run test:unit` under 5 s wall clock on the dev machine; over budget is a task failure, fixed
by moving slow tests or faking more, not by raising the budget silently.

## Risks / Trade-offs

- [A huge mechanical move hides a lost test] → Record the test count per file before and after
  (`node --test` reporter output), compare totals in the PR, list every merge or deletion.
- [Real-path imports change build rewriting] → `build:check` must show zero diff in `skills/*/assets/`;
  extend the build tests for the shared-specifier rewrite and for an unlisted shared import.
- [`syncBuiltinESMExports` misses a binding captured before the preload] → The guard runs via `--import`,
  before any test module loads; its own test imports `execFileSync` by name and asserts it throws.
- [A module-level `setGitLookup` leaks between tests] → It returns a restore; helpers wrap it in
  `t.after(restore)`. node:test runs each file in its own process, so leaks stay within a file.
- [Built output loses runtime coverage when tests import source] → Installed-copy tests and the build smoke
  test exercise `skills/*/assets/`, and they run on Node 24.0.0 in `harness-node24`.
- [Moves in progress drop tests from the gate] → `test:legacy` and `tsconfig.legacy.json` keep the unmoved
  `.mjs` tests running and checked until the last one moves.
- [Node 24.0.0 prints `ExperimentalWarning: Type Stripping…` to stderr for every `.mts` process] → Tests
  that assert an empty stderr would pass on 26 and fail in `harness-node24`. `runNode`/`directSpawn` in
  `tests/support/process.mts` pass `--disable-warning=ExperimentalWarning` when they start `.mts`, and
  `test:tools` passes it to `node --test`.
- [Raising the minimum breaks target repos still on Node 22] → Called out as BREAKING in the release notes;
  `install`/`update` fail early with a clear message.
- [Strict typing of 16k lines of tests is slow work] → Prefer typing helpers and fakes well; use `any` only
  at host/JSON payload boundaries, as AGENTS.md allows.

## Migration Plan

Single PR, in this order so each step is green: baseline → real-path imports + build rewrite (assets
unchanged) → test support, unit preload, new scripts with `test:legacy` kept → build skips tests, git-lookup
seams, worker entry, version bumps, `harness:update` → Node 24 minimum → verify edit check → move tests file
by file (guard decides), delete legacy → CI → docs and specs → sync and archive the change. Rollback is reverting the PR.

## Open Questions

- None blocking.
