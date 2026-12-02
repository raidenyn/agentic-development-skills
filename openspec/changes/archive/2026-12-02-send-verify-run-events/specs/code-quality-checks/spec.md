## ADDED Requirements

### Requirement: The verify command reports its phases
When `VERIFY_PHASES_FILE` is set, `scripts/verify.mts` SHALL append one JSON line `{"phase", "ms", "ok"}` per check invocation it runs, with `cached` false or absent, and, for each phase in which the pass record skipped at least one check or file because it already passed on content that would not select it again, one line with `ms` 0, `ok` true and `cached` true. A check or file the trigger did not select SHALL NOT be reported. The phases SHALL be: `node scripts/skills.mts validate`, the install checks, the pointer check and the `pnpm run check` fallback → `other`; Biome → `lint`; the type check → `typecheck`; the build and the build check → `build`; unit and integration test runs → `test`. Without `VERIFY_PHASES_FILE` it SHALL write no phase file. The checks it starts SHALL NOT inherit `VERIFY_PHASES_FILE`. When the file cannot be written, its exit code and output SHALL be the same as without the variable.

#### Scenario: Executed, cached and unselected checks
- **WHEN** a turn end runs on content where the lint, the type check and one test file passed at the current snapshot, a second test file has no record and is in the changed list, and no `other` check (validate, install checks, pointers) is recorded or selected
- **THEN** the phase file has a `test` line without `cached` true, one `lint` and one `typecheck` line with `cached` true and `ms` 0, one `test` line with `cached` true, and no `other` line

#### Scenario: Unwritable phase file
- **WHEN** `VERIFY_PHASES_FILE` names a path inside a missing folder
- **THEN** the command's exit code and output equal those of a run without the variable

#### Scenario: Nested verify run
- **WHEN** a check started by the command runs `scripts/verify.mts` again
- **THEN** the outer phase file holds only the outer run's lines
