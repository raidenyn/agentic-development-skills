## MODIFIED Requirements

### Requirement: One command runs every Node check
`pnpm run check` SHALL run, in order, the build check, the type check, lint, the tests and the harness event contract check (`node scripts/harness-contract.mts check`), and SHALL stop at the first failure. `pnpm test` SHALL NOT build.

#### Scenario: Stale build output
- **WHEN** a file under `src/` was edited and the build was not run
- **THEN** `pnpm run check` fails at the build check, before the tests

#### Scenario: Everything is clean
- **WHEN** the tree is freshly built and has no findings
- **THEN** `pnpm run check` exits 0

#### Scenario: Unacknowledged contract change
- **WHEN** a fingerprinted contract file (the contract, an example body, a contract test, the guard, or a fixture those tests read) changed and was not acknowledged
- **THEN** `pnpm run check` fails at the contract check, after the tests
