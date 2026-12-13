## Why

The verify command's pass record lives in the git common dir, so about 120 worktrees of one clone share
it. Each unit keeps only its newest pass snapshot. A worktree on another `main` commit therefore diffs
against a foreign tree, and that diff pulls in repo-global paths. Worktrees then keep overwriting each
other's record, and turn ends rerun almost every check. That full run is slow, and its load is the main
cause of the timing-test failures (#183). (Issue #182.)

## What Changes

**Where the pass record lives**
- From: `<git common dir>/verify-cache/`, shared by every worktree of the clone.
- To: `<git dir>/verify-cache/` of each worktree (`.git/worktrees/<name>/verify-cache/` for a linked one,
  `.git/verify-cache/` for the main checkout). `VERIFY_CACHE_DIR` still overrides it.
- Reason: a worktree's record must only describe that worktree's own tree.
- Impact: non-breaking. A linked worktree starts with an empty record, and `git worktree remove` deletes
  it. The old shared folder becomes the main checkout's own record, so nothing needs converting.

**An empty changed list from the gate**
- From: an empty `VERIFY_CHANGED_FILES` list plans the full check list, the same as no list.
- To: an empty list the gate supplied means nothing changed: a unit with no record does not run. Only a direct
  `node scripts/verify.mts` run with `VERIFY_CHANGED_FILES` unset still runs the full list.
- Reason: a new worktree must count as passing. Everything it inherits from `origin/main` counts as
  passed, so a gate turn end in a worktree with no changes runs nothing.
- Impact: non-breaking for hand runs; gate runs in clean worktrees get faster.

**Docs**
- `AGENTS.md` and the record's code comments name the per-worktree location. The PR tells the owner that
  the old shared `.git/verify-cache/` may be deleted once to drop its stale snapshots.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `code-quality-checks`: the pass record is kept per worktree, and an empty changed list from the gate
  plans nothing, while a missing list still plans the full list.

## Impact

- `scripts/verify-cache.mts` (`cacheDir`), `scripts/verify.mts` (`changedFiles`, `recordedPlan`,
  `plainPlan`) and their tests in `tests/integrations/scripts/verify.test.mts`.
- `openspec/specs/code-quality-checks/spec.md`, `AGENTS.md`.
- No change to `src/verify-gate/`, to the planner's repo-global paths, or to dependencies.
