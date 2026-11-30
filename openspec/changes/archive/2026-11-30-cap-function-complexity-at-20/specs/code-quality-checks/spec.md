## REMOVED Requirements

### Requirement: Function complexity and length limits

**Reason**: It allows a per-file baseline at any height and describes the tree in which the rules were first enabled.

**Migration**: Replaced by "Function limits with a bounded baseline".

## ADDED Requirements

### Requirement: Function limits with a bounded baseline
`biome.json` SHALL enable `noExcessiveCognitiveComplexity` at 15 and `noExcessiveLinesPerFunction` at 80, both as errors, for every file the lint covers. Only the complexity limit MAY be overridden, per file, at that file's worst score and at most 20. An override SHALL NOT be added or raised, and the source SHALL NOT contain a `biome-ignore` comment for either rule.

#### Scenario: A new function over the complexity limit
- **WHEN** a function with a cognitive complexity of 16 is added to a file that has no override
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveCognitiveComplexity`, the file and the line

#### Scenario: No file allows more than 20
- **WHEN** a function with a cognitive complexity of 21 is added to any file the lint covers
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveCognitiveComplexity`

#### Scenario: A new function over the length limit
- **WHEN** a function of 81 lines is added to any file the lint covers
- **THEN** `pnpm run lint` exits non-zero and names `noExcessiveLinesPerFunction`

#### Scenario: An override covers one file at its worst score
- **WHEN** the entries under `overrides` in `biome.json` that set either rule are listed
- **THEN** each sets only the complexity rule, names exactly one file, has a value from 16 to 20, and lowering that value by one makes `pnpm run lint` fail on that file

#### Scenario: The set of overridden files only shrinks
- **WHEN** a change adds an entry under `overrides` for either rule that `biome.json` did not have before it
- **THEN** the change does not meet this requirement, even if the value is at most 20

#### Scenario: A violation fails at the edit
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` and `VERIFY_FILE` set to a file with a function over a limit
- **THEN** it exits 1, because the rules are errors and not warnings
