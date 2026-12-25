# board-onboarding Specification

## Purpose
The "Onboard a board" procedure of the `project-conductor` skill prepares a GitHub Project board and the repositories of its issues for unattended task runs, and registers the board on the server's workflow. It creates the run fields, writes the settings block into the board readme, gives plan items their Phase, names the items that will start, checks each repository's T3 project and approval rule, proves the board with a smoke run before it is activated, and has the owner register each repository's webhook. A dry run writes nothing, a repeat run changes nothing, and every run ends with a report of what it created, changed, reused, left pending or could not do.

## Requirements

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

### Requirement: Survey before any write
Every run of the procedure SHALL first read the current state of every step without writing. It SHALL then show a plan that marks each step as create, change, reuse, or cannot do, and that names every step the owner makes: the secret file, the hooks, and a restart of the T3 server when the installed files differ.
- In dry-run form, the run MUST stop after the plan and write nothing. A dry run MAY run in any thread.

#### Scenario: Dry run against a repository where the agent is not an admin
- **WHEN** the procedure runs in dry-run form for a board whose items are in `raidenyn/line-mcp`
- **THEN** no field, readme, issue, installed file, store entry or webhook changes, and the report names the webhook registration for `raidenyn/line-mcp` as an owner step

#### Scenario: Hooks surveyed without a trace
- **WHEN** the survey of an active board reads the state of its hooks
- **THEN** it uses `cli.mjs status --board <url> --check-triggers --read-only`, and no store entry changes

### Requirement: Survey before any write: writes after agreement
- Otherwise, it MUST write only after the person agrees to the plan, unless the person said to proceed without asking. Also then, a list of items that will start on another board ("Items that will start") and a proposed skill ("Skills of the item runs") need their answer.

#### Scenario: Plan shown outside dry-run form
- **WHEN** a run that is not in dry-run form has shown its plan
- **THEN** it writes only after the person agrees to the plan, unless the person said to proceed without asking and no other board has items that will start

### Requirement: Run fields on the board
The procedure SHALL ensure the board has the fields "Run phase" (single select with options plan,
implement, closeout, care), "Attempt" (number) and "Run thread" (text). A field whose name matches exactly, case included, MUST be
reused; missing options of "Run phase" MUST be added while keeping every existing option and its id; a
field with a matching name and a different type MUST be reported and left unchanged.

#### Scenario: Fields already exist
- **WHEN** the board already has all three fields with all options
- **THEN** nothing is written and the three are reported as reused

### Requirement: Field names match exactly
A board field whose name differs from "Run phase", "Attempt" or "Run thread" only in case SHALL be
reported as an owner step, and no competing field MUST be created.

#### Scenario: Case-only collision
- **WHEN** the board has a field "Run Phase"
- **THEN** it is not reused, no "Run phase" is created, and the report names it as an owner step

### Requirement: Approval rule
The procedure SHALL report whether the default branch requires at least one approving review, as "yes",
"no" (with the owner's step to add it) or "unknown". "no" MUST be reported only when both the rulesets
for the branch and its classic protection were read and neither requires an approval; any unreadable
source makes the answer "unknown" unless the other source already says "yes".

#### Scenario: No approval rule
- **WHEN** the default branch has no rule requiring an approval
- **THEN** the report says so and names the owner's step

### Requirement: Report and repeatability
Every run SHALL end with a report listing:
- what it created;
- what it changed;
- what it reused;
- what is pending or could not be done, with the owner's exact steps;
- who conducts the board now: this server, or nobody while it is held, and then the step to repeat.

"Nothing changed" MUST be stated exactly when the run made no successful write. A run immediately after a completed run MUST write nothing. On an active board a difference SHALL be planned and written without a hold, and the smoke run SHALL NOT be repeated unless the owner asks. The report MUST list every repository whose webhook registration is still an owner step.

#### Scenario: Second run
- **WHEN** the procedure runs again for an active board with nothing changed
- **THEN** it writes nothing, starts no smoke run and states that nothing changed. It still lists every open owner step, the repositories whose webhook is an owner step, and the items that are held

#### Scenario: New repository on an active board
- **WHEN** the board got an item of a second repository since the last run
- **THEN** the plan shows that repository's policy rows and hook as the only changes, and `conductor` keeps naming this server

### Requirement: Settings block in the board readme
The procedure SHALL keep the board's settings in one fenced `text` block following the line `<!-- project-conductor -->` in the board readme. The block has these keys:
- `conductor`: `server:<environment id>`, or `held` while no conductor may act on the board;
- `boardThread`: the thread that gets the board's notices;
- `maxParallel` (default 2: how many open items may be "In progress" at the same time), `reviewRounds` (5), `reconcileMinutes` (30, from 1 to 1440: the minutes a timer tick waits after the board's last full pass before it conducts the board again, at least the timer's 10 minutes in effect; webhook and hand ticks always conduct it);
- `nudgeMinutes`, optional (default 30, from 1 to 1440: the minutes a thread that has something to do is left idle before the conductor sends it a message, in effect rounded up to the next tick that conducts the board);
- `model.plan`, `model.review` and `model.implement`, and optionally `model.switch` (the model of the short helper turns, `model.implement` without it), each written `<providerInstanceId>/<model id>#<effort>`;
- `skill.Planning`, `skill.Outline` and `skill.Close`, each optional: the skill that runs the items of that Phase (Requirement: Skills of the item runs).

Valid keys already in the block MUST be kept as written, `maxAttempts` of an earlier version included, which nothing reads. Onboarding SHALL add none of `maxAttempts`, `model.switch` and `nudgeMinutes` on its own.

#### Scenario: Existing values kept
- **WHEN** the block already holds `reconcileMinutes: 2` and no other key
- **THEN** onboarding keeps `reconcileMinutes: 2` and adds the missing keys

#### Scenario: Nudge delay kept
- **WHEN** the block already holds `nudgeMinutes: 15`
- **THEN** the onboarding parser reports no gap for it, and the line is kept as written

#### Scenario: Nudge delay not added
- **WHEN** onboarding writes a new block and the owner named no nudge delay
- **THEN** the block has no line `nudgeMinutes`

### Requirement: Settings block in the board readme: writing the block
Onboarding adds only the missing keys and sets `conductor`. A model changes only when the owner gives another one in the plan. Each model line of the planned block SHALL be resolved by `conductor-workflow`'s "Model resolution", `model.review` too unless it is absent or `none`, and a line that does not resolve SHALL be reported with the owner's step. It MUST write the block with `gh project edit --readme`, keeping the rest of the readme byte for byte, and read it back. A refused write MUST become an owner step showing the block. A line the owner chose is written also when it does not resolve. An implement model the owner did not confirm MUST be left out and reported. While `model.plan` or `model.implement` is missing or does not resolve, a held board stays held; on a board this server already conducts the gap is only reported and `conductor` stays as it is. A `model.review` or a `model.switch` that does not resolve is reported and prevents nothing. The procedure MUST NOT set `PROJECT_URL`, write `.agents/harness.json` or `repo-run-models.md`, or open a pull request.

#### Scenario: Readme with other text
- **WHEN** the board readme holds the marker `<!-- rfc: scratch-rfc -->` and a paragraph
- **THEN** after onboarding both are unchanged and the block follows the `<!-- project-conductor -->` line

#### Scenario: Switch model not confirmed
- **WHEN** the owner agrees to the plan and names no `model.switch`
- **THEN** the key is left out, no gap is reported for it, and the board can be activated

#### Scenario: Implement model not confirmed
- **WHEN** the owner agrees to the plan but confirms no `model.implement`
- **THEN** the key is left out, the report names it, and `conductor` stays `held`

#### Scenario: Mistyped review model
- **WHEN** `model.review` names an effort the model does not offer
- **THEN** the report names the line with the owner's step, and the activation is not prevented by it

#### Scenario: Active board without a switch model
- **WHEN** an active board's block has no `model.switch`
- **THEN** the report names no gap for it and `conductor` still names this server

### Requirement: Repositories of the board
For each repository with an open issue on the board, the procedure SHALL check four things:
- one T3 project whose `repositoryIdentity.canonicalKey` equals `github.com/<repo>`, compared without regard to case;
- the agent's push permission;
- the approval rule;
- the conductor's rows in its decision policy (Requirement: Conductor rows in the decision policy).

A repository with no T3 project, or with several, MUST be reported as an owner step, naming the project ids when there are several.

#### Scenario: Repository without a T3 project
- **WHEN** a board issue belongs to a repository that no T3 project has
- **THEN** the report names the repository and the owner's step to add its project

### Requirement: Webhook secret from the owner
The webhook secret SHALL be written by the owner, in their own terminal, with `cli.mjs secret` or `cli.mjs secret --stdin` (`conductor-tick`, "Webhook secret file"). When this server has no valid secret file, the procedure SHALL print that command and end its turn until the owner says it is done; it then checks that the file is valid without reading its value. It MUST NOT run the command, ask for the secret in a thread or a card, or generate, print or store it.

#### Scenario: No secret file
- **WHEN** onboarding reaches the secret on a server without the file
- **THEN** it prints the command for the owner's terminal and ends the turn, and the board is still held

#### Scenario: Onboarding the scratch board
- **WHEN** onboarding is complete on the scratch board, where the agent is an admin of the repository, and the owner ran the secret and the hook commands
- **THEN** the repository has one hook with this server's hook URL, and no scheduled task was made

#### Scenario: Secret file exists
- **WHEN** the server has a valid secret file from an earlier board
- **THEN** the step counts as reused and the owner is asked for nothing

### Requirement: Webhook secret from the owner: repeat run
A repeat run MUST ask for no secret and register no hook while the secret file is valid and the read-only trigger check finds every repository's hook right, confirmed by the owner, or recorded as an outstanding owner step. It SHALL repeat the outstanding owner steps from that check.

#### Scenario: Repeat run
- **WHEN** onboarding runs again on an active board whose one repository has a hook the owner confirmed
- **THEN** nothing is asked for, no hook is written, and the report lists the hook as confirmed by the owner and not verified

### Requirement: Skills confirmed at account level
The report SHALL ask the owner to confirm, for every provider instance that the settings block's models name, that `project-conductor` and `task-run` are installed at account level, and `openspec-ff-change` and `openspec-apply-change` at account level or in each repository's project skills. It MUST NOT write anything for this.

#### Scenario: Two providers in the models
- **WHEN** the models name `claudeAgent` and `opencode`
- **THEN** the report asks the owner to confirm the four skills for both providers, the two OpenSpec skills at account level or in the repository

### Requirement: Who conducts the board
Before any write, the procedure SHALL read who conducts the board from the `conductor` value of its settings block:
- no block, a block without a `conductor` key, or `held`: nobody; the run goes on;
- a repeated `conductor` key or a repeated marker: unknown; the run MUST stop with no write and name the gap;
- `server:<id>` with this server's environment id: this server; the run goes on as "Report and repeatability" says for an active board;
- `server:<id>` with another id: the run MUST stop with no write, naming that server and the owner's step;
- any other value: "Who conducts the board: thread of an earlier version".

It SHALL NOT search thread titles for a conductor.

#### Scenario: Board of another server
- **WHEN** the settings block reads `conductor: server:other`
- **THEN** nothing is written and the report names the server and the owner's step

#### Scenario: Conductor named twice
- **WHEN** the settings block holds `conductor` twice
- **THEN** nothing is written and the report names the repeated key

#### Scenario: Held by an earlier run
- **WHEN** an earlier onboarding stopped after it wrote `conductor: held`
- **THEN** the run goes on from the first step that is not done, and the smoke run counts as not done, since no record of it is kept

### Requirement: Who conducts the board: thread of an earlier version
A `conductor` value that is neither `held` nor `server:<id>` is the id of a conductor thread of an earlier version. The run MUST stop with no write and name that thread, unless all of these were read and hold:
- no open item of the board is assigned to the agent or has a "Run thread";
- no scheduled task is bound to that thread;
- that thread, when it exists, has no running and no queued turn.

When they hold, the plan SHALL show the value as a change. A read that fails MUST count as not holding.

#### Scenario: Earlier conductor still wakes
- **WHEN** the settings block names a thread and an enabled or disabled scheduled task is bound to it
- **THEN** nothing is written, and the report names the thread and the task

#### Scenario: Earlier conductor with a claim
- **WHEN** the settings block names a thread and one open item is assigned to the agent
- **THEN** nothing is written, and the report names the item

#### Scenario: Archived thread with nothing left
- **WHEN** the settings block names an archived thread, no scheduled task is bound to it and no item is claimed
- **THEN** the plan shows `conductor` as a change, and the run goes on after the agreement

### Requirement: Board thread of the board
Onboarding SHALL write `boardThread` as the id of the thread it runs in, unless the owner names another thread in the plan or the block already holds a value, which is kept. It SHALL NOT rename the thread. The plan SHALL say what the board thread does: it gets the notices and takes the owner's commands, as `references/board-thread.md` says.

#### Scenario: First onboarding
- **WHEN** the owner runs the procedure in a thread for a board without a settings block and names no other thread
- **THEN** the block's `boardThread` is that thread's id and its title is unchanged

#### Scenario: Board thread kept
- **WHEN** the block already names another board thread and the owner says nothing about it
- **THEN** the value is kept

### Requirement: Board found by the discovery
Before the settings block is written, the procedure SHALL make sure that this server's discovery (`conductor-tick`, "Board discovery") lists the board. When it does not, the run MUST stop with no further write and give the owner's step: give the agent's account access to a repository owned by the board's owner, or move the board to an account or organization the discovery covers. It SHALL NOT offer a link as the remedy, because GitHub links a board only to a repository of the board's own owner.

#### Scenario: Owner of the board owns the repository
- **WHEN** the board and one of its repositories belong to `raidenyn` and the agent has write access to that repository
- **THEN** the step counts as done and nothing is written for it

#### Scenario: Board the discovery cannot list
- **WHEN** the board's owner owns no repository the agent can reach, and is neither the agent nor one of its organizations
- **THEN** no settings block is written and the report gives the owner's step

### Requirement: Workflow files and keeper folder
The procedure SHALL run `cli.mjs check` and install with `cli.mjs install --project <folder>` only when a file differs or no verified keeper folder is set. `<folder>` SHALL be the folder of a T3 project on this server that the plan names. An install that is refused because a run is unfinished MUST be reported with what it names; the procedure MUST NOT cancel a run or delete a store entry. After an install that changed a workflow file, it SHALL ask the owner to restart the T3 server, end its turn, and go on only when `cli.mjs check` reports no difference and the workflows are listed by the server.

#### Scenario: Files are current
- **WHEN** `cli.mjs check` reports no difference and the keeper folder is verified
- **THEN** nothing is installed and no restart is asked for

#### Scenario: Run of another board unfinished
- **WHEN** files differ and the install is refused because a run of another board is unfinished
- **THEN** the report names that run, nothing is cancelled, and no later step is made

#### Scenario: Files replaced
- **WHEN** the install replaced a workflow file
- **THEN** the procedure asks the owner to restart the T3 server and starts no smoke run before that

### Requirement: Board held until it is proved
On a board that this server does not conduct yet, the procedure SHALL write the settings block with `conductor: held` and SHALL make the steps in this order: run fields and the Phase of plan items; repositories; discovery; workflow files; settings block, held; secret; smoke run; hooks; activation; skills confirmation and report. A step that fails or waits for the owner MUST leave the board held, and the report MUST name the step to repeat. While the board is held, no tick, no task run and no conductor thread acts on it.

#### Scenario: Timer tick during onboarding
- **WHEN** a timer tick comes after the settings block was written and before the activation, and the board holds a Ready task
- **THEN** the tick starts nothing and writes nothing on that board

#### Scenario: Smoke run fails
- **WHEN** the smoke run reports a failed check
- **THEN** the board stays held, no hook is asked for, and the report holds the failed check and the command to repeat

### Requirement: Smoke run before the activation
Before the activation the procedure SHALL run `cli.mjs smoke --board <url>` (`conductor-workflow`, "Smoke command") and go on only when it exits 0. The report SHALL hold its line for each check, and say what it does not prove: opening a task thread, the model switch, the pull request watch, the timer and the webhook.

#### Scenario: Smoke run passes
- **WHEN** all four checks pass
- **THEN** the procedure goes on to the hooks and the report holds the four lines

### Requirement: Hooks registered by the owner
For each repository of the board, the procedure SHALL print the command `cli.mjs register-hook --board <url> <repo> --origin <url>` for the owner's terminal. The origin is the public address under which GitHub reaches this server: the one recorded in `project-conductor/webhook/origin`, and with none recorded the one the owner gives in the plan. It SHALL NOT run the command, because its output can hold the hook URL with its token. Where the owner adds the hook by hand, it SHALL print the `--confirmed` form for after that. When the owner says the commands ran, it SHALL run `cli.mjs status --board <url> --check-triggers` and report each repository's hook as right, confirmed by the owner and not verified, or an owner step. The tick's own triggers MUST be right before the activation. A hook that is still an owner step SHALL NOT prevent the activation when the owner agrees: the timer covers that repository meanwhile.

#### Scenario: Agent is not an admin
- **WHEN** the owner ran `register-hook` for a repository where the agent is not an admin, added the hook by hand and ran the `--confirmed` form
- **THEN** the report lists the hook as confirmed by the owner and not verified

#### Scenario: No origin recorded
- **WHEN** the first board of a server is onboarded and the owner gave no origin
- **THEN** the plan asks for it, and no `register-hook` command is printed with a guessed one

#### Scenario: Hook URL stays out of the thread
- **WHEN** onboarding is complete
- **THEN** no message or command output of its thread holds the hook URL's token or the secret

#### Scenario: One hook still open
- **WHEN** one of two repositories has no hook yet and the owner agrees to go on
- **THEN** the board is activated and the report lists that repository's hook as an owner step

### Requirement: Activation
The last write of the procedure on a board that is held SHALL replace `conductor: held` with `conductor: server:<this server's environment id>` and read it back; nothing else in the readme changes. It SHALL be made only when the run fields exist (the smoke run's `settings` check proves it with the preflight's field check), the block has no gap, the discovery finds the board, `model.plan` and `model.implement` resolve, the smoke run passed in this run of the procedure with the files now installed, and the hooks step is done. The report SHALL then name the first tick that conducts the board, or say how to see it with `cli.mjs status`.

#### Scenario: Board activated
- **WHEN** every step before it is done
- **THEN** the block reads `conductor: server:<id>`, the rest of the readme is byte for byte the same, and the next tick conducts the board

#### Scenario: Readme changed meanwhile
- **WHEN** the block holds another `conductor` than `held` when the activation is about to write
- **THEN** nothing is written and the report names the value found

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

### Requirement: Phase of plan items
The survey SHALL list every open issue of the board whose whole first line is a plan marker `<!-- plan: <rfc-slug>/<milestone-slug> -->` and whose Phase is not "Close". When there is one, the plan SHALL add the option "Close" to the board's single-select field "Phase" when it is missing, keeping every existing option and its id, and SHALL set "Close" on those items. Before each write the item is read again, and one whose first line or Phase changed since the survey MUST be skipped and reported. Each write is read back. A board that has such items and no field "Phase", a field "Phase" of another type, or an option that differs from "Close" only in case MUST be an owner step, and nothing is created beside it. No issue body is written.

#### Scenario: Plan item published earlier
- **WHEN** the board's Phase field has no option "Close" and an open plan item has no Phase
- **THEN** the plan shows the new option and the item, and after the run the item's Phase is Close, every other option keeps its id, and a second run writes nothing

#### Scenario: Board without a Phase field
- **WHEN** an open plan item is on a board without the field "Phase"
- **THEN** no field is created, and the report names the owner's step

### Requirement: Items that will start
The plan SHALL list, before the owner agrees, the items that will start without a further decision: open issues with Status "Ready", trusted, with no open blocker, and not taken or taken only because the agent is assigned, each with its Phase. An item that conductor-rules' "The skill of an item run" holds is listed with what holds it. It lists them:
- for the board itself, when the board is held or new;
- for every board this server conducts, when `cli.mjs check` reports a difference, because one install changes the rules of all of them;
- for an active board, when the plan sets a Phase or writes a `skill.` line: the held items that this releases.

A list for another board that is not empty SHALL need the owner's answer, also when they said to proceed without asking. A board that cannot be read SHALL be named with the reason, and counts as a list that is not empty.

#### Scenario: Hand-written issue in Ready
- **WHEN** a held board has a trusted issue without any marker in Ready
- **THEN** the plan names it as one that starts after the activation

#### Scenario: Ready issue assigned to the agent
- **WHEN** an active board has a trusted issue in Ready without "Attempt" that is assigned to the agent, and the workflow files differ
- **THEN** the plan names it, since Repair takes the agent off and the issue starts

#### Scenario: Another board of the server
- **WHEN** the workflow files differ and a second board this server conducts has such an issue
- **THEN** the plan names that board and the issue, and nothing is installed before the owner answers

### Requirement: Claims of an earlier version
The survey SHALL list every open issue of the board that is "In progress" or "In review" and assigned to the agent while "Attempt", "Run phase" and "Run thread" are all empty. It SHALL say that the conductor leaves such an issue alone, and give the owner's step: set it to "Ready" to have it started, or remove the agent from its assignees. Onboarding SHALL NOT write to it.

#### Scenario: Claim that broke off before the upgrade
- **WHEN** an earlier version stopped after it set "In progress" and before it wrote "Attempt"
- **THEN** the report names the issue with the owner's step, and nothing is written on it

### Requirement: Skills of the item runs
For each of `skill.Planning`, `skill.Outline` and `skill.Close` that the settings block lacks, the procedure SHALL propose the skill that the run lines (`<!-- run: <skill> -->`, the whole second line) of the board's open, trusted items of that kind name, when they have one and all name the same, and SHALL otherwise ask the owner which skill runs such items. A proposed value is written only when the owner agrees to it, also when they said to proceed without asking; without their answer it is left out. A key the owner names no skill for MUST be left out and reported, with the open items of its kind, which stay held until the line is there. It prevents neither the activation nor any other step. Lines already in the block are kept. The procedure SHALL name no skill of its own.

#### Scenario: Board published with run lines
- **WHEN** the board's two open outlines name the same skill on their second line and the block has no `skill.Outline`
- **THEN** the plan shows `skill.Outline` with that skill, and no issue body is changed

#### Scenario: Nothing to propose
- **WHEN** the board has no open planning item and the block has no `skill.Planning`
- **THEN** the owner is asked, and with no answer the line is left out, reported, and the board can still be activated
