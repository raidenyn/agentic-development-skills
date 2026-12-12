## 1. Pass record per worktree

- [ ] 1.1 Integration tests first, in `tests/integrations/scripts/verify.test.mts`, without `VERIFY_CACHE_DIR`: two worktrees of one temp repo (its main checkout and a linked worktree) on different commits, where a turn-end pass in one leaves the other's plan unchanged and the record sits under each worktree's own `git rev-parse --git-dir`; and a removed worktree whose record exists before `git worktree remove` and is gone after it. They fail against the current code. The fixture passes `VERIFY_CHANGED_FILES`, `VERIFY_CACHE_DIR` and `VERIFY_NO_CACHE` explicitly.
- [ ] 1.2 `cacheDir` in `scripts/verify-cache.mts` resolves `--git-dir` instead of `--git-common-dir` (`VERIFY_CACHE_DIR` still wins). `runTests` in `scripts/verify.mts` creates the record folder before writing its results file there. Update the file's header comment and the `cacheDir` doc comment; the 1.1 tests pass.

## 2. An empty changed list from the gate selects nothing

- [ ] 2.1 Integration tests first: a new linked worktree whose gate list is empty runs no check, even after a `package.json` pass in the main checkout. With a fresh, empty record folder: a list holding `src/tool/a.mts` runs only what it selects; an empty list still runs a recorded unit that its own diff selects; and `VERIFY_CHANGED_FILES` unset, set to `''` or naming a missing file runs the full unit list; outside a git work tree, an empty list runs nothing and an unset one runs `FULL_CHECKS`.
- [ ] 2.2 In `scripts/verify.mts`, `changedFiles` returns `null` for an unset or empty variable or a missing file, and a small helper maps `null` → `null`, `[]` → `[]` and a list → `planner.plan(list, 'full')`; `recordedPlan`'s fallback and `plainPlan` both use it. `quickPlan` is unchanged. The 2.1 tests and the existing verify tests pass.

## 3. Spec, docs and proof

- [ ] 3.1 `AGENTS.md` names the per-worktree record (`<git dir>/verify-cache/`) instead of `<git common dir>/verify-cache/`.
- [ ] 3.2 Run `scripts/verify.mts` as a turn end in this worktree with an empty record folder and a phase file, once with the gate's `changed.txt` (only this branch's checks run) and once with an empty list (nothing runs), and keep both phase outputs for the PR; note there that the old shared `.git/verify-cache/` may be deleted once.
- [ ] 3.3 `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
