## MODIFIED Requirements

### Requirement: Policy and reminder after migrate
Migrate SHALL add `openspec/decision-policy.md` from the template when it is missing, with any rows the owner's
answers add, SHALL keep an existing policy file and add those rows to it, and SHALL install the reminder as onboard
installs it. Files that installing `superspec-guards` writes under `.agents/harness/` SHALL be part of the migration's files, for the commit and for the undo.

#### Scenario: Repository with the harness
- **WHEN** migrate finishes in a repository with `rule-engine`
- **THEN** `openspec/decision-policy.md` and `.agents/hooked-rules/superspec-reminder.md` exist and the engine's
  `check` and `pointers --check` pass

### Requirement: Migrate preflight
Migrate SHALL write nothing in the repository and stop when the schema folder is missing, when it has an install stamp
(pointing to update), when it has uncommitted, untracked or ignored files, when a file migrate may change outside the
folder (`AGENTS.md`, `CLAUDE.md`, `.agents/harness.json`, `.agents/harness/`, `.agents/hooked-rules/`, `.agents/rules/`,
`openspec/config.yaml`, `openspec/decision-policy.md`, `openspec/specs/`) has uncommitted or staged changes.

#### Scenario: Stamped copy
- **WHEN** migrate is asked for a copy with `.superspec-source.yaml`
- **THEN** it writes nothing and points to update

#### Scenario: Uncommitted edit
- **WHEN** a file in the schema folder or `AGENTS.md` has an uncommitted change
- **THEN** migrate stops and the file is unchanged

### Requirement: Migration checks, report and commit
Migrate SHALL run `openspec schema validate superspec`, the Superpowers-name check and `openspec validate --all`, and
stop uncommitted when one fails. It SHALL show the diff, wait for the owner's approval, and commit only the
migration's files in one commit, leaving other staged work out; before the commit an undo SHALL restore those files.

#### Scenario: Successful migration
- **WHEN** the owner approves the diff
- **THEN** one commit holds the schema folder, the stamp, the report, the policy file, the reminder, the
  `.agents/harness.json` stop and `AGENTS.md` pointer block the reminder install changes, the rule files the
  answers changed, `openspec/config.yaml` when the lifecycle step or an answer changed it, and the files under `.agents/harness/` when migrate installed `superspec-guards`, and nothing else

#### Scenario: A file edited after the owner saw it
- **WHEN** a migrated file changes after the result was recorded
- **THEN** commit and undo both refuse and leave it as it is

#### Scenario: Owner rejects the result
- **WHEN** the owner rejects the diff
- **THEN** the undo restores every migrated file and leaves other staged work staged

### Requirement: Policy and reminder after migrate: own pointer script
In a repository with `.agents/hooked-rules/`, neither `.agents/harness/rule-engine/cli.mjs` nor `.agents/harness/hooked-rules/cli.mjs`, and its own script that
renders the pointer block, the reminder SHALL be a rule file named by that repository's naming rule and the block
SHALL be regenerated with that script; otherwise it gets onboard's `AGENTS.md` line. An existing reminder under that
name SHALL be kept, not added twice.

#### Scenario: Own runtime with a reminder already there
- **WHEN** the repository delivers `.agents/hooked-rules/` with its own script and already has
  `repo-superspec-reminder.md`
- **THEN** that file is kept, no second reminder is added, and the pointer block is regenerated with that script
