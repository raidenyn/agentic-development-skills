## Context

`superspec-setup` has one mode, onboard. It copies `openspec/schemas/superspec/` from `raidenyn/superspec` and writes
the install stamp `.superspec-source.yaml` (`source`, `ref`, `commit`, `installed`). An existing folder is kept.
The RFC fixes the approach to "instructions run with `git`, `openspec` and `diff`, no tool" and freezes the stamp,
folder, name and `version` contract. The owner approved the design in `brainstorm.md`.

## Goals / Non-Goals

**Goals:** update a stamped copy by a three-way merge; ask about every contradiction; check the merged files make
sense; report every change; one revertible commit.

**Non-Goals:** unstamped copies and files outside the schema folder (next task); changes to the fork or the
templates; a shipped tool; file mode changes (the schema holds only plain text files).

## Decisions

### D1 A reference file with marked shell blocks
The mode lives in `references/update.md`, since `SKILL.md` has 305 of about 500 lines. Seven bash blocks, each
starting with a marker comment (`# update:prepare`, `merge`, `apply`, `snapshot`, `report`, `commit`, `undo`), do the
mechanical work; prose between them holds the judgment. The markers let the integration test run exactly the text the
agent runs.

### D2 Work area inside `.git`
`$(git rev-parse --git-dir)/superspec-update/` holds `src/` (a full clone, so the stamp's commit is available),
`base/`, `ours/`, `theirs/`, `result/`, `status`, `answered`, `applied`, `head`, `date` and `theirs-commit`.
The three versions are written from Git's stored blobs (`ls-tree`, `cat-file`), `ours` from `HEAD`, so line-ending,
filter and export rules cannot make versions differ. `prepare` also stops when the stamp's commit is not an
ancestor of `main`, since that would apply a rewind as an update. State survives the shell
calls and an owner question, is per worktree, and is never committed. The repository changes only in `apply`.

### D3 File-by-file merge
Each path in any version is classified as `unchanged`, `same-on-both`, `from-fork`, `from-ours`, `merged`,
`conflict` or `contradiction` (all three differ and one is missing). `git merge-file --diff3` does the line merge.
`status` appears only when the merge finished, and a second merge refuses: `prepare` is the one restart, and it drops
every answer, so no answer or resolution is lost unnoticed.
Alternatives: `git merge` in a scratch repository (more setup, rename guessing); a merge by hand (changes can be
lost unseen).

### D4 Contradictions and neighboring edits
A `conflict` block where no line was changed by both sides is two one-sided changes: keep both and report both.
Any other block, and every `contradiction` path, is asked with both versions and a recommendation. `apply` refuses
to run while a conflict marker is left or a `contradiction` path is not listed in `answered`.

### D5 Consistency check
A line merge can produce a file that reads wrong. After resolving, the agent reads every file that was merged or
keeps a local edit (`merged`, `conflict`, `from-ours`, `same-on-both`, an answered `contradiction`), as a whole and
against the files it names: contradicting or repeated rules, references to something that no longer exists, broken
step order, leftover markers. A finding is asked, never fixed silently, and reported as `contradiction` or
`duplicate`.

### D6 Report
`openspec/superspec-updates/<YYYY-MM-DD>-<fork commit, 7>.md`: a header (source, base and how it was found, fork
commit, consistency check) and a table with `Source file`, `Change`, `Kind`, `Destination file`, `Owner's answer`,
one row per change. A file survives a squash merge; a commit body may not. Outside the schema folder, so it is
never merged as a local edit.

### D7 One commit
`apply` refuses when the folder changed since `prepare` (committed or not), or an ignore rule would leave a result file
or the report out of the commit. It rewrites only changed files. The diff is shown with `git diff --no-index`, which leaves the index alone. The `undo` block
restores the folder and removes the report, only after `apply`; it serves a rejected result and a failed check. The commit uses a pathspec over the schema
folder and the report, so staged work elsewhere stays out. Subject:
`chore: update the Superspec schema to <7>`.

## Risks / Trade-offs

- [The source named in a stamp is untrusted] → it is cloned after `--`, only regular files are accepted, nothing
  from it is executed, and the owner sees the diff before the commit.
- [`git revert` refuses while other changes are staged] → the skill says to commit or unstage them first.
- [Rows per change are judged by the agent] → the status list names every changed file, and each must have a row.
- [The consistency check is judgment, not a test] → it names what to look for and what to read, and its findings
  reach the owner.

## Migration Plan

Additive; onboard's fresh install is unchanged. Rollback is reverting the pull request. A user's update is one
commit they can revert.

## Open Questions

None.
