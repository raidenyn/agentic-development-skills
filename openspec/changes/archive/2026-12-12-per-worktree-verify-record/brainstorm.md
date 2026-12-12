## Design Summary

Source: issue #182, which is the task file and the design approval. Nothing it settles was asked again.

Today `scripts/verify.mts` keeps its pass record in `<git common dir>/verify-cache/` (`cacheDir` in
`scripts/verify-cache.mts`), so every worktree of the clone shares one record. Each unit keeps only the
snapshot of its newest pass, so worktrees on different `main` commits overwrite each other's record.
Each worktree then diffs against a snapshot from another tree. That diff often holds repo-global paths
(`package.json`, `.github/**`), and those paths make the planner ask for a full run.

The change:

1. **Record per worktree.** `cacheDir` resolves `git rev-parse --path-format=absolute --git-dir` and
   no longer uses `--git-common-dir`. `VERIFY_CACHE_DIR` still wins. A linked worktree's git dir is
   `.git/worktrees/<name>/`, so `git worktree remove` deletes the record along with it. The main checkout's
   git dir is `.git/` itself, so its record stays at `.git/verify-cache/`, the same path the shared
   record used.
2. **A new worktree counts as passing.** A unit with no record already falls back to the gate's
   changed list (`recordedPlan`'s `fallback`). The gap: the gate always writes `changed.txt` and sets
   `VERIFY_CHANGED_FILES`, but an empty list goes through `planner.plan([], 'full')`, and `quickPlan` maps
   that to `null`, the full list. The fix tells "the gate gave an empty list" (nothing changed: plan `[]`)
   apart from "no list was given" (`VERIFY_CHANGED_FILES` unset: a hand run, full list). It lives in
   `scripts/verify.mts`, where the variable is read. `quickPlan` stays as it is, because its other callers
   (`planChecks`, `PassFilter.planFor`) handle the empty case themselves.
3. **Spec.** Change the "keeps a pass record" requirement from "shared by every worktree of the clone"
   to per worktree. Change the full-checks fallback to say that only a missing list means a full run.
   Add scenarios for a new worktree with no changes, for an empty list the gate gave, and for two
   worktrees that no longer affect each other.
4. **Docs and owner note.** Update the record path in `AGENTS.md` and the header comment of
   `verify-cache.mts`. Tell the owner (in the PR) that the old shared `.git/verify-cache/` holds stale
   snapshots from every worktree. Once this ships it is the main checkout's own record, and the owner
   may delete it once.

Out of scope, as the issue says: `src/verify-gate/`, the list of repo-global paths, and the timing tests.

## Alternatives Considered

### Alternative A: Per-worktree record keyed inside the shared folder
- **Approach**: Keep `<git common dir>/verify-cache/`, but add a subfolder per worktree (keyed by the
  worktree path or git dir).
- **Pros**: One place to inspect every record.
- **Cons**: A removed worktree leaves its folder behind. Pruning it needs a new cleanup step.
- **Why not chosen**: The issue asks that `git worktree remove` take the record away. The git dir
  already gives that for free.

### Alternative B: Keep the shared record, but keep several snapshots per unit
- **Approach**: Each unit keeps the last N snapshots it passed on. A run picks the snapshot closest to
  its own tree.
- **Pros**: Passes can still be reused across worktrees.
- **Cons**: More complex record and pruning code. The closest snapshot can still be many `main`
  commits away. The overwrite race stays.
- **Why not chosen**: Its complexity solves a problem the issue avoids: a new worktree already counts
  as passing through the gate's diff against `origin/main`.

### Alternative C: Fix the empty-list gap in `quickPlan`
- **Approach**: Make `quickPlan([], 'full')` return `[]`, and have a hand run pass `null` explicitly.
- **Pros**: Matches the issue's pointer to `quickPlan`.
- **Cons**: It changes what `planChecks([], 'full')` returns for every caller. `plainPlan` would also need
  a separate "no list" path anyway.
- **Why not chosen**: Only `scripts/verify.mts` knows whether the gate gave the list. Deciding there
  keeps the planner's contract unchanged.

## Agreed Approach

The issue's approach: the record goes in each worktree's own git dir. The empty-list gap is closed
where `VERIFY_CHANGED_FILES` is read, using the "an empty list from the gate" vs "no list" split
(not Alternative C). The same rule applies to `plainPlan` (no git work tree), so an empty list from the
gate never means "everything" there either.

## Key Decisions

- `cacheDir` uses `--git-dir`; `VERIFY_CACHE_DIR` keeps its precedence.
- `changedFiles` in `scripts/verify.mts` returns `null` when `VERIFY_CHANGED_FILES` is unset or names no
  existing file. It returns the (possibly empty) list when the file exists. The gate always writes the file
  before it starts the command, so a missing file can only come from a hand run, and the safe reading of
  that is a full run.
- An empty list from the gate plans nothing, for `recordedPlan` and `plainPlan` alike.
- No migration of the old shared record: it is a cache. The main checkout simply keeps using it, and
  every linked worktree starts with an empty record, which counts as passing through its own diff.
- Proof: integration tests in `tests/integrations/scripts/verify.test.mts` (two worktrees of one repo
  with no `VERIFY_CACHE_DIR`; a new worktree with an empty list from the gate; a hand run with no list),
  plus one real gate run's phase output in this worktree.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — only `code-quality-checks` is modified
- No breaking spec change: holds — requirements are modified, none removed or renamed; only this repo's own verify command changes, in the direction the owner asked for
- No migration: holds — the record is a cache; the old shared folder is left in place and becomes the main checkout's record, with nothing to convert
- Small work (8 or fewer checkboxes): holds — about 6 tasks expected
- No sensitive area: holds — no security, permissions, money or irreversible action; no new dependency; no contract change
Re-check: holds
Batched review: 3 rounds, clean

## Decided without you

- Review mode: batch (criteria).
- Re-check: holds
- Batched review: 3 rounds, clean
- Batched review lows fixed: test env set explicitly; real-run proof uses an empty record and a copied `changed.txt`; the new-worktree test commits `package.json` first so it guards the per-worktree record; `cli.mjs run` now follows the gate list (documented in `AGENTS.md`).
- Reviewer: opus for all reviews (owner instruction: "Use Opus for review.")
- The empty-list fix lives in `scripts/verify.mts` (`changedFiles` returns `null` when the variable is unset), not in `quickPlan`, which the issue named as a starting point; the planner's contract stays as it is.
- The same empty-list rule applies outside a git work tree (`plainPlan`).
- A `VERIFY_CHANGED_FILES` that names a missing file counts as no list (full run), the safe side.
- Known gap accepted (batched review round 1): when `git merge-base HEAD origin/main` fails, the gate silently diffs against `HEAD`, so a branch with only committed changes gets an empty list and now runs nothing at turn end. The fix belongs in `src/verify-gate/`, which is out of scope; CI's `pnpm run check` still covers every PR (design.md, Risks).
- `runTests` creates the record folder before writing its results file, because a missing per-worktree folder is now common (batched review round 1).
- Owner note: the old shared `.git/verify-cache/` is now only the main checkout's record; it may be deleted once (`rm -rf "$(git rev-parse --git-common-dir)/verify-cache"`) to drop the other worktrees' stale snapshots.
- Apply reviews: Opus for the three task reviews and every whole-branch round (owner instruction). All task reviews clean. Whole-branch round 1: 0 critical, 0 high, 4 low, all fixed in the fix wave (AGENTS.md wording, two test comments, setup inside `try`, `verify.mts` header). Round 2: all findings addressed, 0 critical, 0 high, 2 low deferred (AGENTS.md still slightly overstates for a recorded unit with an empty list; inline `type TempRepo` import style).
- Head review: 1 round (Opus, read-only), 0 critical, 0 high, 2 low, outcome clean; reviewed head `62d52ba3`. Lows deferred: `scripts/verify.mts` header says "only a missing list … runs everything" (a repo-global or unknown path also does), and `gitDirOf`'s comment says "of a linked worktree" though it works for any repo.

## Open Questions

None.
