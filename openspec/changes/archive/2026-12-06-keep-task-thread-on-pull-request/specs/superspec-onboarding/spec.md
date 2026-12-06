## MODIFIED Requirements

### Requirement: Decision policy file from the template: conductor run rows

The template SHALL also hold rows that apply only in a conductor run (a worktree with the run mark): no size stop, an
Ask goes to the task's T3 thread with `blocked` and a freed slot, the task's Start section or a gate in the plan asks
in the task's T3 thread, a criterion that needs a real device or account parks the task after trying the home
devices, no timeout counts as consent, and a required check that still fails after 5 fix attempts for the same root
cause, counted across pushes for the run, is an Ask (bounded fixing). This repository's `openspec/decision-policy.md`
SHALL hold the same rows.

#### Scenario: Conductor rows
- **WHEN** onboard writes the policy into an empty repository
- **THEN** the file holds the six rows starting "In a conductor run", the bounded-fixing row among them, every earlier row unchanged, and "No row fits" as the last row

#### Scenario: Repository copy matches the template
- **WHEN** the template's table and `openspec/decision-policy.md`'s table are compared
- **THEN** they hold the same rows in the same order
