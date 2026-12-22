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
Update SHALL write nothing in the repository and stop when the schema folder has no install stamp (pointing to
migrate), when the folder has uncommitted, untracked or ignored files, when the stamp's `source` cannot be cloned or
lacks the stamp's `commit` or a `main` branch, when that commit is not an ancestor of `main`, when
`openspec validate --all` already fails, when the stamp's `commit` is not a 40-character hex SHA, or when any version
of the folder holds something other than regular files.

#### Scenario: Copy without a stamp
- **WHEN** update is asked for a schema copy with no `.superspec-source.yaml`
- **THEN** it writes nothing and points to migrate

#### Scenario: Uncommitted edit
- **WHEN** a file in the schema folder has an uncommitted change
- **THEN** update stops and the file is unchanged

#### Scenario: Rewritten fork history
- **WHEN** the stamp's `commit` is not an ancestor of the source's `main`
- **THEN** update stops and writes nothing

### Requirement: Update preflight: copy up to date
When the source's `main` is the stamp's commit, update SHALL report that the copy is up to date and make no update commit; the lifecycle step still runs.

#### Scenario: Fork unchanged
- **WHEN** the source's `main` equals the stamp's `commit`
- **THEN** update reports "already up to date" and creates no update commit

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
`openspec/superspec-updates/<YYYY-MM-DD>-<first 7 characters of the fork commit>.md` naming the source, the base (and
that it came from the install stamp), the fork commit and the consistency check result.

#### Scenario: Report header
- **WHEN** update reaches its commit
- **THEN** it has written and shown the report at
  `openspec/superspec-updates/<YYYY-MM-DD>-<first 7 characters of the fork commit>.md`, naming the source, the base,
  the fork commit and the consistency check result

### Requirement: Update report: rows
Before the commit, update SHALL write and show a Markdown report at
`openspec/superspec-updates/<YYYY-MM-DD>-<first 7 characters of the fork commit>.md` with one row per change: its
source file, the change, its kind (`taken from ours`, `taken from the fork`, `same on both sides`, `contradiction`,
`duplicate` or `placement`), its destination file and the owner's answer where one was asked. Every changed file SHALL
have at least one row.

#### Scenario: Report lists every changed file
- **WHEN** an update changes files and keeps a local edit
- **THEN** each of those files has a row with a kind and a destination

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

### Requirement: Migrate mode is discoverable
The `superspec-setup` skill's frontmatter `description` and "When to use" SHALL name migrating an unstamped, older or
hand-edited Superspec copy, and the skill SHALL send the agent to its migrate instructions. Neither the skill, the
`superspec-onboarding` and `superspec-migration` specs nor the `README.md` Skills row SHALL say that migration is
missing or comes later.

#### Scenario: A user asks to migrate
- **WHEN** a user asks to migrate a hand-edited Superspec copy that has no stamp
- **THEN** the skill's description matches the request and the skill points to the migrate instructions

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

### Requirement: Migrate preflight: failing checks and sources
Migrate SHALL write nothing in the repository and stop when `openspec validate --all` already fails, when the fork
cannot be cloned or has no `main`, or when either version of the folder holds something other than regular files.

#### Scenario: Validation already fails
- **WHEN** `openspec validate --all` already fails when migrate starts
- **THEN** migrate writes nothing in the repository and stops

### Requirement: Migration plan
Before writing anything in the repository, migrate SHALL classify every path of the repository's committed copy and
of the fork's `main` schema folder as `unchanged`, `replaced` (both have it and it differs), `added` (fork only) or
`removed` (copy only), SHALL show that plan and the diff from the copy to the fork, and SHALL keep the diff of what
the replace drops.

#### Scenario: Hand-edited copy
- **WHEN** the copy equals an upstream commit plus one local edit and one local-only file
- **THEN** the plan lists the edited file as `replaced`, the local-only file as `removed`, every file the fork
  changed or added accordingly, and the repository is unchanged

### Requirement: Fork wins in the schema folder
Applying the plan SHALL make the schema folder equal the fork's `main` schema folder plus a new install stamp with
the keys `source`, `ref`, `commit` (the fork commit) and `installed`, without a question about individual schema
files. After that, the folder SHALL change only by edits the owner approved in answer to a rule question, each
reported with its destination file.

#### Scenario: Applied migration
- **WHEN** migrate applies a plan
- **THEN** the folder equals the fork's `main` schema folder apart from `.superspec-source.yaml`, whose `commit` is
  that `main` SHA

#### Scenario: Rule placed into the schema copy
- **WHEN** the owner answers that a doc rule belongs in a schema step
- **THEN** the committed folder is the fork's plus that edit, and the report has a `placement` row naming the schema
  file

### Requirement: Superspec rules outside the schema copy
Migrate SHALL have the agent read `openspec/config.yaml` (`context`, `rules`, `operations`), the files under
`.agents/hooked-rules/` and `.agents/rules/`, `AGENTS.md`, `openspec/specs/`, every check that pins a rule file's
path, and every file those point to for a Superspec step, and list each Superspec rule found.

#### Scenario: Rule stated only in AGENTS.md
- **WHEN** a Superspec rule is stated only in `AGENTS.md`
- **THEN** migrate has the agent read `AGENTS.md` and list that rule

### Requirement: Superspec rules outside the schema copy: questions to the owner
A rule also stated in the new schema copy or another file SHALL be asked as a duplicate, a rule that contradicts the
fork's schema SHALL be asked as a contradiction, and any other rule SHALL be asked as a placement (schema copy,
decision policy, or stays as the single copy where it is), each with a recommendation. Nothing SHALL be moved before
the owner answers.

#### Scenario: A restated step and a doc rule
- **WHEN** `config.yaml` restates a schema step, a hooked rule restates the same step, and a doc holds a Superspec
  rule stated nowhere else
- **THEN** the agent asks about the duplicate and about the doc rule's place, each with a recommendation, writes
  nothing for them before the answers, and afterwards the rule's text appears in exactly one file

### Requirement: Superspec rules outside the schema copy: one home per rule
Afterwards the rule SHALL be stated in exactly one file, the other files SHALL only point to it, and no file SHALL
override another. A repository rule that fires at a Superspec step but is not a Superspec rule SHALL be reported as
kept and left unchanged unless the owner says otherwise.

#### Scenario: A repository rule at a Superspec step
- **WHEN** a hooked rule fires at a Superspec step but states a repository rule
- **THEN** the report lists it as kept and the file is unchanged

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

### Requirement: Restating hooked rule becomes a reminder: single home
The reminder text SHALL live in exactly one file: a restating rule SHALL name only its own pointer and never repeat
it, or be deleted, and the reminder SHALL be its single home.

#### Scenario: Restating rule kept
- **WHEN** a restating rule is kept
- **THEN** it names only its own pointer and never repeats the reminder text

### Requirement: Policy and reminder after migrate
Migrate SHALL add `openspec/decision-policy.md` from the template when it is missing, with any rows the owner's
answers add, SHALL keep an existing policy file and add those rows to it, and SHALL install the reminder as onboard
installs it. Files that installing `superspec-guards` writes under `.agents/harness/` SHALL be part of the migration's files, for the commit and for the undo.

#### Scenario: Repository with the harness
- **WHEN** migrate finishes in a repository with `rule-engine`
- **THEN** `openspec/decision-policy.md` and `.agents/hooked-rules/superspec-reminder.md` exist and the engine's
  `check` and `pointers --check` pass

### Requirement: Policy and reminder after migrate: own pointer script
In a repository with `.agents/hooked-rules/`, neither `.agents/harness/rule-engine/cli.mjs` nor `.agents/harness/hooked-rules/cli.mjs`, and its own script that
renders the pointer block, the reminder SHALL be a rule file named by that repository's naming rule and the block
SHALL be regenerated with that script; otherwise it gets onboard's `AGENTS.md` line. An existing reminder under that
name SHALL be kept, not added twice.

#### Scenario: Own runtime with a reminder already there
- **WHEN** the repository delivers `.agents/hooked-rules/` with its own script and already has
  `repo-superspec-reminder.md`
- **THEN** that file is kept, no second reminder is added, and the pointer block is regenerated with that script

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

### Requirement: Migration checks, report and commit: report
It SHALL write a report at `openspec/superspec-updates/<YYYY-MM-DD>-<first 7 of the fork commit>.md` in the update
report's format, with the base given as none (unstamped copy, replaced by the fork), one row per non-`unchanged` plan
entry and per rule found (`taken from the fork`, `duplicate`, `contradiction`, `placement`, or `kept`), the owner's
answers, and the diff of what the replace dropped.

#### Scenario: Migration report
- **WHEN** migrate writes its report
- **THEN** the report is at `openspec/superspec-updates/<YYYY-MM-DD>-<first 7 of the fork commit>.md` in the update
  report's format, with the base given as none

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
