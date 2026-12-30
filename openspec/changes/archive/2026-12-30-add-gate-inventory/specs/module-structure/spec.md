## MODIFIED Requirements

### Requirement: The repo group stays at the top level
The repository's own machinery SHALL stay outside `modules/` as the repo group, which is not a module: `openspec/`, `.agents/`, `scripts/`, `contracts/`, `tests/support/` for helpers that tests of more than one module use, `tests/unit/` and `tests/integrations/` for cross-module tests and for the `scripts`, `build` and `bench` suites. A test belongs to module M when everything it imports or loads is M's own code, a file another module lists in `offers.api` that M uses, top-level `tests/support/`, or the built assets of M or of a module M uses; it is a cross-module test otherwise, for example when it imports private code of another module or exercises a module M does not use. `modules/repo.json` SHALL list the specs the repo group owns. Repo-group code MAY import any module's code, private code included. No module SHALL import from `scripts/`; any module's tests MAY import from top-level `tests/support/`.

#### Scenario: A cross-module test stays at the top level
- **WHEN** a test file imports private code of two modules, such as the harness contract test that reads `verify-gate` and `hook-runtime` code
- **THEN** it sits under top-level `tests/unit/` or `tests/integrations/`, not in either module

#### Scenario: The repo group's specs
- **WHEN** `modules/repo.json` is read
- **THEN** it lists `code-quality-checks`, `harness-source-build`, `node-package-management`, `node-test-suites`, `repo-script-tooling`, `skill-distribution-catalogs`, `skill-release-pipeline`, `commit-message-convention`, `board-ready-sync`, `unattended-run-setup`, `superspec-ship-proof`, `superspec-migration-proof`, `module-structure`, `module-boundary-checks`, `harness-release-pin`, `board-task-contract` and `gate-inventory`
