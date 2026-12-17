## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: Reminder content

The Superspec reminder SHALL point to `openspec instructions <step> --change <name>`, after archive to
`entrypoints/ship-resume.md` in the schema copy when present, else to `finalize` in it, and to `openspec/decision-policy.md`, and SHALL NOT restate a schema or policy rule. An existing
reminder SHALL be kept.

#### Scenario: Reminder text
- **WHEN** the reminder is read
- **THEN** it names those three places, says to read the policy file in full, and restates no schema or policy rule (no description of what a step does)

### Requirement: Reminder line without the harness
Without the hooked-rules handler, onboard SHALL add one reminder line to `AGENTS.md`, creating the file if
missing, unless the line is already there. The line SHALL name, for after archive,
`entrypoints/ship-resume.md` when present, else `finalize` in the schema copy.

#### Scenario: Repository without the harness
- **WHEN** onboard runs where `.agents/harness/hooked-rules/cli.mjs` does not exist
- **THEN** `AGENTS.md` gains exactly one reminder line and no `.agents/harness.json`, `.agents/harness/` or
  `.agents/hooked-rules/` is written
