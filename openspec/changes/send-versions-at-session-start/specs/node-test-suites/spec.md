## ADDED Requirements

### Requirement: Isolated home folder
Every test run by the `package.json` test scripts or by the changed-file verify command SHALL have `HOME` set to a temporary folder and no `CLAUDE_CONFIG_DIR`, so no test writes the user's home or reads their telemetry settings. Package manager caches SHALL stay where they were.

#### Scenario: A developer with a receiver address
- **WHEN** the user's settings file holds an address and any of those test commands runs
- **THEN** no test sends to that address and the user's file is not read or written
