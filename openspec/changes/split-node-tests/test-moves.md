# Test moves

`baseline-tests.txt` records every test name at the start (836 tests). After each area moves,
the current suites are compared with it: a test name may move file, be rewritten, or be merged
with another test; a missing name must be recorded here with its reason. Counts are tests.

| Area | Old file (tests) | New file(s) (tests) | Note |
| --- | --- | --- | --- |
| scripts | `scripts/test-build.mts` (29) | `scripts/build.test.mts` (7), `tests/integrations/scripts/build.test.mts` (28) | Six new tests: four specifier rewrites, two `buildable` checks. Pure checks stay unit; `planBuild` runs Biome, so the rest is integration. `rootDirs matches the manifest` became `rootDirs is gone and every shared file exists`. |
| scripts | `scripts/test-verify.mts` (18) | `scripts/verify.test.mts` (12), `tests/integrations/scripts/verify.test.mts` (8) | The spawned `main()` runs stay integration; new edit-check cases came from design D9, and one test was merged into `FULL_CHECKS is the full list and contains the full check`. |
| scripts | `scripts/test-release-rules.mts` (4) | `scripts/release-rules.test.mts` (4) | |
| scripts | `scripts/test-project-ready.mts` (8) | `scripts/project-ready.test.mts` (7) | |
| scripts | `scripts/test-release-lifecycle.mts` (5) | `tests/integrations/scripts/release-lifecycle.test.mts` (5) | Spawns semantic-release and git. |
| verify-gate | `triggers.test.mjs` (16) | `src/verify-gate/lib/triggers.test.mts` (16) | Unit: pure trigger helpers, fixtures from `tests/support/fixtures/`. |
| verify-gate | `run.test.mjs` (9) | `tests/integrations/verify-gate/run.test.mts` (9) | Spawns real process groups (`/bin/sh`, `sleep`), so the guard makes it integration. |
| verify-gate | `tree.test.mjs` (24) | `tests/integrations/verify-gate/tree.test.mts` (24) | Real git. |
| verify-gate | `verify-handler.test.mjs` (72) | `tests/integrations/verify-gate/verify-handler.test.mts` (72) | Real git and gate commands. |
| verify-gate | `verify-proof.test.mjs` (7) | `tests/integrations/verify-gate/verify-proof.test.mts` (7) | Real git. |
| verify-gate | `verify-hosts.test.mjs` (20) | `tests/integrations/verify-gate/verify-hosts.test.mts` (20) | Installs the built tools. |
| verify-gate | `cli-verify.test.mjs` (16) | `tests/integrations/verify-gate/cli-verify.test.mts` (16) | Spawns the built CLIs. |
