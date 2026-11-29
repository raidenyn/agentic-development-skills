## 1. Baseline

- [x] 1.1 Install dependencies, confirm `pnpm run check` passes, and measure every function over 20 or 80 lines again; update the table in `design.md` if the tree moved
- [x] 1.2 Run the tests with `--experimental-test-coverage` and list the uncovered branches inside the functions to be refactored

## 2. Scripts and test support

- [x] 2.1 Refactor `planBuild` in `scripts/build.mts` and lower or delete its override
- [x] 2.2 Refactor `run` in `scripts/verify.mts` and lower or delete its override
- [x] 2.3 Extract and unit test the item update loop of `scripts/project-ready.mts` `main`, and lower or delete its override
- [x] 2.4 Split `fakeOpencodeServer` in `tests/support/opencode.mts` and delete its length override

## 3. hooked-rules

- [x] 3.1 Bump `version` in `src/hooked-rules/tool.json` to 0.4.1 and add the characterization tests found in 1.2
- [x] 3.2 Refactor `split` (`rules.mts`) and `stopsConfig` (`stops-config.mts`); adjust overrides
- [x] 3.3 Refactor `gate` and `momentMatches` (`deliver.mts`) and `applyBlock` (`pointers.mts`); adjust overrides
- [x] 3.4 Refactor `acquireLedgerLock` (`ledger.mts`); adjust its override
- [x] 3.5 Split `createHookedRulesHandler` (`handler.mts`) to 80 lines; adjust its overrides
- [x] 3.6 Run the hooked-rules tests, then `pnpm run harness:update`

## 4. verify-gate and shared

- [x] 4.1 Bump `version` in `src/verify-gate/tool.json` to 0.3.1 and in `src/hook-runtime/tool.json` to 0.4.1, and add the characterization tests found in 1.2
- [x] 4.2 Refactor the task file walk and `afterTool` (`verify-gate/handler.mts`); adjust its override
- [x] 4.3 Refactor `runGate` (`gate.mts`) and `runCommand` (`run.mts`); adjust overrides
- [x] 4.4 Refactor `claudeTimeoutIssues` (`src/shared/lib/install.mts`); adjust its override
- [x] 4.5 Run `pnpm run test:tools` (all three tools; only the vendored test may fail), then `pnpm run harness:update`

## 5. hook-runtime

- [x] 5.1 Add the characterization tests found in 1.2, including the test that `claude.mts` `main` releases a merged turn-end block after a later throw
- [x] 5.2 Refactor `toEvent` (`claude-adapter.mts`); adjust its override
- [x] 5.3 Refactor `onMessage` and `resolveCommand` (`supervisor.mts`); adjust its override
- [x] 5.4 Refactor `dispatch`, `runHandler` and `createRuntime` (`runtime.mts`); delete its length override and adjust complexity
- [x] 5.5 Refactor `main` and `configuredTimeout` (`claude.mts`); delete its length override and adjust complexity
- [ ] 5.6 Move `toToolEvent` and `eventDeadlines`, already split, into `opencode-event.mts`
- [ ] 5.7 Move the shared state, session records, and ownership and identity logic out of `setup`, with `decideOwn` and `walk` at most 15
- [ ] 5.8 Move marks, dispatch, turn end and hooks out of `setup`, with `begin`, `turnEnd`, `onEvent`, `takeMark` and both tool hooks at most 15 and no new override entry; delete the adapter's length override and adjust complexity
- [ ] 5.9 Compare the adapter diff with the old code for the ordering rules in `design.md`, run all tool tests, then `pnpm run harness:update`

## 6. Close out

- [ ] 6.1 Check `biome.json`: no length override, no complexity override above 20, each at its file's worst score; no `biome-ignore` for either rule
- [ ] 6.2 State the ceiling of 20 in the `AGENTS.md` sentence on overrides
- [ ] 6.3 Run `python3 scripts/skills.py validate`, `claude plugin validate .`, the Python tests, `pnpm run check` and each tool's installed `check`
- [ ] 6.4 Run the no-change benchmark (`tests/integrations/bench/no-change.mts`) before the first refactor and after the last, and report the difference
