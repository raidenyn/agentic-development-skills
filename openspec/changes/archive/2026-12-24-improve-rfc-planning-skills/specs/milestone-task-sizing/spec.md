## MODIFIED Requirements

### Requirement: Size by behavior and verification
A task SHALL be a logically complete part of the milestone that can be tested as a whole inside its own pull request: a capability that can be used end to end, together with the contract, migration, refactoring and tests it needs. The `milestone-breakdown` skill SHALL start from the milestone as one task and split only at a seam where each side is complete and testable on its own and the split has a named reason: an order that unblocks other work, parallel work in separate areas, or a risky step that must be verified or rolled back alone. It MUST NOT cap the number of acceptance criteria, the number of behaviors in a task or the number of tasks in a milestone, and its default Settings table MUST NOT contain a "Task size, acceptance criteria" or a "Tasks per milestone" row. A task count far over the RFC's estimate (the "Milestone size overrun" setting) stays a question for the person about the milestone, and MUST NOT be answered by merging or splitting tasks. Work that only enables another task SHALL be part of the first task that uses it, unless several tasks that run in parallel consume it or it must be verified or rolled back alone.

#### Scenario: Two behaviors in one task
- **WHEN** a draft task delivers two behaviors of one capability that are tested through the same flow, and neither blocks other work
- **THEN** the breakdown keeps them in one task, whatever its estimated size

#### Scenario: Too many criteria
- **WHEN** a draft task has 8 acceptance criteria that all prove one capability
- **THEN** the breakdown does not split it for the number of criteria

#### Scenario: A milestone that needs no split
- **WHEN** a milestone's outcome is one capability, with no step that must be verified alone and no work that could run in parallel
- **THEN** the breakdown writes it as one task

#### Scenario: A split with a reason
- **WHEN** a milestone holds a migration of live data and a feature that uses the migrated data
- **THEN** the breakdown writes the migration as its own task, and the plan names the reason for the split

#### Scenario: Enabling work
- **WHEN** a contract is produced for one consuming task only
- **THEN** the contract is part of that task and no separate task is written for it

### Requirement: Scope stops replace the size stop
The task template's "If it does not fit" section SHALL stop the work when:
- an agreed decision of the RFC, the milestone's outcome or what a contract's consumers rely on would have to change;
- the work needs scope the RFC does not give the milestone;
- the criteria cannot be proved inside the pull request.

It MUST NOT stop on the amount of work alone, unless the repository sets the size settings. It MUST NOT stop for an extension or adjustment of detail that keeps the RFC's direction: the implementer makes it and the pull request reports it.

#### Scenario: Work grows but stays in scope
- **WHEN** an implementer of a task finds the change needs twice the estimated lines, no decision, outcome or criterion is affected, and the repository sets no size settings
- **THEN** the implementer continues without stopping

#### Scenario: A contract needs one more field
- **WHEN** an implementer finds that a contract sketched in the RFC needs an extra field, and every consumer still gets what the RFC says it relies on
- **THEN** the implementer adds the field, reports it in the pull request and does not stop

### Requirement: Stacking only on request
The skills SHALL NOT ask the person whether to stack pull requests, and MUST NOT keep a setting or a recorded answer for it: no "Stacked pull requests" setting in `milestone-breakdown`, no plan header line for it, and no stacking question or answer line in `rfc-breakdown` or its planning item template. Stacked pull requests MUST remain allowed when the person asks for them, with the existing rules for naming the task a stacked task sits on.

#### Scenario: No stacking prompt
- **WHEN** a behavior is large but cannot be split into parts that can each be verified alone
- **THEN** the breakdown keeps it as one task and does not ask about stacking

#### Scenario: RFC breakdown asks nothing about stacking
- **WHEN** `rfc-breakdown` collects the questions to ask once, together, before writing the milestone items
- **THEN** the list has no question about stacked pull requests, and the planning item template has no "Stacked pull requests" line

#### Scenario: Person asks for a stack
- **WHEN** the person asks to stack two tasks of the milestone
- **THEN** the second task names the first under "Depends on" as stacked, and the dependency check accepts it
