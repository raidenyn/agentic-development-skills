## ADDED Requirements

### Requirement: Decision policy file from the template: no conductor rows
The template SHALL hold no row and no preamble text about a conductor run. Onboard, update and migrate SHALL keep every row of an existing policy file that the template does not have.

#### Scenario: A new repository
- **WHEN** onboard writes the policy into an empty repository
- **THEN** the file holds no text "conductor run", and "No row fits" is the last row

#### Scenario: A repository with a conducted board
- **WHEN** migrate runs in a repository whose policy holds the conductor rows
- **THEN** the rows are still there, unchanged

## MODIFIED Requirements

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

### Requirement: Superspec reminder
Onboard SHALL pick the tool that delivers rules: `rule-engine` when `.agents/harness/rule-engine/cli.mjs` exists; else `hooked-rules` when it is installed and its `tool.json` has `"handler": true`, as versions 0.17 and older have; else none. With `rule-engine` and no `.agents/harness/superspec-guards/cli.mjs`, onboard SHALL first install `superspec-guards` by the `harness-setup` skill, and SHALL stop and name that skill when it cannot be loaded or the install fails.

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

## REMOVED Requirements

### Requirement: Decision policy file from the template: conductor run rows
**Reason**: The rows hold only for boards that the conductor runs, so the module that owns the conductor ships them.

**Migration**: See `board-onboarding`, "Conductor rows in the decision policy". A policy file that already holds the rows keeps them.
