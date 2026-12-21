## MODIFIED Requirements

### Requirement: Skill fixes proved by the run
Every fix to the `superspec-setup` skill in this change SHALL be listed in `run/findings.md` with the evidence from the run that proved it, and the final migration commit SHALL be made after the last fix, with the fixed skill.

#### Scenario: Fix precedes the migration commit
- **WHEN** a reader lists the branch's commits
- **THEN** each fix commit named in `run/findings.md` comes before the migration commit

