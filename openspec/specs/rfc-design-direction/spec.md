# rfc-design-direction Specification

## Purpose

What a feature RFC fixes and what it leaves to the work: the direction and the high-level design are agreed, detail such as the exact shape of a contract or the form of a gate is settled where the code is, a follow-up RFC is for a change of direction only, and an unknown is resolved by a spike before the design and the tasks are written.

## Requirements

### Requirement: An RFC fixes direction
The `feature-rfc` skill SHALL tell the author to fix direction and leave detail open: the problem, the approach, the boundaries, each milestone's outcome, the hard-to-reverse choices, and for each shared contract what it is for, who produces and consumes it and what its consumers rely on. A shape shown for a contract SHALL be marked as an illustration. The skill and its template MUST NOT give a contract a stability level such as frozen or provisional, and MUST NOT write a condition or a check as a gate on a milestone unless the person states it as a hard requirement.

#### Scenario: Shared event
- **WHEN** two milestones share an event
- **THEN** the RFC names the event, its producer and consumers and what the consumers rely on, shows at most an illustrative shape, and leaves the exact fields to the milestone that produces it

#### Scenario: Unverified assumption
- **WHEN** the author would add "milestone B must not start until X is confirmed" on their own
- **THEN** the RFC records X as a risk or an open question, and no start condition is written unless the person asks for one

### Requirement: Detail changes without a follow-up RFC
The planning skills SHALL allow implementation and breakdown to extend or adjust what an accepted RFC shows, without a follow-up RFC, while the direction holds: adding to or reshaping a contract while its consumers still get what they rely on, choosing differently where the RFC only illustrated, moving detail between milestones while every milestone's outcome holds, and adding an order between milestones that changes no outcome. Each such change SHALL be recorded where it is made: the milestone's plan, the pull request, or a decision record when it will outlive the change. A follow-up RFC SHALL be required only for a change of direction: an agreed decision reversed, a goal or a milestone's outcome changed, added or dropped, a boundary moved, a hard-to-reverse step done differently, or a contract that no longer gives its consumers what they rely on. A decision record MAY adjust detail of the RFC and MUST NOT reverse a decision of it.

#### Scenario: Extra error case
- **WHEN** a breakdown finds that a contract needs an error case the RFC does not show
- **THEN** the plan records it under what differs from the RFC, the tasks are written with it, and no follow-up RFC is proposed

#### Scenario: Milestone outcome cannot be met
- **WHEN** a breakdown finds that the milestone's outcome cannot be delivered as the RFC states it
- **THEN** the skill stops that part and proposes a follow-up RFC

#### Scenario: RFC accepted with stability levels
- **WHEN** a breakdown reads an RFC that marks a contract "frozen"
- **THEN** it reads the mark as "consumers rely on this" and applies the same rule

### Requirement: Unknowns are spiked before the design and the tasks
`feature-rfc` SHALL resolve every unknown that a decision rests on before the direction is proposed, by a spike run in place: in the session, or in a separate session started at once. `milestone-breakdown` SHALL answer a question that only an experiment can answer during the breakdown, before the tasks that depend on it are written. Neither skill SHALL turn an unknown into a spike task, an open question for a milestone or the purpose of the first milestone by default. When a spike would exceed the standalone spike budget, the skill MUST stop and work out with the person what to do, and a spike task is written only when the person chooses it. An open question MAY remain only for what cannot be known before the feature exists, and it says why no spike could answer it.

#### Scenario: Library fit
- **WHEN** a decision of an RFC draft depends on whether a library handles the repository's case
- **THEN** the skill tests it before the direction check and cites the findings from the decision

#### Scenario: Huge spike
- **WHEN** answering an unknown would need a prototype across several modules
- **THEN** the skill stops and gives the person the options: a narrower question, a design that does not depend on the answer, cutting that part, running the experiment as its own work first, or carrying a named risk

#### Scenario: Experiment during a breakdown
- **WHEN** the task list of a milestone depends on a question that a short experiment answers
- **THEN** the breakdown runs the experiment, records the findings in the plan and writes the tasks on them, with no spike task

### Requirement: Tasks leave the accepted RFC unchanged
The planning skills SHALL write no task that edits an accepted RFC, also when an older RFC still has an "Amendments" section. A measured result, a checked assumption or a clarification SHALL be reported in the task's pull request, and SHALL get a decision record beside the RFC when it will outlive the change. A task whose merge must wait for the person's approval SHALL say so in an acceptance criterion that names what is approved, and only when the person asked for that approval.

#### Scenario: Older RFC with an Amendments section
- **WHEN** a breakdown writes a task that measures something an RFC with an "Amendments" section left open
- **THEN** the task has the result reported in its pull request, or written as a decision record, and no criterion asks for an entry in the RFC

#### Scenario: No approval asked for
- **WHEN** the person asked for no approval of a task's result
- **THEN** the task names none, and its pull request merges by the repository's own rules
