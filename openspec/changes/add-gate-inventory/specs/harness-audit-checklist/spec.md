## ADDED Requirements

### Requirement: Gates proven on bad input item
The checklist SHALL have an item `C17. Gates proven on bad input` in section C, after C16 and before D1. Its `What` SHALL be that for every gate it is written down what it compares, whether it blocks and when it looks, and that a test exists in which known-bad input makes it fail. It SHALL apply to any repository whose gates decide whether agent work is accepted, at priority P1. It SHALL name no concrete tool.

#### Scenario: Walk order
- **WHEN** the Procedure's instruction to walk every item from A1 to I7 is followed
- **THEN** C17 is visited after C16 and before D1

#### Scenario: IDs unchanged
- **WHEN** the item headings before and after this change are compared
- **THEN** every earlier ID, title and base priority is present and unchanged

### Requirement: Gates proven on bad input item: detection and steps
Its `Detect` SHALL have the auditor list the gates (agent hooks, the verify command, CI jobs, release checks, commit hooks), fill in the table of `references/gate-inventory.md` and look for each gate's test by reading, without running it. The item SHALL be `Present` when every blocking gate has such a test, `Partial` when some have one and `Missing` when none has. Its `Add` SHALL be one task with the missing tests, first for the gates that block a merge or a release, and a fix for each gate that can pass without looking.

#### Scenario: One gate without a test
- **WHEN** an audit finds three blocking gates and a test with bad input for two of them
- **THEN** C17 is `Partial`, the third gate is listed as unverified and not as passing, and the TODO names its missing test

#### Scenario: The audit stays read-only
- **WHEN** a gate's test is found
- **THEN** the auditor cites its file and name and does not run it

### Requirement: Gate inventory reference
The skill SHALL ship `references/gate-inventory.md`, linked from C17. It SHALL hold the table to fill in, with the columns gate, compares, effect, when, goes red in, and passes without seeing, and one example row. It SHALL list the ways a gate passes without looking: the list it compares against contains the checked artefact or is written by the agent under check; it confirms that a step ran and not what the step found; it selects nothing and exits 0; it falls back to a pass when its input is missing. It SHALL say to judge the path and the end state separately for each rule. It SHALL say what a negative control feeds a gate, with these examples: a weakened test, a specification scenario that was not updated, a skill without a licence, and a run that reaches the right end over a forbidden step.

#### Scenario: A gate that compares with its own output
- **WHEN** an audited report is checked against an allow-list built from the same report
- **THEN** the reference has the auditor flag the gate as one that can pass without looking

#### Scenario: No repository path
- **WHEN** the reference is searched for `modules/` and `scripts/`
- **THEN** no match is found

### Requirement: Wording of a green run
The report SHALL have a section `## Gate inventory`, and the Procedure SHALL say that a green run is reported as "form checked" and never as proof that the result is right. C13 SHALL say that a reviewer judges the meaning also when every gate is green.

#### Scenario: All gates pass
- **WHEN** the audited repository's last run passed every gate
- **THEN** the report says that the form was checked and names the gates that are unverified

### Requirement: Meaning audit is advisory guidance
`references/gate-inventory.md` SHALL describe a meaning audit as a step apart from the gates: a reader with a fresh context compares the result with its sources, has a budget of its own of about 1% of the run it audits, and blocks nothing; a finding is confirmed by a second look before anyone acts on it. The skill SHALL run no such audit by itself.

#### Scenario: A fault of meaning
- **WHEN** a scenario was not updated with the code and every gate is green
- **THEN** the reference names it as a fault for the meaning audit and not for a gate
