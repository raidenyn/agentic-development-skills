# superspec-migration Specification

## Purpose

Bring an existing Superspec schema copy to the fork's current version. Update merges a stamped copy three-way and
keeps the repository's edits; migrate replaces an unstamped copy with the fork's, reports what it dropped, and places
the repository's Superspec rules in one file each.

## Requirements

### Requirement: Update mode is discoverable
The `superspec-setup` skill's frontmatter `description` and "When to use" SHALL name updating a stamped Superspec
copy, and the skill SHALL send the agent to its update instructions. Neither the skill, the `superspec-onboarding`
spec nor the `README.md` Skills row SHALL say that update is missing or comes later.

#### Scenario: A user asks to update
- **WHEN** a user asks to update Superspec in a repository with a stamped copy
- **THEN** the skill's description matches the request and the skill points to the update instructions

### Requirement: Update preflight
Update SHALL write nothing in the repository and stop when the schema folder has no install stamp (saying the copy
needs migration), when the folder has uncommitted, untracked or ignored files, when the stamp's `source` cannot be
cloned or lacks the stamp's `commit` or a `main` branch, when that commit is not an ancestor of `main`, when
`openspec validate --all` already fails, when the stamp's `commit` is not a 40-character hex SHA, or
when any version of the folder holds something other than regular files. When the source's `main` is the stamp's
commit, update SHALL report that the copy is up to date and make no commit.

#### Scenario: Copy without a stamp
- **WHEN** update is asked for a schema copy with no `.superspec-source.yaml`
- **THEN** it writes nothing and says the copy needs migration

#### Scenario: Uncommitted edit
- **WHEN** a file in the schema folder has an uncommitted change
- **THEN** update stops and the file is unchanged

#### Scenario: Rewritten fork history
- **WHEN** the stamp's `commit` is not an ancestor of the source's `main`
- **THEN** update stops and writes nothing

#### Scenario: Fork unchanged
- **WHEN** the source's `main` equals the stamp's `commit`
- **THEN** update reports "already up to date" and creates no commit

### Requirement: Three-way merge
Update SHALL merge, file by file, base (the stamp's `commit` in the stamp's `source`), ours (the repository's copy)
and theirs (the `main` of that source), excluding the stamp file. A change on one side only SHALL be taken, the same
change on both sides SHALL be taken once, and added and deleted files SHALL count as changes. Edits that Git marks as
conflicting although no line was changed by both sides SHALL both be kept and reported.

#### Scenario: One local edit and newer fork changes
- **WHEN** the copy has one local edit in a part the fork did not change and the fork has newer commits
- **THEN** the updated folder equals the fork's `main` plus the local edit, apart from the stamp

#### Scenario: Fork moved outside the schema folder
- **WHEN** the fork's `main` is newer than the stamp's commit but its schema folder is the same
- **THEN** update commits the new stamp and a report with no change rows

#### Scenario: Neighboring edits
- **WHEN** Git marks a conflict and no line was changed by both sides
- **THEN** both edits are kept and reported, with no question

#### Scenario: File deleted by the fork
- **WHEN** the fork deleted a file the repository did not change
- **THEN** the updated folder does not hold that file

### Requirement: Contradictions go to the owner
A change on both sides that differs, including a file modified on one side and deleted on the other, SHALL be shown
to the owner with both versions and a recommendation, and nothing SHALL be written to the repository for it until the
owner answers. The report SHALL record the answer.

#### Scenario: Both sides changed one line
- **WHEN** the repository and the fork changed the same line differently
- **THEN** the agent stops, shows both versions and a recommendation, and continues only after the owner answers

### Requirement: Logical consistency check
After the mechanical merge, update SHALL have the agent read each file that was merged or keeps a local edit, as a
whole and against the files it names, for contradicting or repeated rules, references to something that no longer
exists, broken step order and leftover conflict markers. A finding SHALL be shown to the owner with a
recommendation, SHALL NOT be fixed without an answer, and SHALL be reported.

#### Scenario: A local edit names a removed step
- **WHEN** a kept local edit refers to a step the fork removed, with no line conflict
- **THEN** the agent shows the finding and a recommendation and asks the owner before changing the file

### Requirement: Updated stamp and checks
Update SHALL set the stamp's `commit` to the merged fork commit and `installed` to today's date, keeping `source` and
`ref`. It SHALL then run `openspec schema validate superspec`, the Superpowers-name check onboard runs and
`openspec validate --all`. A failing check SHALL leave the result uncommitted, show the output and stop.

#### Scenario: Successful update
- **WHEN** an update passes its checks
- **THEN** the stamp names the fork's `main` commit and today's date

#### Scenario: Invalid result
- **WHEN** `openspec schema validate superspec` fails after the merge
- **THEN** nothing is committed and the validator's output is shown

### Requirement: Update report
Before the commit, update SHALL write and show a Markdown report at
`openspec/superspec-updates/<YYYY-MM-DD>-<first 7 characters of the fork commit>.md` naming the source, the base
(and that it came from the install stamp), the fork commit and the consistency check result, with one row per change:
its source file, the change, its kind (`taken from ours`, `taken from the fork`, `same on both sides`,
`contradiction`, `duplicate` or `placement`), its destination file and the owner's answer where one was asked. Every
changed file SHALL have at least one row.

#### Scenario: Report lists every changed file
- **WHEN** an update changes files and keeps a local edit
- **THEN** each of those files has a row with a kind and a destination

### Requirement: One revertible commit
Update SHALL show the owner the `git diff` of the result before committing, and SHALL commit only the schema folder
and the report in one commit, leaving other staged or unstaged work out.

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
