## ADDED Requirements

### Requirement: Conductor rows in the decision policy
The `project-conductor` skill SHALL ship `references/decision-policy-rows.md` with the preamble sentence that says what a conductor run is and the nine rows that apply only in one. They SHALL be the rows of the `superspec-setup` template before this change, word for word, except the row on an owner point and the row on an unasked publish, which are reworded. In short, they say:

- no size stop;
- an Ask goes to the task's T3 thread, where the owner answers, and is recorded in the change's brainstorm file, with no copy on the issue and no label;
- the task's Start section or a gate in the plan asks in the task's T3 thread;
- a criterion that needs a real device or account is asked about after trying the home devices;
- no timeout counts as consent;
- a required check that still fails after 5 fix attempts for the same root cause, counted across pushes for the run, is an Ask;
- an owner point that the "Unattended mode" section of the skill an item runs names is acted on as that section says;
- an unasked publish whose dry run shows anything other than creations, the replacement's own changes, a run line added to an open item and, in a restarted attempt, the earlier attempts' own work is an Ask;
- a breakdown that needs the owner (a blocking question, the overrun choice, a finding for a follow-up RFC, a repository that does not say how a task is started, neither a tasks folder nor a tracker, an independent review that cannot run or ends with a finding open, or an untrusted restored item) is an Ask whose question and answer go to the run's question record.

For each repository of the board, onboarding SHALL compare `openspec/decision-policy.md` on the default branch with the preamble and each row as a whole. Missing ones, and the two rows that held an earlier wording this skill shipped, SHALL be shown and, after the owner agrees to the plan, added or replaced by one pull request to that repository, the rows before "No row fits". A row that differs in any other way is the owner's: it SHALL be reported and not changed. A repository without the file SHALL be reported as not set up for Superspec. No row SHALL move from Ask to Decide.

#### Scenario: Repository set up without a board
- **WHEN** onboarding surveys a repository whose policy holds no conductor row
- **THEN** the plan shows the preamble and the nine rows as an addition by pull request, and nothing is written before the owner agrees

#### Scenario: Earlier wording
- **WHEN** a policy holds the nine rows with the wording the `superspec-setup` template had before this change
- **THEN** the plan shows two rows to reword and nothing else

#### Scenario: Owner's own wording
- **WHEN** a policy's bounded-fixing row says 3 attempts instead of 5
- **THEN** the report names the row, and it is not changed

#### Scenario: Nothing to do
- **WHEN** the policy holds the preamble and all nine rows as shipped
- **THEN** no pull request is planned

#### Scenario: No policy file
- **WHEN** a repository has no `openspec/decision-policy.md`
- **THEN** the report says that it is not set up for Superspec, and the file is not created

### Requirement: Items that name no skill
The survey SHALL list every open planning item, outline and plan item of the board whose body has no run line, with the line to add (`board-task-contract`, "Lines of a board item"). It SHALL say that publishing the plan again adds the lines and that the conductor holds such an item until then. Onboarding SHALL NOT write a run line, because it does not know the skill.

#### Scenario: Board published before the contract
- **WHEN** the board has an open outline and an open plan item without a run line
- **THEN** the report lists both with the form of the line, and neither body is changed

## MODIFIED Requirements

### Requirement: Repositories of the board
For each repository with an open issue on the board, the procedure SHALL check five things:
- one T3 project whose `repositoryIdentity.canonicalKey` equals `github.com/<repo>`, compared without regard to case;
- the agent's push permission;
- the keys;
- the approval rule;
- the conductor's rows in its decision policy (Requirement: Conductor rows in the decision policy).

A repository with no T3 project, or with several, MUST be reported as an owner step, naming the project ids when there are several.

#### Scenario: Repository without a T3 project
- **WHEN** a board issue belongs to a repository that no T3 project has
- **THEN** the report names the repository and the owner's step to add its project
