## MODIFIED Requirements

### Requirement: Test commands: tool tests and globs
`test:tools` SHALL run the tests of the shipped tools (unit tests under `src/` and `tests/support/`, integration areas `hook-runtime`, `verify-gate`, `hooked-rules`, `instruction-files`, `commits` and `build`) using only Node built-ins. None of them SHALL build. All tests SHALL use `node:test` and run on Node without a build step. A test SHALL fail when a test glob in these scripts matches no file.

#### Scenario: A glob that matches nothing
- **WHEN** a test glob in `package.json` names a folder with no `*.test.mts`
- **THEN** `tests/integrations/build/suites.test.mts` fails and names the glob

#### Scenario: Tool tests without an install
- **WHEN** `node --run test:tools` runs in a checkout with no `node_modules`
- **THEN** every test passes
