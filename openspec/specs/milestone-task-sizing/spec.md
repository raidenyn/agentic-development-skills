# milestone-task-sizing Specification

## Purpose

How the `milestone-breakdown` skill sizes a task, and so its pull request. A task is a logically complete part of the milestone that can be tested as a whole inside its own pull request; a milestone starts as one task and is split only for a reason. A task has no line or file limit by default. A repository may set its own limit in its Settings table, and then the overrun stop and the size exception apply. The skills never ask whether to stack pull requests; a stack happens only when the person asks for one.

## Requirements

### Requirement: No line or file limit by default
The `milestone-breakdown` skill SHALL NOT limit a task by changed lines or changed files unless the repository's design Settings table sets "Task size, lines of code" or "Task size, files". Its default Settings table MUST NOT contain those rows or a "Task overrun" row.

#### Scenario: Large single-behavior task
- **WHEN** a milestone has one behavior estimated at 4,000 changed lines and 60 files, with 4 acceptance criteria, and the repository sets no size settings
- **THEN** the breakdown writes it as one task, with no size exception and no question about splitting or stacking

### Requirement: A repository-set limit restores the old size rules
When the repository's Settings table sets "Task size, lines of code" or "Task size, files", the skill SHALL size tasks against those values. Each task's "If it does not fit" section MUST also stop at the "Task overrun" value: the repository's own, or about 1.5 times the estimate.

#### Scenario: Repository sets its own limit
- **WHEN** `openspec/design/README.md` has a Settings table with "Task size, lines of code" set to 1,000 and no "Task overrun" row
- **THEN** the breakdown sizes tasks against 1,000 lines, and each task's "If it does not fit" section also stops at about 1.5 times the task's estimate

#### Scenario: Repository sets its own overrun
- **WHEN** the repository sets "Task size, lines of code" and "Task overrun" to 2 times
- **THEN** each task's "If it does not fit" section stops at about 2 times its estimate

### Requirement: Size exception under a repository-set limit
When the repository sets a size limit and a behavior cannot be split below it into parts that can each be verified alone, the skill SHALL write one task that states the size exception. It MUST NOT ask whether to stack pull requests.

#### Scenario: Over a repository-set limit
- **WHEN** the repository sets "Task size, lines of code" to 1,000, and one behavior estimated at 2,000 lines cannot be split into parts that can each be verified alone
- **THEN** the breakdown writes one task that states the size exception, without asking about stacking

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

### Requirement: Size is informational
When the repository sets no size settings, each task SHALL record a rough estimate of changed lines and files for the reviewer. The estimate MUST NOT be bucketed into S, M or L, and MUST NOT require a split or a stated exception.

#### Scenario: Task description
- **WHEN** the breakdown writes a task, and the repository sets no size settings
- **THEN** the task's Size line and its row in the plan table read like "about 2,500 lines, 40 files", and the plan's checks have no size line to answer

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

### Requirement: Report the actual size
The task template's "The pull request reports" list SHALL include the actual size against the estimate when they differ a lot.

#### Scenario: Size doubled
- **WHEN** a task estimated at 1,500 lines lands at 3,000 lines
- **THEN** its pull request reports both numbers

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
