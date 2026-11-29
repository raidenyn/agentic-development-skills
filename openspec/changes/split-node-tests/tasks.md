## 1. Baseline

- [x] 1.1 Add `tests/support/list-tests.mts` (a reporter printing `<file>\t<suite > … > test>`) and record today's suite into `baseline-tests.txt` in this change folder

## 2. Source loads without a build (design D1)

- [x] 2.1 `rewriteSpecifiers(js, sourcePath, shared)` in `scripts/build.mts` rewrites shared imports to the in-tool path and throws, before Biome, on an unlisted one; unit tests for both
- [x] 2.2 Rewrite the 38 shared imports under `src/<tool>/` to real paths; remove `rootDirs`
- [x] 2.3 `pnpm run build` leaves `skills/*/assets/` byte-identical and every `src/**/*.mts` imports in plain Node

## 3. Test support, unit preload and scripts (design D2, D3, D5, D7)

- [x] 3.1 Typed `tests/support/` modules extracted from `helpers.mjs` and `verify-helpers.mjs`; fixtures copied to `tests/support/fixtures/`
- [x] 3.2 `tests/support/unit-preload.mts` with the no-spawn guard (incl. eval workers) and its tests; 4.1 adds the fs git lookup to it
- [x] 3.3 `tsconfig.json` strict over `src/`, `scripts/`, `tests/**/*.mts` with `allowJs: false`; `tsconfig.legacy.json` for the unmoved `tests/agent-harness/**/*.mjs`
- [x] 3.4 `package.json`: `test:unit`, `test:integration`, `test:tools`, `test:legacy` (today's globs), `test` runs all; `check` order unchanged

## 4. Shipped-code seams (design D4, D6)

- [x] 4.1 `GitLookup` + `setGitLookup()` in `src/shared/lib/state.mts`; `gitDir`, `gitCommonDir`, `opencode-adapter` `findRepoRoot` and the three CLIs' `defaultRepo()`/`install()` go through it; the unit preload installs the fs lookup
- [x] 4.2 `supervisor.mts` resolves `worker-entry` by its own extension
- [x] 4.3 `buildable()` skips `*.test.mts`; build tests prove no colocated or shared test is emitted
- [x] 4.4 Minor-bump the three `tool.json` versions; `pnpm run harness:update`

## 5. Node 24 minimum (design D8)

- [x] 5.1 `requireNode24(version?)` with the new message, all callers, including the legacy `host-config` test (moved to `install.test.mts`)
- [x] 5.2 `@types/node` to an exact 24.x; typecheck passes
- [x] 5.3 SKILL.md Node lines say Node 24
- [x] 5.4 `harness-node22` → `harness-node24` on exactly 24.0.0, no install, `node --run test:tools` (same commit as 5.1)

## 6. Verify gate (design D9)

- [x] 6.1 `editChecks()` adds `pnpm run test:unit`; tests in `scripts/verify.test.mts`

## 7. Move the tests (unit next to source, integration under tests/integrations/)

- [x] 7.1 Scripts tests (`test-build`, `test-verify`, `test-release-rules`, `test-project-ready`, `test-release-lifecycle`); delete the old `scripts/test-*.mts`
- [x] 7.2 verify-gate unit (`triggers`, `run`, in-process parts of `verify-hosts`, `cli-verify`)
- [x] 7.3 verify-gate integration (`tree`, `verify-handler`, `verify-proof`, install/CLI parts of `cli-verify`, `verify-hosts` installs)
- [x] 7.4 hooked-rules unit (`grammar`, `delivery`, `session`, `stops` in process, `stop-gate`, `cli` without install)
- [x] 7.5 hooked-rules integration (`ledger-worktree`, real-git `stops`, `delivery` worker-from-assets tests, `cli` install)
- [x] 7.6 shared unit (`state`, `config`, `host-config`, `install` with a source fixture)
- [ ] 7.7 hook-runtime unit (`runtime`, in-process `failure`, `capability-handler`, `claude-adapter` payloads, `opencode-adapter`, `supervisor`, `cli-runtime` without install)
- [ ] 7.8 hook-runtime integration (`claude-checkout`, `claude-signals`, spawned `failure`/`claude-adapter`, `cli-runtime` installs)
- [ ] 7.9 Build-output tests: `vendored`, `no-tests-shipped`, `smoke`, `suites`
- [x] 7.10 `helpers.test.mjs` and `bench-no-change.mjs` (one commit with 7.11)
- [x] 7.11 Delete `tests/agent-harness/` (old fixture copies included), `test:legacy`, the legacy part of `test:tools`, `tsconfig.legacy.json`, `tsconfig.tests.json`; compare with the baseline; unit suite under 5 s

## 8. Lint and CI

- [ ] 8.1 `biome.json` covers the new paths, fixtures ignored
- [ ] 8.2 `validate.yml`: the test step runs `pnpm test`

## 9. Docs, final checks, archive

- [ ] 9.1 AGENTS.md, README.md, `.agents/hooked-rules/repo-harness-tools.md` and its pointer block
- [ ] 9.2 `pnpm run check`, `python3 scripts/skills.py validate`, `claude plugin validate .`, Python tests, `node .agents/harness/verify-gate/cli.mjs run`
- [ ] 9.3 Sync the delta specs and archive the change in the same PR
