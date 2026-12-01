# Brainstorm: update a stamped Superspec from the fork

Input: [issue #111](https://github.com/raidenyn/agentic-development-skills/issues/111), under the accepted RFC
`openspec/design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md` (M2).

Status: approved by the owner on 2026-12-01.

## Design Summary

### Intent

`superspec-setup` can only onboard. An installed schema copy never receives the fork's later changes, and
replacing the folder would lose the repository's edits. An update mode brings a stamped copy to the fork's current
`main` by a three-way merge: every one-sided change is taken, every contradiction is asked, the owner sees the diff
and a report, and the result is one revertible commit with a new stamp.

### Versions

| Version | Content |
|---|---|
| base | `openspec/schemas/superspec/` at the stamp's `commit` in the stamp's `source` |
| ours | the repository's committed copy |
| theirs | the same folder on `main` of the stamp's `source` |

The stamp file itself is not merged.

### Flow

1. **Preflight.** Stop and write nothing when: there is no stamp (the copy needs migration); the schema folder has
   uncommitted, untracked or ignored files (a revert could not restore them); the source cannot be cloned; the base
   commit is not 40 hex characters or is not in the source; any of the three versions holds something other than
   regular files. When `main` is the stamp's commit, report "already up to date" and make no commit.
2. **Work area.** `base/`, `theirs/` and `result/` live under `$(git rev-parse --git-dir)/superspec-update/`, so
   they survive between shell calls and are never committed. Nothing in the repository changes until step 5.
3. **Mechanical merge**, for every path in any of the three versions:
   - ours equals theirs: take it;
   - ours equals base: take theirs, including a deletion;
   - theirs equals base: take ours, including an addition or deletion;
   - all differ and all three files exist: `git merge-file` into `result/`;
   - all differ otherwise (modified on one side and deleted on the other, or added differently on both):
     contradiction.
4. **Resolve and check.**
   - A conflict block where no line was changed by both sides (neighboring edits): keep both and report both.
   - A real contradiction: show both versions and a recommendation, and wait for the owner's answer.
   - **Consistency check**, after the merge: read each file that went through `git merge-file` or keeps a local
     edit, as a whole and against the files it points to. Look for leftover conflict markers, rules that
     contradict each other, a rule stated twice, references to a step, name or file that no longer exists, and
     broken step order or numbering. A finding is never fixed silently: show it with a recommendation, ask, and
     report it as a `contradiction` or `duplicate` row.
5. **Apply.** Copy `result/` over the schema folder (including deletions) and rewrite the stamp's `commit` and
   `installed`.
6. **Checks.** `openspec schema validate superspec`, onboard's Superpowers-name check, `openspec validate --all`.
   A failure leaves the result uncommitted, shows the output and stops.
7. **Review and commit.** Show the report and `git diff`, then commit only the schema folder and the report, with a
   pathspec so other staged work stays out.

### Report

Committed with the update as `openspec/superspec-updates/<YYYY-MM-DD>-<fork commit, 7 characters>.md`:

```markdown
# Superspec update <YYYY-MM-DD>

- Source: <url>
- Base: <40-hex> (install stamp)
- Fork commit: <40-hex>
- Consistency check: <files read>, <number of findings>

| Source file | Change | Kind | Destination file | Owner's answer |
|---|---|---|---|---|
```

One row per change. Kinds: `taken from ours`, `taken from the fork`, `same on both sides`, `contradiction`,
`duplicate`, `placement` (the last is for the migration task).

### Goals

- Update a stamped copy without losing a local edit, in one commit that `git revert` undoes.
- Name update in the skill's description, "When to use" and the `README.md` row; only migration stays "to come".

### Non-goals

- Unstamped copies and files outside the schema copy (the next task).
- Changing the fork, the policy template or the reminder template.
- A shipped tool or script; the skill holds short inline commands only.

### Constraints

- Instructions run with `git`, `openspec` and `diff` (RFC). No new dependencies.
- The stamp shape and the folder, name and `version` contract are frozen.
- `SKILL.md` stays under about 500 lines; the description starts with "Use when" and is at most 1024 characters.

Refinements from review (details in `design.md`): versions are read from Git's stored blobs; a second merge refuses;
an undo block; stops for ignored result files, a rewound fork and an already failing `openspec validate --all`.

## Alternatives Considered

### Alternative A: file by file with `git merge-file`
- **Approach**: classify every path in the three versions; merge files changed on both sides.
- **Pros**: each file's outcome is visible; little setup.
- **Cons**: added and removed files need explicit rules.
- **Chosen.**

### Alternative B: `git merge` in a scratch repository
- **Approach**: commit base, branch ours and theirs, merge.
- **Pros**: Git handles added and removed files.
- **Cons**: more setup; may guess renames.
- **Why not chosen**: more machinery than A and less visible per file.

### Alternative C: the agent merges by hand
- **Approach**: read the two diffs and edit a copy.
- **Pros**: shortest instructions.
- **Cons**: a change can be lost with nothing to show it.
- **Why not chosen**: no mechanical guarantee that every change was carried over.

## Agreed Approach

A, with guidance in the skill to check the logical consistency of the files after the mechanical merge (owner).

## Key Decisions

| Decision | By |
|---|---|
| Merge file by file with `git merge-file` | owner |
| Check logical consistency after the mechanical merge | owner |
| The check covers merged files and files keeping a local edit; findings are asked, never silently fixed | proposed, owner approved |
| Neighboring edits that git marks as conflicts are both kept | proposed, owner approved |
| Report is a committed file under `openspec/superspec-updates/`, so it survives a squash merge | proposed, owner approved |
| Instructions go in `references/update.md`; `SKILL.md` (305 lines) links to it | proposed, owner approved |
| An integration test runs the skill's merge commands against a temporary local fork | proposed, owner approved |
| A fork that moved without changing the schema folder still gets a new stamp, a report and a commit | proposed, owner approved |

## Open Questions

None.
