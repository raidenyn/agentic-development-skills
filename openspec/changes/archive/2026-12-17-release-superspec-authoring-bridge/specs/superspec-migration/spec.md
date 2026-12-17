## ADDED Requirements

### Requirement: Update ensures the lifecycle action
After its commit, and also when the copy is already up to date, update SHALL ensure the lifecycle action and check it
as onboard does. When that changed `openspec/config.yaml` and the file had no uncommitted change before, update SHALL
show its `git diff`, wait for the owner's approval and commit that file alone; on a refusal it SHALL restore the file.
When the file had uncommitted changes before, update SHALL leave the edit uncommitted and say so. When the check
fails, update SHALL restore the file, or, when it had uncommitted changes before, leave it, and report the output.

#### Scenario: Up-to-date copy without the action
- **WHEN** update finds the copy up to date and the config has no lifecycle action
- **THEN** it adds the action, shows the diff and, approved, commits `openspec/config.yaml` alone

#### Scenario: Dirty config
- **WHEN** `openspec/config.yaml` had uncommitted changes before the lifecycle step
- **THEN** the action is written and nothing is committed

### Requirement: Migrate ensures the lifecycle action
Migrate SHALL ensure the lifecycle action and check it as onboard does, after the owner's answers are carried out and
before it records the result, so a changed `openspec/config.yaml` is part of the one migration commit and its undo.
It SHALL stop before replacing the schema folder when that file is missing or has uncommitted changes.

#### Scenario: Migration without the action
- **WHEN** an approved migration runs on a config with no lifecycle action
- **THEN** the migration commit holds `openspec/config.yaml` with the action

#### Scenario: Missing config
- **WHEN** `openspec/config.yaml` does not exist
- **THEN** migrate stops before it replaces the schema folder

## MODIFIED Requirements

### Requirement: Update preflight: copy up to date
When the source's `main` is the stamp's commit, update SHALL report that the copy is up to date and make no update commit; the lifecycle step still runs.

#### Scenario: Fork unchanged
- **WHEN** the source's `main` equals the stamp's `commit`
- **THEN** update reports "already up to date" and creates no update commit

### Requirement: One revertible commit
Update SHALL show the owner the `git diff` of the result before committing, and SHALL commit only the schema folder
and the report in one commit, leaving other staged or unstaged work out. The lifecycle step's commit is a separate,
later one.

Showing the diff SHALL NOT change the index. Update SHALL stop when an ignore rule would leave a result file out of
the commit, and SHALL give a way to restore the repository when the owner rejects the result before the commit.

#### Scenario: Owner rejects the result
- **WHEN** the owner rejects the diff after the result was applied
- **THEN** the undo restores the schema folder, removes the report and leaves other staged work staged

#### Scenario: Revert
- **WHEN** the update commit is reverted with a clean index
- **THEN** the previous schema copy and stamp are restored and the report is removed

#### Scenario: Unrelated staged work
- **WHEN** another file is staged before the update
- **THEN** the update commit does not contain it and it stays staged

### Requirement: Restating hooked rule becomes a reminder
A Superspec hooked rule that restates steps SHALL be rewritten to say when to look again and where (the step's
`openspec instructions`, after archive `entrypoints/ship-resume.md` when present, else `finalize` in the schema
copy, the decision policy), never what a step does, or deleted when
the reminder already fires at the same moments (the rule's skills, gates, commands and stops are within the
reminder's).

#### Scenario: Finalize rule
- **WHEN** a hooked rule says what to run after apply
- **THEN** after migrate it names only when to look again and where, or it is deleted because the reminder already
  fires at those moments, and the reminder is the only file that states the reminder text

### Requirement: Migration checks, report and commit
Migrate SHALL run `openspec schema validate superspec`, the Superpowers-name check and `openspec validate --all`, and
stop uncommitted when one fails. It SHALL show the diff, wait for the owner's approval, and commit only the
migration's files in one commit, leaving other staged work out; before the commit an undo SHALL restore those files.

#### Scenario: Successful migration
- **WHEN** the owner approves the diff
- **THEN** one commit holds the schema folder, the stamp, the report, the policy file, the reminder, the
  `.agents/harness.json` stop and `AGENTS.md` pointer block the reminder install changes, the rule files the
  answers changed, and `openspec/config.yaml` when the lifecycle step or an answer changed it, and nothing else

#### Scenario: A file edited after the owner saw it
- **WHEN** a migrated file changes after the result was recorded
- **THEN** commit and undo both refuse and leave it as it is

#### Scenario: Owner rejects the result
- **WHEN** the owner rejects the diff
- **THEN** the undo restores every migrated file and leaves other staged work staged
