## MODIFIED Requirements

### Requirement: Test commands
`pnpm run test:unit` SHALL run every `*.test.mts` under `src/`, `scripts/` and `tests/support/` with the preload, through `scripts/unit-tests.mts`: it packs the files into at most one `--test-isolation=none` process per core, longest first by the duration each took last time, and fails when any process fails. `pnpm run test:integration` SHALL run every `*.test.mts` under `tests/integrations/`. `pnpm test` SHALL run both and SHALL fail when either fails. `test:tools` SHALL run the tests of the shipped tools (unit tests under `src/` and `tests/support/`, integration areas `hook-runtime`, `verify-gate`, `hooked-rules` and `build`) using only Node built-ins. None of them SHALL build. All tests SHALL use `node:test` and run on Node without a build step. A test SHALL fail when a test glob in these scripts matches no file.

#### Scenario: The unit suite is fast
- **WHEN** `pnpm run test:unit` runs a second time on a six-core developer machine
- **THEN** it finishes in under 3 seconds and no test starts an outside program

#### Scenario: Both suites
- **WHEN** an integration test fails and every unit test passes
- **THEN** `pnpm test` exits non-zero

#### Scenario: A glob that matches nothing
- **WHEN** a test glob in `package.json` names a folder with no `*.test.mts`
- **THEN** `tests/integrations/build/suites.test.mts` fails and names the glob

#### Scenario: Tool tests without an install
- **WHEN** `node --run test:tools` runs in a checkout with no `node_modules`
- **THEN** every test passes
