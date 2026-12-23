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
schema's "Review rule". The row SHALL come right after the row for procedural framework questions.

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
- **THEN** the unavailable-reviewer row comes right after the procedural-question row

### Requirement: Decision policy file from the template: unavailable reviewer row scope

The unavailable-reviewer row SHALL name as not covered a round or fix whose reviewer is already on the session's own
model and SHALL point to the schema's rule for that case. In both cases the row SHALL make every stop of that rule that
waits for the owner an Ask under the policy, the writable fix's "stop as on a stray write" included.
Naming that case and its source SHALL NOT count as restating a schema step; the row SHALL restate no retry count,
fallback model or listing format.

#### Scenario: Session's own model is left to the schema
- **WHEN** a policy reader looks up a failed round whose reviewer is already on the session's own model
- **THEN** the unavailable-reviewer row says it does not cover that case, points to the schema's rule, and makes the schema's stop there an Ask, so in a conductor run the "a row's action is Ask" row applies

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
Onboard SHALL pick the tool that delivers rules: `rule-engine` when `.agents/harness/rule-engine/cli.mjs` exists; else `hooked-rules` when it is installed and its `tool.json` has `"handler": true`, as versions 0.18 and older have; else none. With `rule-engine` and no `.agents/harness/superspec-guards/cli.mjs`, onboard SHALL first install `superspec-guards` by the `harness-setup` skill, and SHALL stop and name that skill when it cannot be loaded or the install fails.

With a tool picked, onboard SHALL copy the skill's `references/superspec-reminder.md` to `.agents/hooked-rules/superspec-reminder.md`, switch the `superspec-finalize-pending` stop on in the section of that tool in `.agents/harness.json` if it is absent (never twice), create an empty `AGENTS.md` if it is missing, and regenerate the `AGENTS.md` pointer block with that tool's CLI; both its `check` and its `pointers --check` SHALL pass. The files the install wrote SHALL be shown with the other changed files.

#### Scenario: Repository with the harness
- **WHEN** onboard runs where the hook runtime, `rule-engine` and `superspec-guards` are installed
- **THEN** `.agents/hooked-rules/superspec-reminder.md` exists, the section `rule-engine` switches the stop on, `node .agents/harness/rule-engine/cli.mjs check` and `pointers --check` exit 0, and the `AGENTS.md` block lists the rule

#### Scenario: Engine without the Superspec guards
- **WHEN** onboard runs where `rule-engine` is installed and `superspec-guards` is not
- **THEN** `superspec-guards` is installed before the stop is switched on, and `check` exits 0

#### Scenario: Repository on an older hooked-rules
- **WHEN** onboard runs where `hooked-rules` 0.17.0 is installed and `rule-engine` is not
- **THEN** the stop is switched on in the section `hooked-rules`, and that tool's `check` and `pointers --check` exit 0

#### Scenario: Migrated repository
- **WHEN** onboard runs where `rule-engine` and `hooked-rules` 0.18.0 are installed
- **THEN** no `hooked-rules` section is written to `.agents/harness.json`

### Requirement: Reminder line without the harness
Without a tool that delivers rules (Requirement: Superspec reminder), onboard SHALL add one reminder line to `AGENTS.md`, creating the file if
missing, unless the line is already there. The line SHALL name, for after archive,
`entrypoints/ship-resume.md` when present, else `finalize` in the schema copy.

#### Scenario: Repository without the harness
- **WHEN** onboard runs where neither `.agents/harness/rule-engine/cli.mjs` nor `.agents/harness/hooked-rules/cli.mjs` exists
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

### Requirement: Decision policy file from the template: no conductor rows
The template SHALL hold no row and no preamble text about a conductor run. Onboard, update and migrate SHALL keep every row of an existing policy file that the template does not have.

#### Scenario: A new repository
- **WHEN** onboard writes the policy into an empty repository
- **THEN** the file holds no text "conductor run", and "No row fits" is the last row

#### Scenario: A repository with a conducted board
- **WHEN** migrate runs in a repository whose policy holds the conductor rows
- **THEN** the rows are still there, unchanged
