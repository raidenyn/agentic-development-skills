## ADDED Requirements

### Requirement: Isolation file selection
A change to `tests/support/isolate-home.mts`, which every test loads, SHALL select every unit test and every integration test.

#### Scenario: The isolation file changes
- **WHEN** the changed list contains `tests/support/isolate-home.mts`
- **THEN** the plan runs every unit test and, in full mode, every integration test
