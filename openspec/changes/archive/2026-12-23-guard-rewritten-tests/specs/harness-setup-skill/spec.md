## ADDED Requirements

### Requirement: Guarded test files onboarding
The verify-gate setup reference SHALL tell how to choose `verify-gate.testFiles`: compare the built-in globs with where the repository keeps its tests and test configs, set a list when they do not fit, and add the files behind a verify command that goes through a wrapper, a nested package or another task runner. Its Update section SHALL say that an update turns the guard on and that an empty list turns it off.

#### Scenario: Onboarding a repository with its own test layout
- **WHEN** an agent sets up the gate in a repository that keeps its tests outside the built-in globs
- **THEN** the reference has it set `testFiles` to the repository's test locations

#### Scenario: Updating an existing install
- **WHEN** an agent updates the gate from a version without the guard
- **THEN** the reference tells it that a pass after a rewritten test no longer counts until it is accepted, and names the opt-out
