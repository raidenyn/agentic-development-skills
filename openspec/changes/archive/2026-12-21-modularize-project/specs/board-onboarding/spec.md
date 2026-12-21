## MODIFIED Requirements

### Requirement: Skill and procedure exist
The repository SHALL contain a skill `project-conductor` at `modules/execution/skills/project-conductor/`. It MUST have:
- a `SKILL.md` whose procedure "Onboard a board" takes a GitHub Project board URL and runs in any thread, whatever its project and first message;
- a marketplace entry with source `./modules/execution/skills/project-conductor`;
- a row in the README's Skills table;
- a reference file `references/onboarding-github.md` holding the `gh` commands the procedure uses.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass with `project-conductor` present

#### Scenario: Any thread
- **WHEN** the owner gives a board URL to the skill in a thread that has already done other work
- **THEN** the procedure runs there, and the thread is neither renamed nor bound to a scheduled task

