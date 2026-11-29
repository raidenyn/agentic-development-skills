# Test moves

`baseline-tests.txt` records every test name at the start (836 tests). After each area moves,
the current suites are compared with it: a test name may move file, be rewritten, or be merged
with another test; a missing name must be recorded here with its reason. Counts are tests.

| Area | Old file (tests) | New file(s) (tests) | Note |
| --- | --- | --- | --- |
| scripts | `scripts/test-build.mts` (29) | `scripts/build.test.mts` (7), `tests/integrations/scripts/build.test.mts` (30) | Eight new tests: four specifier rewrites, two `buildable` checks, two `planBuild` shared-import checks. Pure checks stay unit; `planBuild` runs Biome, so the rest is integration. `rootDirs matches the manifest` became `rootDirs is gone and every shared file exists`. |
| scripts | `scripts/test-verify.mts` (18) | `scripts/verify.test.mts` (12), `tests/integrations/scripts/verify.test.mts` (8) | The spawned `main()` runs stay integration; new edit-check cases came from design D9, and one test was merged into `FULL_CHECKS is the full list and contains the full check`. |
| scripts | `scripts/test-release-rules.mts` (4) | `scripts/release-rules.test.mts` (4) | |
| scripts | `scripts/test-project-ready.mts` (8) | `scripts/project-ready.test.mts` (8) | |
| scripts | `scripts/test-release-lifecycle.mts` (5) | `tests/integrations/scripts/release-lifecycle.test.mts` (5) | Spawns semantic-release and git. |
| verify-gate | `triggers.test.mjs` (16) | `src/verify-gate/lib/triggers.test.mts` (16) | Unit: pure trigger helpers, fixtures from `tests/support/fixtures/`. |
| verify-gate | `run.test.mjs` (9) | `tests/integrations/verify-gate/run.test.mts` (9) | Spawns real process groups (`/bin/sh`, `sleep`), so the guard makes it integration. |
| verify-gate | `tree.test.mjs` (24) | `tests/integrations/verify-gate/tree.test.mts` (24) | Real git. |
| verify-gate | `verify-handler.test.mjs` (72) | `tests/integrations/verify-gate/verify-handler.test.mts` (72) | Real git and gate commands. |
| verify-gate | `verify-proof.test.mjs` (7) | `tests/integrations/verify-gate/verify-proof.test.mts` (7) | Real git. |
| verify-gate | `verify-hosts.test.mjs` (20) | `tests/integrations/verify-gate/verify-hosts.test.mts` (20) | Installs the built tools. |
| verify-gate | `cli-verify.test.mjs` (16) | `tests/integrations/verify-gate/cli-verify.test.mts` (16) | Spawns the built CLIs. |
| hooked-rules | `hooked-rules-grammar.test.mjs` (36) | `src/hooked-rules/lib/rules.test.mts` (36) | Unit: pure grammar; `fakeRepo` instead of a git repo. |
| hooked-rules | `hooked-rules-session.test.mjs` (26) | `src/hooked-rules/lib/session.test.mts` (24), `tests/integrations/hook-runtime/session-timing.test.mts` (2) | The lock-wait tests use real 1 s timers, so they are integration. |
| hooked-rules | `hooked-rules-stop-gate.test.mjs` (21) | `src/hooked-rules/handler.test.mts` (20), `tests/integrations/hooked-rules/worktree.test.mts` (1) | The linked-worktree test needs real git, so it is integration. |
| hooked-rules | `hooked-rules-delivery.test.mjs` (89) | `tests/integrations/hooked-rules/delivery.test.mts` (89) | Starts handler workers and the built handler; integration. |
| hooked-rules | `hooked-rules-stops.test.mjs` (28) | `tests/integrations/hooked-rules/stops.test.mts` (28) | Real git and worktrees. |
| hooked-rules | `hooked-rules-cli.test.mjs` (29) | `tests/integrations/hooked-rules/cli.test.mts` (29) | Installs the built tools. |
| hooked-rules | `ledger-worktree.test.mjs` (3) | `tests/integrations/hooked-rules/ledger-worktree.test.mts` (3) | Real worktrees. |
| shared | `state.test.mjs` (22) | `src/shared/lib/state.test.mts` (22), `tests/integrations/hook-runtime/state-process.test.mts` (2) | Two tests spawn node processes (atomic write, lock race) so they are integration; two lookup-seam tests are new. |
| shared | `config.test.mjs` (5) | `src/shared/lib/config.test.mts` (5) | Unit: `fakeRepo`. |
| shared | `host-config.test.mjs` (7) | `src/shared/lib/install.test.mts` (7) | The merge tests moved here; the `requireNode22` test became the two `requireNode24` tests in Task 5. |
| shared | `install.test.mjs` (17) | `src/shared/lib/install.test.mts` (10), `tests/integrations/hook-runtime/install-cli.test.mts` (7) | The copied-CLI update/check tests spawn, so they are integration. |
| hook-runtime | `runtime.test.mjs` (36) | `src/hook-runtime/lib/runtime.test.mts` (36) | Unit: in-process handlers and worker loading. |
| hook-runtime | `opencode-adapter.test.mjs` (113) | `tests/integrations/hook-runtime/opencode-adapter.test.mts` (112), `tests/integrations/hook-runtime/opencode-process.test.mts` (1) | The whole file moved to integration (real timers and one real process group); the three-case linked-worktree test is restored with real git. |
| hook-runtime | `supervisor.test.mjs` (40) | `tests/integrations/hook-runtime/supervisor.test.mts` (40) | Real workers plus real process groups and kill escalation. |
| hook-runtime | `failure.test.mjs` (25) | `tests/integrations/hook-runtime/failure.test.mts` (25) | The failure path is exercised through the spawned entry. |
| hook-runtime | `capability-handler.test.mjs` (2) | `tests/integrations/hook-runtime/capability-handler.test.mts` (2) | Spawns the built claude.mjs. |
| hook-runtime | `claude-adapter.test.mjs` (54) | `tests/integrations/hook-runtime/claude-adapter.test.mts` (54) | Recorded payloads plus the spawned entry. |
| hook-runtime | `cli-runtime.test.mjs` (17) | `tests/integrations/hook-runtime/cli-runtime.test.mts` (17) | Installs and spawns the built CLIs. |
| hook-runtime | `claude-checkout.test.mjs` (20) | `tests/integrations/hook-runtime/claude-checkout.test.mts` (20) | Real worktrees and git. |
| hook-runtime | `claude-signals.test.mts` (11) | `tests/integrations/hook-runtime/claude-signals.test.mts` (11) | Spawns the entry and real process groups. |
| build output | `vendored.test.mjs` (3) | `tests/integrations/build/vendored.test.mts` (3) | |
| support | `helpers.test.mjs` (4) | `tests/support/opencode.test.mts` (1), `tests/integrations/build/support.test.mts` (3) | The fake-server test is unit; tempRepo, ASSETS/runNode and linkedWorktree need real git/node and are integration. |
| bench | `bench-no-change.mjs` | `tests/integrations/bench/no-change.mts` | Not a test: a benchmark run by hand. |

## Final counts

- Baseline: 836 tests.
- Unit: 221 tests, about 3.5 s wall clock (`pnpm run test:unit`).
- Integration: 645 tests (`pnpm run test:integration`).
- Total: 866 tests, 30 more than the baseline: the preload (8), git lookup (4: 2 in `git.test.mts`, 2 in
  `state.test.mts`), build rewrite/buildable (6), sourceTool (1), install Node minimum (2), verify edit
  checks (2 net), build-output checks (5), and two `planBuild` shared-import checks (2).
- `node --run test:tools` on Node 24.0.0 in a copy without `node_modules` (with
  `NODE_OPTIONS=--disable-warning=ExperimentalWarning`): 190 unit tool tests and 602 integration tool tests pass.

Task 7.7's per-file unit targets were superseded by the guard and the D9 budget: `opencode-adapter`,
`failure`, `claude-adapter`, `supervisor`, `run`, `cli-runtime`, `claude-checkout` and `claude-signals`
moved wholesale to integration, and the two real-timer session tests did too. `verify.md` records this.

Renamed tests (no test lost): `FULL_CHECKS is the full list` → `... and contains the full check`;
`edit of a harness/source/repo-script ...` → their new edit-check names; `rootDirs matches the manifest` →
`rootDirs is gone and every shared file exists`; `install/update ... 0.3.0` → `0.4.0`; `requireNode22 passes
on this runtime` → the two `requireNode24` tests.
