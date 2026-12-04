## ADDED Requirements

### Requirement: Decision policy file from the template: unavailable reviewer row

The template SHALL hold one row for a review round or the writable fix after the cap that fails, or a writable fix
that makes a stray write, while its reviewer is not on the session's own model, a child that cannot start counting as
failing. Its action SHALL be to follow the
schema's "Separate review" rule. The row SHALL come after the row for procedural framework questions and before the
first row starting "In a conductor run".

#### Scenario: Unavailable reviewer finds a row
- **WHEN** a policy reader looks up a review round whose reviewer, not on the session's own model, exited non-zero
- **THEN** the template has a row for it whose action points to the schema's "Separate review" rule, and "No row fits" does not apply

#### Scenario: Every kind of failed round is covered
- **WHEN** a policy reader looks up a review round whose reviewer, not on the session's own model, gave no `Verdict:` line, or could not be started
- **THEN** the unavailable-reviewer row covers it as it covers a non-zero exit

#### Scenario: Writable fix is covered
- **WHEN** a policy reader looks up the writable fix after the cap, whose reviewer is not on the session's own model, and that exited non-zero or could not start
- **THEN** the unavailable-reviewer row covers it and points to the schema's "Separate review" rule

#### Scenario: A fix that fails for good is an Ask
- **WHEN** the writable fix fails for good after the fallback and the schema says to stop as on a stray write
- **THEN** the unavailable-reviewer row makes that stop an Ask under the policy, so in a conductor run the "a row's action is Ask" row applies

#### Scenario: A stray write is an Ask
- **WHEN** the writable fix, whose reviewer is not on the session's own model, exits 0 but makes a stray write and the schema stops
- **THEN** the unavailable-reviewer row covers it and makes that stop an Ask under the policy

#### Scenario: Row placement
- **WHEN** the template's table is read top to bottom
- **THEN** the unavailable-reviewer row comes right after the procedural-question row and before every "In a conductor run" row

### Requirement: Decision policy file from the template: unavailable reviewer row scope

The unavailable-reviewer row SHALL name as not covered a round or fix whose reviewer is already on the session's own
model and SHALL point to the schema's rule for that case. In both cases the row SHALL make every stop of that rule that
waits for the owner an Ask under the policy, the writable fix's "stop as on a stray write" included.
Naming that case and its source SHALL NOT count as restating a schema step; the row SHALL restate no retry count,
fallback model or listing format.

#### Scenario: Session's own model is left to the schema
- **WHEN** a policy reader looks up a failed round whose reviewer is already on the session's own model
- **THEN** the unavailable-reviewer row says it does not cover that case, points to the schema's rule, and makes the schema's stop there an Ask, so in a conductor run the "a row's action is Ask" row applies

## MODIFIED Requirements

### Requirement: Decision policy file from the template: conductor run rows

The template SHALL also hold rows that apply only in a conductor run (a worktree with the run mark): no size stop, an
Ask goes to the task's T3 thread with `blocked` and a freed slot, the task's Start section or a gate in the plan asks
in the task's T3 thread, a criterion that needs a real device or account parks the task after trying the home
devices, and no timeout counts as consent.

#### Scenario: Conductor rows
- **WHEN** onboard writes the policy into an empty repository
- **THEN** the file holds the five rows starting "In a conductor run", every earlier row unchanged, and "No row fits" as the last row
