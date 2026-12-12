## Context

`scripts/verify.mts` is this repository's verify command. The verify gate (`.agents/harness/verify-gate`)
runs it on edits, ticked tasks and turn ends. On every trigger it writes a changed list
(`<state dir>/changed.txt`) before it starts the command and passes its path in `VERIFY_CHANGED_FILES`;
`scripts/verify.mts` reads it for `task` and `turn-end`. The list is the diff against the
merge base with `origin/main` (`base` in `.agents/harness.json`), plus untracked files.

The pass record (`scripts/verify-cache.mts`) stores, per unit (test file, linted file or check), the
snapshot id of its newest pass, plus that snapshot's file hashes. `PassFilter.mustRun` skips a recorded
unit when the paths changed since its snapshot do not select it. A unit with no usable record asks a
fallback. On `task`/`turn-end` that fallback is "the gate's changed list selects it". Today `cacheDir`
puts the record in `git rev-parse --git-common-dir`, which every worktree of the clone shares.

Two observed problems (issue #182):

- The shared record. Each unit's snapshot is whatever tree passed it last, often a worktree on another
  `main` commit. The diff to it includes the `main` commits between the trees, which usually touch
  repo-global paths, so `PassFilter.planFor` gets `null` (full list) and the unit runs. Worktrees keep
  overwriting the shared entries, so the next worktree hits the same problem in turn.
- The empty list. With no record, the fallback plans the gate's list. `createPlanner().plan([], 'full')`
  goes through `quickPlan`, which returns `null` for an empty list in `full` mode, so an empty list from
  the gate runs every unit.

## Goals / Non-Goals

**Goals:**
- A worktree's checks depend only on that worktree's own tree and its own record.
- A new worktree with no changes runs no test or recorded check at a gate turn end. One changed file
  runs only what that file selects.
- A hand run without `VERIFY_CHANGED_FILES` still runs the full list.

**Non-Goals:**
- Changing the verify gate (`src/verify-gate/`), its changed-list computation or its own pass file.
- Changing which paths force a full run (`isGlobal`, `isKnown` in `scripts/affected.mts`).
- The timing tests (#183).
- Deleting or converting the old shared record automatically.

## Decisions

### D1: The record goes in the worktree's git dir

`cacheDir` asks `git rev-parse --path-format=absolute --git-dir` instead of `--git-common-dir`. For a
linked worktree that is `.git/worktrees/<name>/`, which `git worktree remove` and `git worktree prune`
delete. For the main checkout it is `.git/`, so the main checkout keeps the existing `.git/verify-cache/`
as its own record. Its stale snapshots only cost one extra run per unit, and they shrink as units pass
again and `PassStore.prune` drops unreferenced snapshots. `VERIFY_CACHE_DIR` still takes precedence.

*Alternative:* a per-worktree subfolder under the common dir. Rejected: a removed worktree leaves its
folder behind, and pruning it would need new code. *Alternative:* several snapshots per unit in a
shared record. Rejected: more code, and the cross-worktree overwrite would remain.

### D2: "No list" and "empty list" are told apart where the variable is read

`changedFiles` in `scripts/verify.mts` returns `string[] | null`: `null` when `VERIFY_CHANGED_FILES` is
unset or empty, or names a file that does not exist; otherwise the file's lines, possibly none. A
small helper turns that into the gate's plan: `null` stays `null` (full list); an empty list becomes `[]`
(nothing selected); a non-empty list goes to `planner.plan(list, 'full')`, unchanged. `recordedPlan`'s
fallback and `plainPlan` both use it. So an empty list from the gate plans nothing with a record and
without one, and a direct `node scripts/verify.mts` run without the variable plans the full list in both cases.
`node .agents/harness/verify-gate/cli.mjs run` goes through the gate and sets the variable, so it
follows the gate's changed list: in a clean worktree it now runs nothing.

`quickPlan` stays as it is. Its `null` for an empty `full` plan is still right for its own meaning ("no
changed paths to narrow by"). `PassFilter.planFor` already turns an empty diff into `[]` before it calls
the planner. Moving the rule into `quickPlan` would change `planChecks` for every caller, and the
hand-run case would need a separate signal anyway.

A missing file counts as no list, not as an empty list. The gate writes the file atomically before it
starts the command, so only a hand run with a wrong path can produce a missing file, and the safe
reading of that is a full run.

### D3: Proof by integration tests on real worktrees

The unit tests cannot start `git` (the `--import` preload blocks outside programs), so the proofs go in
`tests/integrations/scripts/verify.test.mts`, using its stub `node`/`pnpm`/`biome` and the existing
`recordedRepo` fixture style, but without `VERIFY_CACHE_DIR`:

- Two worktrees of one temp repo (its main checkout and a linked worktree), on different commits. A pass in one leaves the other's plan
  unchanged, and each record lies under its own `git rev-parse --git-dir`.
- A new linked worktree with an empty changed list from the gate runs nothing, even after a `package.json`
  pass in the main checkout. With a fresh record folder, a list with one changed file runs only that file's
  checks.
- A turn end with `VERIFY_CHANGED_FILES` unset still runs the full unit list.

The tests pass `VERIFY_CHANGED_FILES`, `VERIFY_CACHE_DIR` and `VERIFY_NO_CACHE` explicitly (`undefined` where
unset), because the gate runs them with its own values in the environment.

`runTests` writes its results file into the record folder. With per-worktree records, the folder can
be missing on a worktree's first run, so `runTests` creates it first. This is a defensive guard with no
test of its own: a recorded non-test check usually runs first and creates the folder.

Two real turn ends in this worktree show the effect on the live repository. Each runs `scripts/verify.mts`
with an empty record folder (a new worktree) and a phase file: once with the gate's `changed.txt`
(`<git dir>/agent-harness/verify-gate/changed.txt`) and once with an empty list. `cli.mjs run` passes no
phase file, and an already-filled record would only show cached lines. The PR quotes both.

## Risks / Trade-offs

- [First run in each existing worktree after the change has no record] → It falls back to that
  worktree's own diff against `origin/main`, which is exactly what the issue wants. A worktree whose diff
  holds a repo-global path runs everything once, then records.
- [A worktree that merges `main` to catch up sees `main`'s paths as changes] → Intended (issue "Known
  effect"). A merge that brings in `package.json` causes one full run.
- [An empty list from the gate when its base ref is missing] → Known gap, accepted. The gate's
  `changedFiles` (`src/verify-gate/lib/tree.mts`) throws on a failed diff, but when
  `git merge-base HEAD origin/main` fails (no `origin/main`), it silently diffs against `HEAD`. A branch whose
  changes are all committed then gets an empty list. Before this change that ran everything; after it, it
  runs nothing. The fix belongs in the gate, which is out of scope. CI's `pnpm run check` still checks every
  PR, and a worktree with `origin/main` (every worktree of this clone) is not affected.
- [The old shared record keeps stale snapshots in `.git/verify-cache/`] → It is now the main checkout's
  record and still works. The PR tells the owner it may be deleted once.

## Migration Plan

None needed: the record is a cache. Deploy is the merge. To roll back, revert the commit. Worktree
records left in `.git/worktrees/<name>/verify-cache/` are then simply ignored.

## Open Questions

None.
