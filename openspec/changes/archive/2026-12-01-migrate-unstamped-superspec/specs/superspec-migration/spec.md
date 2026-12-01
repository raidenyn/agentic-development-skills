## MODIFIED Requirements

### Requirement: Update preflight
Update SHALL write nothing in the repository and stop when the schema folder has no install stamp (pointing to
migrate), when the folder has uncommitted, untracked or ignored files, when the stamp's `source` cannot be
cloned or lacks the stamp's `commit` or a `main` branch, when that commit is not an ancestor of `main`, when
`openspec validate --all` already fails, when the stamp's `commit` is not a 40-character hex SHA, or
when any version of the folder holds something other than regular files. When the source's `main` is the stamp's
commit, update SHALL report that the copy is up to date and make no commit.

#### Scenario: Copy without a stamp
- **WHEN** update is asked for a schema copy with no `.superspec-source.yaml`
- **THEN** it writes nothing and points to migrate

#### Scenario: Uncommitted edit
- **WHEN** a file in the schema folder has an uncommitted change
- **THEN** update stops and the file is unchanged

#### Scenario: Rewritten fork history
- **WHEN** the stamp's `commit` is not an ancestor of the source's `main`
- **THEN** update stops and writes nothing

#### Scenario: Fork unchanged
- **WHEN** the source's `main` equals the stamp's `commit`
- **THEN** update reports "already up to date" and creates no commit

## ADDED Requirements

### Requirement: Migrate mode is discoverable
The `superspec-setup` skill's frontmatter `description` and "When to use" SHALL name migrating an unstamped, older or
hand-edited Superspec copy, and the skill SHALL send the agent to its migrate instructions. Neither the skill, the
`superspec-onboarding` and `superspec-migration` specs nor the `README.md` Skills row SHALL say that migration is
missing or comes later.

#### Scenario: A user asks to migrate
- **WHEN** a user asks to migrate a hand-edited Superspec copy that has no stamp
- **THEN** the skill's description matches the request and the skill points to the migrate instructions

### Requirement: Migrate preflight
Migrate SHALL write nothing in the repository and stop when the schema folder is missing, when it has an install
stamp (pointing to update), when it has uncommitted, untracked or ignored files, when a file migrate may change outside
the folder (`AGENTS.md`, `CLAUDE.md`, `.agents/harness.json`, `.agents/hooked-rules/`, `.agents/rules/`,
`openspec/config.yaml`, `openspec/decision-policy.md`, `openspec/specs/`) has uncommitted or staged changes, when
`openspec validate --all` already fails, when the fork cannot be cloned or has no `main`, or when either version of the folder holds something
other than regular files.

#### Scenario: Stamped copy
- **WHEN** migrate is asked for a copy with `.superspec-source.yaml`
- **THEN** it writes nothing and points to update

#### Scenario: Uncommitted edit
- **WHEN** a file in the schema folder or `AGENTS.md` has an uncommitted change
- **THEN** migrate stops and the file is unchanged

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
path, and every file those point to for a Superspec step, and list each Superspec rule found. A rule also stated in
the new schema copy or another file SHALL be asked as a duplicate, a rule that contradicts the fork's schema SHALL be
asked as a contradiction, and any other rule SHALL be asked as a placement (schema copy, decision policy, or stays as
the single copy where it is), each with a recommendation. Nothing SHALL be moved before the owner answers. Afterwards
the rule SHALL be stated in exactly one file, the other files SHALL only point to it, and no file SHALL override
another. A repository rule that fires at a Superspec step but is not a Superspec rule SHALL be reported as kept and
left unchanged unless the owner says otherwise.

#### Scenario: A restated step and a doc rule
- **WHEN** `config.yaml` restates a schema step, a hooked rule restates the same step, and a doc holds a Superspec
  rule stated nowhere else
- **THEN** the agent asks about the duplicate and about the doc rule's place, each with a recommendation, writes
  nothing for them before the answers, and afterwards the rule's text appears in exactly one file

#### Scenario: A repository rule at a Superspec step
- **WHEN** a hooked rule fires at a Superspec step but states a repository rule
- **THEN** the report lists it as kept and the file is unchanged

### Requirement: Restating hooked rule becomes a reminder
A Superspec hooked rule that restates steps SHALL be rewritten to say when to look again and where (the step's
`openspec instructions`, `finalize` in the schema copy, the decision policy), never what a step does, or deleted when
the reminder already fires at the same moments (the rule's skills, gates, commands and stops are within the
reminder's). The reminder text SHALL live in exactly one file: a restating rule SHALL name only its own pointer and
never repeat it, or be deleted, and the reminder SHALL be its single home.

#### Scenario: Finalize rule
- **WHEN** a hooked rule says what to run after apply
- **THEN** after migrate it names only when to look again and where, or it is deleted because the reminder already
  fires at those moments, and the reminder is the only file that states the reminder text

### Requirement: Policy and reminder after migrate
Migrate SHALL add `openspec/decision-policy.md` from the template when it is missing, with any rows the owner's
answers add, SHALL keep an existing policy file and add those rows to it, and SHALL install the reminder as onboard
installs it. In a repository with `.agents/hooked-rules/`, no
`.agents/harness/hooked-rules/cli.mjs` and its own script that renders the pointer block, the reminder SHALL be a rule
file named by that repository's naming rule and the block SHALL be regenerated with that script; otherwise it gets
onboard's `AGENTS.md` line. An existing reminder under that name SHALL be kept, not added twice.

#### Scenario: Repository with the harness
- **WHEN** migrate finishes in a repository with the hooked-rules handler
- **THEN** `openspec/decision-policy.md` and `.agents/hooked-rules/superspec-reminder.md` exist and the handler's
  `check` and `pointers --check` pass

#### Scenario: Own runtime with a reminder already there
- **WHEN** the repository delivers `.agents/hooked-rules/` with its own script and already has
  `repo-superspec-reminder.md`
- **THEN** that file is kept, no second reminder is added, and the pointer block is regenerated with that script

### Requirement: Migration checks, report and commit
Migrate SHALL run `openspec schema validate superspec`, the Superpowers-name check and `openspec validate --all`,
and stop uncommitted when one fails. It SHALL write a report at
`openspec/superspec-updates/<YYYY-MM-DD>-<first 7 of the fork commit>.md` in the update report's format, with the base
given as none (unstamped copy, replaced by the fork), one row per non-`unchanged` plan entry and per rule found
(`taken from the fork`, `duplicate`, `contradiction`, `placement`, or `kept`), the owner's answers, and the diff of
what the replace dropped. It SHALL show the diff, wait for the owner's approval, and commit only the migration's files in one commit,
leaving other staged work out; before the commit an undo SHALL restore those files.

#### Scenario: Successful migration
- **WHEN** the owner approves the diff
- **THEN** one commit holds the schema folder, the stamp, the report, the policy file, the reminder, the
  `.agents/harness.json` stop and `AGENTS.md` pointer block the reminder install changes, and the rule files the
  answers changed, and nothing else

#### Scenario: A file edited after the owner saw it
- **WHEN** a migrated file changes after the result was recorded
- **THEN** commit and undo both refuse and leave it as it is

#### Scenario: Owner rejects the result
- **WHEN** the owner rejects the diff
- **THEN** the undo restores every migrated file and leaves other staged work staged
