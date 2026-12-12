## ADDED Requirements

### Requirement: The verify gate keeps a pass record: per worktree
Unless `VERIFY_CACHE_DIR` is set, each worktree of a clone SHALL have its own pass record under its own `git rev-parse --git-dir`, and a run SHALL NOT read or write another worktree's record, so that one worktree's passes never change which checks another worktree runs.

#### Scenario: Two worktrees on different commits
- **WHEN** two worktrees of one clone (for example the main checkout and a linked worktree) sit on different commits, and a turn end passes in the first
- **THEN** the pass is recorded under the first worktree's git dir only, and the second worktree's next turn end plans the same checks as before that pass

#### Scenario: A removed worktree
- **WHEN** a linked worktree is removed with `git worktree remove`
- **THEN** its pass record is removed with it

### Requirement: The verify gate skips checks that already passed: a new worktree
A new worktree with no pass record SHALL count as passing: everything it shares with the gate's base SHALL count as passed, and only the paths of the gate's changed list SHALL select checks.

#### Scenario: A new worktree with no changes
- **WHEN** a gate turn end runs in a new worktree with no pass record and an empty changed list
- **THEN** it runs no test and no recorded check

#### Scenario: A new worktree with one changed file
- **WHEN** a gate turn end runs in a new worktree with no pass record and the changed list holds only `src/tool/a.mts`
- **THEN** it runs only the checks `src/tool/a.mts` selects

## MODIFIED Requirements

### Requirement: The verify gate runs the checks: full checks fallback
It SHALL fall back to `FULL_CHECKS`, including `pnpm run check`, when a path is unknown or repo-global, and when a full run has no changed list: `VERIFY_CHANGED_FILES` unset, empty, or naming a file that does not exist. A changed list the gate supplied that holds no path SHALL select no check. With a pass record (Requirement: The verify gate skips checks that already passed), it SHALL run `FULL_CHECKS` as their parts instead, so that each part can be skipped.

#### Scenario: Unknown path falls back
- **WHEN** a path is unknown or repo-global
- **THEN** it falls back to `FULL_CHECKS`, including `pnpm run check`

#### Scenario: A run by hand without a changed list
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and `VERIFY_CHANGED_FILES` unset, with or without a pass record
- **THEN** it runs every check of the full list that the pass record does not skip

#### Scenario: An empty changed list from the gate
- **WHEN** the verify command runs with `VERIFY_TRIGGER=turn-end` and `VERIFY_CHANGED_FILES` names an existing empty file
- **THEN** a check with no usable record does not run

### Requirement: The verify gate keeps a pass record
Inside a git work tree, `scripts/verify.mts` SHALL keep a pass record in `<git dir>/verify-cache/` of the worktree it runs in, or in `VERIFY_CACHE_DIR` when set. A unit is one test file, one file named in a Biome check, or one other check. Each run SHALL first snapshot the SHA-1 of every tracked or untracked, not ignored file and the Node version, and SHALL record each unit that passes against that snapshot.

#### Scenario: A failing test file
- **WHEN** a unit run fails in `src/tool/b.test.mts` and passes in `src/tool/a.test.mts`
- **THEN** only `src/tool/a.test.mts` is recorded, and the next run runs `src/tool/b.test.mts` and not `src/tool/a.test.mts`
