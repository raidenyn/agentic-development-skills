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
major version is not 2, and SHALL warn and continue when the version is 2.x but not 2.2.0.

#### Scenario: Not a git repository
- **WHEN** the agent runs onboard outside a git repository
- **THEN** onboard stops and says to run it inside one, and writes nothing

#### Scenario: Untested OpenSpec version
- **WHEN** `openspec --version` prints 2.3.0
- **THEN** onboard warns that 2.2.0 is the tested version and continues

### Requirement: OpenSpec workflows check
When a workflow the schema uses (`new`, `continue`, `ff`, `apply`, `verify`, `sync`, `archive`) is missing from
the machine's OpenSpec profile, onboard SHALL stop before `openspec init`, give the user the command to add it,
and SHALL NOT change the global OpenSpec config itself.

#### Scenario: Missing sync workflow
- **WHEN** `openspec config list` shows no `sync` workflow
- **THEN** onboard prints the `openspec config set workflows ...` command, stops before `openspec init`, and
  leaves the global config unchanged

### Requirement: OpenSpec initialization
Onboard SHALL run `openspec init --tools <list> --profile custom --scope project --no-animation`, with
`claude,opencode` as the default list and any list the user names instead, so the skills are written into the
repository and no machine-wide skill folder changes.

#### Scenario: Default tools
- **WHEN** the user names no tools
- **THEN** onboard runs `openspec init --tools claude,opencode --profile custom --scope project --no-animation`
  and the OpenSpec skills appear under the repository's `.agents/skills/` and `.claude/skills/`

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
the schema copy's `schema.yaml` or `templates/` is installed for the agent. When either check fails, onboard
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

### Requirement: Decision policy file from the template: conductor run rows

The template SHALL also hold rows that apply only in a conductor run (a worktree with the run mark): no size stop, an
Ask goes to the task's T3 thread with `blocked` and a freed slot, a criterion that needs a real device or account
parks the task after trying the home devices, and no timeout counts as consent.

#### Scenario: Conductor rows
- **WHEN** onboard writes the policy into an empty repository
- **THEN** the file holds the four rows starting "In a conductor run", every earlier row unchanged, and "No row fits" as the last row

### Requirement: Reminder content

The Superspec reminder SHALL point to `openspec instructions <step> --change <name>`, to `finalize` in the schema copy
after archive, and to `openspec/decision-policy.md`, and SHALL NOT restate a schema or policy rule. An existing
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
missing, unless the line is already there.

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
