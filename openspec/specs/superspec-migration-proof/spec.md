# superspec-migration-proof Specification

## Purpose

The recorded migration of this repository's unstamped Superspec copy onto the fork with `superspec-setup` migrate:
the proof that every difference and every Superspec rule was placed in one file, that this repository's behaviors
still reach the agent, and that the migration is one revertible commit.

## Requirements

### Requirement: Migrated onto the fork in one revertible commit
This repository SHALL carry `openspec/schemas/superspec/` equal to the fork's `main` folder at the commit its install stamp `.superspec-source.yaml` records, plus only owner-approved edits named in the migration report. The migration SHALL be one commit made by `superspec-setup` migrate, and reverting it SHALL restore the v4 copy at `e1c8f41` and the rule files it changed.

#### Scenario: Stamp names the installed fork commit
- **WHEN** a reader runs `git show --stat` on the migration commit and reads `.superspec-source.yaml`
- **THEN** the commit holds the schema folder, the stamp, the report and the paths the report names, and the stamp's `commit` equals the report's `Fork commit`

#### Scenario: Revert restores v4
- **WHEN** the migration commit is reverted with `git revert --no-commit` in a throwaway worktree
- **THEN** `git rev-parse "$(git write-tree)":openspec/schemas/superspec` is `9dec85e` again

### Requirement: Migration report of complete shape
The migration report under `openspec/superspec-updates/` SHALL have migrate's header and table, name `e1c8f41` as the exact match, and have one row for every item of the issue's lists V, F and W with its kind, its destination file and, where a question was asked, the owner's answer. No row SHALL be missing or marked "later". `run/rows-check.md` SHALL map each list item to its row.

#### Scenario: Exact match found
- **WHEN** a reader opens the report
- **THEN** `Exact match` is `e1c8f41` and `Base` says the copy was unstamped

#### Scenario: Every list item has a row
- **WHEN** a reader walks `run/rows-check.md`
- **THEN** each item of V (including any file the plan printed that the list lacked), F and W names its report row, kind and destination, and none is missing

#### Scenario: Owner's words kept
- **WHEN** a reader compares `run/questions.md` with the report's `Owner's answer` column
- **THEN** every answer matches what the owner gave, and `run/questions.md` ends with the owner's in-session confirmation, given before the migration commit, in their own words

### Requirement: Single source after the migration
After the migration, no Superspec rule's text SHALL be stated in two files among list F and the schema copy, except an override of an OpenSpec or Superpowers skill in the schema step that runs it. Every Superspec hooked rule left SHALL say only when to look again and where. `run/single-source.md` SHALL hold, for each rule, the search for its distinctive sentence and its hits.

#### Scenario: One hit per rule
- **WHEN** a reader reads `run/single-source.md`
- **THEN** each rule's search shows one file among list F, the schema copy, the policy and the reminder, or two where the second is a named skill override in its schema step; any other hit is listed as not counted; a list F line the owner explicitly rules to be shipped tool text, not a Superspec rule, is recorded with that ruling and listed as a difference in the pull request

### Requirement: Behaviors traced to one home
`run/trace.md` SHALL trace every item of list B to its one home in the migrated repository and to the `openspec instructions` output, reminder, hooked rule or policy row that reaches it, or mark it replaced with the owner's answer. A behavior delivered by a hooked rule SHALL also show its trigger still matched: the rule's `skills`, `stops` or `gates` checked against the step, or a hooked-rules integration test that exercises it.

#### Scenario: Hooked behavior shows its trigger
- **WHEN** a reader looks up B-finalize-stop, B-repo-rules-at-steps or B-push-verified in the trace
- **THEN** the row names the rule file, the trigger entry and the step or test that matches it

### Requirement: Validators before and after
`run/validators-before.md` SHALL hold the output of `openspec schema validate superspec`, `openspec validate --all`, `node .agents/harness/hooked-rules/cli.mjs check` and `node .agents/harness/hooked-rules/cli.mjs pointers --check` on the tree equal to `main` before the migration, and `run/validators-after.md` the same on the migrated tree, all passing.

#### Scenario: Both outputs recorded
- **WHEN** a reader opens both files
- **THEN** each names the commit it ran on and shows the four commands passing

### Requirement: Skill fixes proved by the run
Every fix to the `superspec-setup` skill in this change SHALL be listed in `run/findings.md` with the evidence from the run that proved it, and the final migration commit SHALL be made after the last fix, with the fixed skill.

#### Scenario: Fix precedes the migration commit
- **WHEN** a reader lists the branch's commits
- **THEN** each fix commit named in `run/findings.md` comes before the migration commit

### Requirement: Contract and risk verdicts
`run/findings.md` SHALL state whether the Single source contract leaves "provisional" on this run's evidence, or name the finding for a follow-up RFC, and SHALL record the "Lost customization" risk check on this repository: the exact match, what `run/dropped.diff` holds, and that every `kept` and `placement` row has a home.

#### Scenario: Verdicts recorded
- **WHEN** a reader opens `run/findings.md`
- **THEN** it has a Single source verdict with its evidence and a Lost customization check naming the exact match and the dropped diff
