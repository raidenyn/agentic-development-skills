## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Survey before any write: writes after agreement
- Otherwise, it MUST write only after the person agrees to the plan, unless the person said to proceed without asking. Also then, a list of items that will start on another board ("Items that will start") and a proposed skill ("Skills of the item runs") need their answer.

#### Scenario: Plan shown outside dry-run form
- **WHEN** a run that is not in dry-run form has shown its plan
- **THEN** it writes only after the person agrees to the plan, unless the person said to proceed without asking and no other board has items that will start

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
- `model.plan`, `model.review` and `model.implement`, and optionally `model.switch` (the model of the short helper turns, `model.implement` without it), each written `<providerInstanceId>/<model id>#<effort>`;
- `skill.Planning`, `skill.Outline` and `skill.Close`, each optional: the skill that runs the items of that Phase (Requirement: Skills of the item runs).

Valid keys already in the block MUST be kept as written, `maxAttempts` of an earlier version included, which nothing reads. Onboarding SHALL add neither `maxAttempts` nor `model.switch` on its own.

#### Scenario: Existing values kept
- **WHEN** the block already holds `reconcileMinutes: 2` and no other key
- **THEN** onboarding keeps `reconcileMinutes: 2` and adds the missing keys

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

### Requirement: Board held until it is proved
On a board that this server does not conduct yet, the procedure SHALL write the settings block with `conductor: held` and SHALL make the steps in this order: run fields and the Phase of plan items; repositories; discovery; workflow files; settings block, held; secret; smoke run; hooks; activation; skills confirmation and report. A step that fails or waits for the owner MUST leave the board held, and the report MUST name the step to repeat. While the board is held, no tick, no task run and no conductor thread acts on it.

#### Scenario: Timer tick during onboarding
- **WHEN** a timer tick comes after the settings block was written and before the activation, and the board holds a Ready task
- **THEN** the tick starts nothing and writes nothing on that board

#### Scenario: Smoke run fails
- **WHEN** the smoke run reports a failed check
- **THEN** the board stays held, no hook is asked for, and the report holds the failed check and the command to repeat

## REMOVED Requirements

### Requirement: Missing task keys are added

**Reason**: the conductor reads no task key, so nothing has to add one.

**Migration**: keys that issues already have stay as they are; `task-publishing` keeps writing its own.

### Requirement: Missing task keys are added: existing and shared keys

**Reason**: the conductor reads no task key, so nothing has to add one.

**Migration**: keys that issues already have stay as they are; `task-publishing` keeps writing its own.

### Requirement: Malformed markers

**Reason**: the conductor reads no task key, so nothing has to add one.

**Migration**: keys that issues already have stay as they are; `task-publishing` keeps writing its own.

### Requirement: Which board items are keyed

**Reason**: the conductor reads no task key, so nothing has to add one.

**Migration**: keys that issues already have stay as they are; `task-publishing` keeps writing its own.

### Requirement: Slugs and numbers of a new key

**Reason**: the conductor reads no task key, so nothing has to add one.

**Migration**: keys that issues already have stay as they are; `task-publishing` keeps writing its own.

### Requirement: Only trusted bodies are keyed

**Reason**: the conductor reads no task key, so nothing has to add one.

**Migration**: keys that issues already have stay as they are; `task-publishing` keeps writing its own.

### Requirement: Re-check before keying

**Reason**: the conductor reads no task key, so nothing has to add one.

**Migration**: keys that issues already have stay as they are; `task-publishing` keeps writing its own.

### Requirement: Items that name no skill

**Reason**: items name no skill any more (ADDED "Skills of the item runs").

**Migration**: the settings block names the skills.
