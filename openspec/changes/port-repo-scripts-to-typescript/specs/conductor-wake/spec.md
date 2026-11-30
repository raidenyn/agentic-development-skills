## MODIFIED Requirements

### Requirement: Wake procedure exists
The skill `project-conductor` SHALL hold a procedure "Run one wake" with one section per step, in this order: Repair, Settle, Advance, Start.
- The commands MUST be in `skills/project-conductor/references/run-github.md`.
- The skill's description MUST name the wake triggers: the webhook, the timer, a phase report and a manual wake.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass, and `SKILL.md` has the sections Repair, Settle, Advance and Start in that order
