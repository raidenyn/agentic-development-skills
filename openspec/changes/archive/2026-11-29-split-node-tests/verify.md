# Verification Report: split-node-tests

## Summary
| Dimension    | Status |
|--------------|--------|
| Completeness | 33/33 tasks; 20 requirements (10 added, 10 modified) checked; 1 removal confirmed, 0 renames |
| Correctness  | 20/20 requirements implemented; scenarios covered by unit or integration tests |
| Coherence    | Design D1–D9 followed; one plan-level deviation noted below |

## Completeness

- **Task Completion**: 33 of 33 checkboxes in `tasks.md` are `- [x]`.
- **Spec Coverage**: every ADDED and MODIFIED requirement in the five delta specs was searched in the
  codebase and found:
  - `node-test-suites`: unit tests colocated (221 under `src/`, `scripts/`, `tests/support/`), the
    `--import` preload and its guard tests, 645 integration tests under `tests/integrations/`, the
    `test:unit`/`test:integration`/`test:tools` commands, strict `tsconfig.json`, the build's
    `buildable()` test skip, no-tests-shipped and smoke checks, `GitLookup`/`setGitLookup`.
  - `code-quality-checks`: `editChecks()` appends `pnpm run test:unit`; `scripts/*.mts` run directly;
    strict typecheck covers `tests/**/*.mts`; `FULL_CHECKS` unchanged; `validate.yml` runs `pnpm test`
    and the Node 24 job runs `test:tools`.
  - `harness-source-build`: real shared imports (`../shared/lib/…`), `rewriteSpecifiers` with the
    unlisted-shared error, `rootDirs` removed, `buildable()` skips `.test.mts`, build output unchanged.
  - `harness-tool-install`: `requireNode24` and the install message; `@types/node` 24.19.4; SKILL.md
    says Node 24; the copied tools still carry no TypeScript (no-tests-shipped and smoke).
  - `node-package-management`: `release-rules.test.mts` still reads `.releaserc.json`; the Node 24 job
    is pinned to exactly 24.0.0 with no install.
- **Removed requirement**: "Repo scripts are TypeScript run without a build" is gone; the only behavior
  its reason removes (tests on Node 22.0.0) is gone (`harness-node24` replaces the job, no Node 22
  reference remains outside `requireNode24`'s rejection test). Its remaining behavior returns, as the
  reason states, under the ADDED "Repo scripts are TypeScript run directly", so the surviving
  `scripts/*.mts` are intentional, not a leftover.

## Correctness

- **Requirement Implementation Mapping**: all 20 ADDED/MODIFIED requirements map to code (see paths in
  `test-moves.md` and `apply.md`); no divergence found.
- **Scenario Coverage**: every scenario has a test. Spot checks: `suites.test.mts` (a glob matching
  nothing), `unit-preload.test.mts` (git, worker, chdir, eval), `source-tool.test.mts` (real handler in
  a unit test), `smoke.test.mts` (imports every emitted module, one installed event), `no-tests-shipped`
  (colocated and installed copy), `state.test.mts` (fake/restore lookup), `verify.test.mts` (all four
  edit-check scenarios), `install.test.mts` (Node 25 floor and the 22 rejection).

## Coherence

- **Design Adherence**: D1 real paths + rewrite; D2 `node:test` commands; D3 preload (no spawn, eval
  rejection, file workers, fs git lookup, `syncBuiltinESMExports`); D4 `GitLookup`/`setGitLookup`,
  worker entry by extension, no behavior change without injection; D5 layout and installed-copy tests;
  D6 `buildable()`; D7 single strict tsconfig; D8 Node 24 minimum and CI floor; D9 edit trigger and the
  under-5s unit budget (measured about 3.5s).
- **Code Pattern Consistency**: `.mts`, erasable syntax, `any` at host/JSON boundaries, Biome clean.

## Issues

### WARNING
- **Plan-level split differs from Task 7's per-file targets**: `opencode-adapter`, `failure`,
  `claude-adapter`, `supervisor`, `run`, `cli-runtime`, `claude-checkout` and `claude-signals` moved
  wholesale to `tests/integrations/` rather than splitting their in-process parts into unit files.
  Reason: most of their tests wait on real timers (1–2 s) or spawn, which made `test:unit` 13.6 s; the
  design makes the guard the arbiter and the D9 budget (under 5 s) is met at 3.5 s. The unit suite has
  221 tests and the integration suite 645, not the "roughly 480/350" estimate. Recommendation: if a
  larger unit suite is wanted later, split the pure mapping tests out of `claude-adapter.test.mts` and
  `failure.test.mts`; no spec behavior depends on the count.

### SUGGESTION
- `test-moves.md` records the renames and the 28 new tests; the PR body should repeat the counts and
  the Node 24 breaking change, as plan Task 9 Step 5 asks.

## Final Assessment

No critical issues. 1 warning to consider (the plan-level split/count deviation, not a spec
requirement). Ready for archive with the noted improvement.
