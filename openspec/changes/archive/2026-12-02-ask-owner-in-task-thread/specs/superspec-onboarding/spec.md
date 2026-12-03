## MODIFIED Requirements

### Requirement: Decision policy file from the template

When `openspec/decision-policy.md` does not exist, onboard SHALL create it as a copy of the skill's
`references/decision-policy.md`. The template SHALL hold the rows of the RFC's policy template, including a
default "no row fits: ask" row and the row for procedural framework questions whose every option completes the
change, and SHALL NOT restate a step the schema holds. An existing policy file SHALL be kept. The template
SHALL say that a specific row wins over "An open design choice", and SHALL make a dependency that does the same
kind of work as a dependency already in `package.json` an ask, even when only the agent's own design names it.
The template SHALL also hold rows that apply only in a conductor run (a worktree with the run mark): no size
stop, an Ask goes to the task's T3 thread with `blocked` and a freed slot, a criterion that needs a real device
or account parks the task after trying the home devices, and no timeout counts as consent.

#### Scenario: Fresh repository
- **WHEN** onboard passes its checks in a repository with no policy file
- **THEN** `openspec/decision-policy.md` equals the skill's template

#### Scenario: A dependency that duplicates one in use
- **WHEN** a change needs a color library while `picocolors` is already in `package.json`
- **THEN** the policy says to ask before adding it, even though the change's own design names the library

#### Scenario: Conductor rows
- **WHEN** onboard writes the policy into an empty repository
- **THEN** the file holds the four rows starting "In a conductor run", every earlier row unchanged, and "No row fits" as the last row
