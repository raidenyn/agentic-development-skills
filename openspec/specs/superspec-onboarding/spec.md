# superspec-onboarding Specification

## Purpose

Install the Superspec v6 OpenSpec schema into a repository with an install stamp, a
decision policy file and the reminder that keeps agents reading the schema and the
policy. This capability covers the instruction-only `superspec-setup` skill's onboard
mode; `superspec-migration` covers update and migrate.

## Requirements

### Requirement: Onboard preflight
The `superspec-setup` skill SHALL have the agent confirm that `openspec` and `git` are installed and that it is
inside a git repository, and SHALL run every later step from the repository root. It SHALL stop when the OpenSpec
major version is not 2. When the version is 2.x below 2.3.0 it SHALL say that 2.3.0 or newer is recommended (2.3.0
tested; the lifecycle action needs it) and continue.

#### Scenario: Not a git repository
- **WHEN** the agent runs onboard outside a git repository
- **THEN** onboard stops and says to run it inside one, and writes nothing

#### Scenario: Untested OpenSpec version
- **WHEN** `openspec --version` prints 2.2.0
- **THEN** onboard says 2.3.0 or newer is recommended and 2.3.0 is tested, and continues

#### Scenario: Tested OpenSpec version
- **WHEN** `openspec --version` prints 2.3.0
- **THEN** onboard continues with no version warning

### Requirement: OpenSpec workflows check
When a workflow the schema uses (`new`, `continue`, `ff`, `apply`, `verify`, `sync`, `archive`) is missing from
the machine's OpenSpec profile, onboard SHALL stop before `openspec init`, give the user the command to add it,
and SHALL NOT change the global OpenSpec config itself.

#### Scenario: Missing sync workflow
- **WHEN** `openspec config list` shows no `sync` workflow
- **THEN** onboard prints the `openspec config set workflows ...` command, stops before `openspec init`, and
  leaves the global config unchanged

### Requirement: OpenSpec initialization
Onboard SHALL run `openspec init --tools <list> --profile custom --scope <scope> --no-animation`, with
`claude,opencode` as the default list and any list the user names instead. `<scope>` SHALL be `project`, the default
and recommendation, so the skills are written into the repository, unless the user asks for the machine-wide scope,
then `global`. Skills that land in a machine-wide skill folder SHALL NOT stop onboard; it SHALL report where they are.

#### Scenario: Default tools
- **WHEN** the user names no tools and no scope
- **THEN** onboard runs `openspec init --tools claude,opencode --profile custom --scope project --no-animation`
  and the OpenSpec skills appear under the repository's `.agents/skills/` and `.claude/skills/`

#### Scenario: Machine-wide scope
- **WHEN** the user asks for machine-wide skills
- **THEN** onboard runs `openspec init` with `--scope global`, reports where the skills are and goes on

### Requirement: Schema install from the fork with an install stamp
When `openspec/schemas/superspec/` does not exist, onboard SHALL copy the folder `openspec/schemas/superspec/`
unchanged from the default branch of `https://github.com/raidenyn/superspec` and SHALL add the install stamp
`openspec/schemas/superspec/.superspec-source.yaml` with the keys `source`, `ref`, `commit` (the full SHA of the
fork commit copied) and `installed` (the date). Onboard SHALL NOT run the global setup script from the
upstream Superspec README.

#### Scenario: Fresh install
- **WHEN** onboard runs in a repository with no `openspec/schemas/superspec/`
- **THEN** the folder equals the fork's `main` plus `.superspec-source.yaml`, whose `commit` is that `main` SHA

### Requirement: Existing schema kept
When `openspec/schemas/superspec/` exists, onboard SHALL keep it unchanged and SHALL say that it kept it, with the
stamp's commit or "no stamp". It SHALL point a stamped copy to update and an unstamped copy to migrate.

#### Scenario: Schema already present
- **WHEN** onboard runs again in the same repository
- **THEN** the schema folder is byte-identical to before and onboard reports that it kept the existing schema and
  that update brings it up to date

#### Scenario: Unstamped schema present
- **WHEN** onboard runs in a repository whose schema copy has no stamp
- **THEN** the folder is unchanged and onboard points to migrate

### Requirement: Default schema in config
Onboard SHALL make `openspec/config.yaml` say `schema: superspec`, replacing an existing `schema:` line or adding
one, and SHALL keep every other key of the file.

#### Scenario: Config written by openspec init
- **WHEN** `openspec/config.yaml` has a `schema:` line and commented keys
- **THEN** the `schema:` line says `superspec` and the rest of the file is unchanged

### Requirement: Schema and Superpowers checks
Onboard SHALL run `openspec schema validate superspec` and SHALL check that every `superpowers:<name>` named in
any file of the schema copy is installed for the agent,
in a project skill folder or a machine-wide one. When either check fails, onboard
SHALL stop before the policy file and the reminder, with a message naming each failure and the files it wrote so
far (not files that were already uncommitted before onboard started), left uncommitted.

#### Scenario: Missing Superpowers skill
- **WHEN** the schema copy names `superpowers:no-such-skill`
- **THEN** onboard stops with a message naming `superpowers:no-such-skill` and does not create
  `openspec/decision-policy.md` or the reminder

#### Scenario: Invalid schema
- **WHEN** `openspec schema validate superspec` exits non-zero
- **THEN** onboard stops and shows the validator's output

### Requirement: Decision policy file from the template

When `openspec/decision-policy.md` does not exist, onboard SHALL create it as a copy of the skill's
`references/decision-policy.md`. The template SHALL hold the rows of the RFC's policy template, including a default
"no row fits: ask" row and the row for procedural framework questions whose every option completes the change, and
SHALL NOT restate a step the schema holds. An existing policy file SHALL be kept.

#### Scenario: Fresh repository
- **WHEN** onboard passes its checks in a repository with no policy file
- **THEN** `openspec/decision-policy.md` equals the skill's template

### Requirement: Decision policy file from the template: duplicate dependencies

The template SHALL say that a specific row wins over "An open design choice", and SHALL make a dependency that does
the same kind of work as a dependency already in `package.json` an ask, even when only the agent's own design names
it.

#### Scenario: A dependency that duplicates one in use
- **WHEN** a change needs a color library while `picocolors` is already in `package.json`
- **THEN** the policy says to ask before adding it, even though the change's own design names the library

### Requirement: Decision policy file from the template: unavailable reviewer row

The template SHALL hold one row for a review round or the writable fix after the cap that fails, or a writable fix
that makes a stray write, while its reviewer is not on the session's own model, a child that cannot start counting as
failing. Its action SHALL be to follow the
schema's "Review rule". The row SHALL come after the row for procedural framework questions and before the
first row starting "In a conductor run".

#### Scenario: Unavailable reviewer finds a row
- **WHEN** a policy reader looks up a review round whose reviewer, not on the session's own model, exited non-zero
- **THEN** the template has a row for it whose action points to the schema's "Review rule", and "No row fits" does not apply

#### Scenario: Every kind of failed round is covered
- **WHEN** a policy reader looks up a review round whose reviewer, not on the session's own model, gave no `Verdict:` line, or could not be started
- **THEN** the unavailable-reviewer row covers it as it covers a non-zero exit

#### Scenario: Writable fix is covered
- **WHEN** a policy reader looks up the writable fix after the cap, whose reviewer is not on the session's own model, and that exited non-zero or could not start
- **THEN** the unavailable-reviewer row covers it and points to the schema's "Review rule"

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

### Requirement: Decision policy file from the template: conductor run rows

The template SHALL also hold rows that apply only in a conductor run (a worktree with the run mark): no size stop, an Ask goes to the task's T3 thread, where the owner answers, and is recorded in the change's brainstorm file, with no copy on the issue and no label, the task's Start section or a gate in the plan asks in the task's T3 thread, a criterion that needs a real device or account is asked about after trying the home devices, no timeout counts as consent, and a required check that still fails after 5 fix attempts for the same root cause, counted across pushes for the run, is an Ask (bounded fixing). Three more rows cover a breakdown run (an item run): an owner point that a breakdown skill's conductor-run section names is acted on as that section says; an unasked publish whose dry run shows anything other than creations, the replacement's own changes and, in a restarted attempt, the earlier attempts' own work is an Ask; and a breakdown that needs the owner (a blocking question, the overrun choice, a finding for a follow-up RFC, a repository that does not say how a task is started, neither a tasks folder nor a tracker, an independent review that cannot run or ends with a finding open, or an untrusted restored item) is an Ask whose question and answer go to `conductor-questions.md` beside the milestone's plan, since an item run has no brainstorm file. No row moves from Ask to Decide. This repository's `openspec/decision-policy.md` SHALL hold the same rows.

#### Scenario: Conductor rows
- **WHEN** onboard writes the policy into an empty repository
- **THEN** the file holds the nine rows starting "In a conductor run", the bounded-fixing row among them, every earlier row unchanged, and "No row fits" as the last row

#### Scenario: Repository copy matches the template
- **WHEN** the template's table and `openspec/decision-policy.md`'s table are compared
- **THEN** they hold the same rows in the same order

### Requirement: Reminder content

The Superspec reminder SHALL point to `openspec instructions <step> --change <name>`, after archive to
`entrypoints/ship-resume.md` in the schema copy when present, else to `finalize` in it, and to `openspec/decision-policy.md`, and SHALL NOT restate a schema or policy rule. An existing
reminder SHALL be kept.

#### Scenario: Reminder text
- **WHEN** the reminder is read
- **THEN** it names those three places, says to read the policy file in full, and restates no schema or policy rule (no description of what a step does)

### Requirement: Reminder content: policy read in full

It SHALL say to read `openspec/decision-policy.md` in full before acting, and SHALL be delivered after each
`openspec instructions` command as well as at the step skills, because a delivered rule that does not say to open the
file leaves the policy unread.

#### Scenario: The policy is read before an artifact is written
- **WHEN** the reminder is delivered after `openspec instructions brainstorm`
- **THEN** the agent has been told to read `openspec/decision-policy.md` in full before it acts

### Requirement: Superspec reminder
With the hooked-rules handler installed (`.agents/harness/hooked-rules/cli.mjs` exists), onboard SHALL copy the
skill's `references/superspec-reminder.md` to `.agents/hooked-rules/superspec-reminder.md`, switch the
`superspec-finalize-pending` stop on in `.agents/harness.json` if it is absent (never twice), create an empty
`AGENTS.md` if it is missing, and regenerate the `AGENTS.md` pointer block, and both `check` and `pointers --check` SHALL pass.

#### Scenario: Repository with the harness
- **WHEN** onboard runs where the hook runtime and hooked-rules are installed
- **THEN** `.agents/hooked-rules/superspec-reminder.md` exists, `node .agents/harness/hooked-rules/cli.mjs check`
  and `pointers --check` exit 0, and the `AGENTS.md` block lists the rule

### Requirement: Reminder line without the harness
Without the hooked-rules handler, onboard SHALL add one reminder line to `AGENTS.md`, creating the file if
missing, unless the line is already there. The line SHALL name, for after archive,
`entrypoints/ship-resume.md` when present, else `finalize` in the schema copy.

#### Scenario: Repository without the harness
- **WHEN** onboard runs where `.agents/harness/hooked-rules/cli.mjs` does not exist
- **THEN** `AGENTS.md` gains exactly one reminder line and no `.agents/harness.json`, `.agents/harness/` or
  `.agents/hooked-rules/` is written

### Requirement: Finish and commit guidance
Onboard SHALL end by running `openspec schemas` and `openspec validate --all`, showing the changed files, and
telling the agent to review the diff of the schema and the policy before committing `openspec/`, the skill
folders `openspec init` wrote into the repository, and the reminder files. The skill SHALL include a workflow
cheat sheet that names OpenSpec 2 skills, not `/opsx` commands.

#### Scenario: Successful onboard
- **WHEN** every step passed
- **THEN** `openspec schemas` lists `superspec` and the agent shows the diff before committing

### Requirement: Lifecycle action
Onboard SHALL ensure that the consumer's `openspec/config.yaml` registers the action `superspec-apply-completed`
(title `Finish Superspec apply`, description `Write the apply receipt and verify the change`, instructions
``After the last task, follow `openspec/schemas/superspec/entrypoints/apply-completed.md`.``) on a
`change.apply.completed` trigger, with mode `auto` when it adds the trigger (an existing one keeps its mode). It SHALL write nothing when the schema copy has no
`entrypoints/apply-completed.md`, SHALL keep every existing key, action and trigger, and SHALL count an action as
already there when its id is `superspec-apply-completed` or its instructions name `entrypoints/apply-completed.md`;
one `change.apply.completed` trigger SHALL then name that action. A file with no `lifecycle` key gets the block
appended; a file with one is edited by the agent. A missing `openspec/config.yaml` SHALL stop the step.

#### Scenario: Config with no lifecycle key
- **WHEN** onboard runs on a config that has no `lifecycle` key and the schema copy has the entry point
- **THEN** the block is appended and the rest of the file is unchanged

#### Scenario: Already registered
- **WHEN** onboard runs again
- **THEN** the config is unchanged and onboard says the action is kept

#### Scenario: Other lifecycle actions
- **WHEN** the config already has a `lifecycle` block with another action
- **THEN** that action and its triggers are unchanged and the Superspec action and trigger are added beside them

#### Scenario: Older schema copy
- **WHEN** the kept schema copy has no `entrypoints/apply-completed.md`
- **THEN** onboard writes no lifecycle block and says why

### Requirement: Lifecycle action: verification
After the config holds the action, the agent SHALL check it: on OpenSpec 2.3.0 or newer
`openspec lifecycle actions --at change.apply.completed --json` MUST list the action, and a non-zero exit or a missing
action stops the run. Below 2.3.0 the agent SHALL report the action as unverified and continue.

#### Scenario: Broken merge
- **WHEN** the edited `lifecycle` block is invalid and OpenSpec is 2.3.0 or newer
- **THEN** the command exits non-zero and the run stops with its output

#### Scenario: OpenSpec below 2.3.0
- **WHEN** `openspec --version` prints 2.2.0
- **THEN** the run reports the action unverified and continues
