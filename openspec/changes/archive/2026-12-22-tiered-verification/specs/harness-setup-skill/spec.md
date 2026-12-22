## ADDED Requirements

### Requirement: Tiered verification onboarding
The verify-gate setup reference SHALL teach opt-in `gates`, the executable `./verify` wrapper forwarding arguments and status to `node .agents/harness/verify-gate/cli.mjs run`, explicit fast checks at logical steps, cumulative task-end before draft or regular PR creation, and preservation of existing single-command installs. It SHALL guide agents to measure cold, incremental and unchanged runs against 5–10 second and 2–3 minute budgets and keep exhaustive checks in CI.

#### Scenario: Existing verify path
- **WHEN** a repository already has a `verify` path
- **THEN** preserve it, reuse it only if it forwards both levels and exit status correctly, otherwise document the installed Node CLI in agent instructions

#### Scenario: Related tests
- **WHEN** onboarding a test suite
- **THEN** instructions prefer native related-test selection or a repository-owned reverse graph seeded by pending paths, rerun shared tests for new inputs, and broaden for missing or unreadable lists, unknown dependencies, deletions and shared settings

#### Scenario: Pre-PR enforcement
- **WHEN** configuring PR creation
- **THEN** instructions require the local task-end proof on supported commands, explicit checks for uncovered API paths, explicit push and confirmation of source SHA and target including forks

#### Scenario: Tiered repository with hooked rules
- **WHEN** the setup example is installed
- **THEN** the repo-local rule denies direct `gh pr create` including drafts after fast-only verification and allows it after clean task-end; legacy installs receive no rule

#### Scenario: Slow broad checks
- **WHEN** measuring a reset with the pending variable absent
- **THEN** document task-end recovery, a shell timeout above its budget plus cleanup, and moving expensive checks out of the fast level
