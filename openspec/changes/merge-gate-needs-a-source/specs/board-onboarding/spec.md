## MODIFIED Requirements

### Requirement: Conductor rows in the decision policy
The `project-conductor` skill SHALL ship `references/decision-policy-rows.md` with the preamble sentence that says what a conductor run is and the ten rows that apply only in one. Nine SHALL be the rows the `superspec-setup` template once held, word for word, except the row on an owner point and the row on an unasked publish, which are reworded. The tenth is the row on a merge that would wait for the owner. In short, they say:

- no size stop;
- an Ask goes to the task's T3 thread, where the owner answers, and is recorded in the change's brainstorm file, with no copy on the issue and no label;
- the task's Start section or a gate in the plan asks in the task's T3 thread;
- a merge waits for the owner only when the task's text, the owner's own message, the base branch or a written rule of the repository requires it; the change's planning files and another task's precedent are no source;
- a criterion that needs a real device or account is asked about after trying the home devices;
- no timeout counts as consent;
- a required check that still fails after 5 fix attempts for the same root cause, counted across pushes for the run, is an Ask;
- an owner point that the "Unattended mode" section of the skill an item runs names is acted on as that section says;
- an unasked publish whose dry run shows anything other than creations, the replacement's own changes, a run line added to an open item and, in a restarted attempt, the earlier attempts' own work is an Ask;
- a breakdown that needs the owner (a blocking question, the overrun choice, a finding for a follow-up RFC, a repository that does not say how a task is started, neither a tasks folder nor a tracker, an independent review that cannot run or ends with a finding open, or an untrusted restored item) is an Ask whose question and answer go to the run's question record.

For each repository of the board, onboarding SHALL compare `openspec/decision-policy.md` on the default branch with the preamble and each row as a whole. Missing ones, and the two rows that held an earlier wording this skill shipped, SHALL be shown and, after the owner agrees to the plan, added or replaced by one pull request to that repository, the rows before "No row fits". A row that differs in any other way is the owner's: it SHALL be reported and not changed. A repository without the file SHALL be reported as not set up for Superspec. No row SHALL move from Ask to Decide.

#### Scenario: Repository set up without a board
- **WHEN** onboarding surveys a repository whose policy holds no conductor row
- **THEN** the plan shows the preamble and the ten rows as an addition by pull request, and nothing is written before the owner agrees

#### Scenario: Earlier wording
- **WHEN** a policy holds the ten rows, two of them in an earlier wording this skill shipped
- **THEN** the plan shows two rows to reword and nothing else

#### Scenario: Row shipped later
- **WHEN** a policy holds the preamble and every shipped row except the one on a merge that would wait for the owner
- **THEN** the plan shows that one row as an addition and nothing else

#### Scenario: Owner's own wording
- **WHEN** a policy's bounded-fixing row says 3 attempts instead of 5
- **THEN** the report names the row, and it is not changed

#### Scenario: Nothing to do
- **WHEN** the policy holds the preamble and all ten rows as shipped
- **THEN** no pull request is planned

#### Scenario: No policy file
- **WHEN** a repository has no `openspec/decision-policy.md`
- **THEN** the report says that it is not set up for Superspec, and the file is not created
