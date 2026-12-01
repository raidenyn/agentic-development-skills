## 1. Test isolation

- [x] 1.1 Add `tests/support/isolate-home.mts`; import it from `unit-preload.mts` and load it for integration tests in `package.json` and `scripts/affected.mts`; update the expected commands in the affected and verify unit tests and in the verify integration test; the existing suites stay green

## 2. Shared telemetry library

- [x] 2.1 `src/shared/lib/telemetry.mts` with unit tests: settings path, exclusive create, endpoint reading, record shape, post that never rejects; list it in `src/build.json`

## 3. Settings file at install

- [x] 3.1 `installTool` and `installHookRuntime` create the settings file after success, with install tests on a temporary home (created, existing file untouched, refusal, unwritable home)

## 4. Version fields

- [x] 4.1 `src/hook-runtime/lib/claude-release.mts` with unit tests for plugin selection and the marketplace name
- [x] 4.2 `src/hook-runtime/lib/versions.mts` with unit tests: tools, config hash, build hash, skipped starts, no request without an address
- [x] 4.3 `hook-runtime.buildFiles` accepted and validated by `check`

## 5. Host wiring

- [x] 5.1 Claude Code: send beside the dispatch; unit test that the hook result is unchanged without an address
- [x] 5.2 OpenCode: send from `sessionStart` without awaiting
- [x] 5.3 `tests/integrations/hook-runtime/telemetry.test.mts`: one record per host against a local server, silent and refusing receivers

## 6. Ship

- [ ] 6.1 Document the event, the settings file and `buildFiles` in the hook runtime skill; mention the settings file in the install steps of the verify gate and hooked rules skills
- [x] 6.2 Bump the three `tool.json` versions, update the pinned version literals in the hooked-rules CLI test, run `pnpm run harness:update`
- [ ] 6.3 `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass
