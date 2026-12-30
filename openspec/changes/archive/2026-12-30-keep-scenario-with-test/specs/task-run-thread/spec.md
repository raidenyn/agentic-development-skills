## ADDED Requirements

### Requirement: Scenarios of changed tests
In the implement phase, before the pull request is opened and before each push that changes a test, the thread SHALL list the scenarios whose test changed while they did not, with `node .agents/harness/superspec-guards/cli.mjs scenarios` where it is installed, else by looking up the scenario each changed test names. For each one it SHALL update the scenario in the same commit, or list under "Decided without you" why the scenario still holds, or ask the owner when the test may be the wrong one.

#### Scenario: Changed test before the pull request
- **WHEN** the command lists a scenario before the pull request is opened
- **THEN** the pull request carries the scenario's update, or its body says why the scenario still holds

#### Scenario: Tool without the command
- **WHEN** the repository has no `superspec-guards`, or its copy has no `scenarios` command
- **THEN** the thread looks up the scenarios of the changed tests itself and settles them the same way
