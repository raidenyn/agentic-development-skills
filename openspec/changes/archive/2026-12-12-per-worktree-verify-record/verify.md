# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `per-worktree-verify-record`
**Checked head**: `13bf3824063dae4303c7ec16e2a7bb5478fff0f2`
**Checked tree**: `5c0ee1d5f5524f46fd852ea9b374616716d6201a`
**Iteration**: `1`
**Verifier**: OpenCode session agent (implementation by `coder` subagents; all reviews by Opus, read-only)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
33 items: 33 passed, 0 failed (2 changes, 31 specs).
per-worktree-verify-record (change): valid, 0 issues.
```

The only issue entries are pre-existing WARNING-level "requirement text is very long" notes in unrelated specs (e.g. `board-onboarding`, `commit-validation`, `conductor-wake`); they do not fail validation and are not caused by this change.

If any items failed, list id + issues:

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

7 of 7 tasks complete.

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/<name>/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| code-quality-checks | ✗ pending sync | Delta has 2 ADDED and 2 MODIFIED requirements; archive applies it to `openspec/specs/code-quality-checks/spec.md`. MODIFIED headers match the main spec's requirement headings exactly. |

---

## 4. Design / Specs Coherence Spot Check

Spot-check whether decisions in `design.md` are reflected in the Requirements and
Scenarios in `specs/*.md`:

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1: record per worktree | `cacheDir` uses `git rev-parse --git-dir`; `VERIFY_CACHE_DIR` wins; `git worktree remove` deletes the record | ADDED "The verify gate keeps a pass record: per worktree" and its two scenarios | None |
| D2: no list vs empty list | `changedFiles` returns `null` for unset/empty/missing; `gatePlan` maps `null`→`null`, `[]`→`[]`; `quickPlan` unchanged | MODIFIED "full checks fallback" (incl. "An empty changed list from the gate") and ADDED "a new worktree" | None |
| D3: proof on real worktrees | integration tests without `VERIFY_CACHE_DIR`; two real turn-end runs with phase files | MODIFIED "keeps a pass record" and the new scenarios; `tests/integrations/scripts/verify.test.mts` and the kept phase files | None |

**Drift warnings** (non-blocking):

- None. The known gap for a missing `origin/main` is recorded and accepted in `design.md` Risks (fix belongs in `src/verify-gate/`, out of scope).

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `b4dcea5a..13bf3824` (9 commits)

`git status --porcelain` after the checks showed only the untracked `apply.md` (exempt). The checked tree recomputed to the same hash.

---

## Overall Decision

- [x] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [ ] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: `<list>`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: `<which>`

**Next step**:

Produce `finalize.md` per `openspec instructions finalize --change per-worktree-verify-record`. The delta spec is applied to the main spec at archive time. The PR body must carry the two phase outputs and the one-time note that the old shared `.git/verify-cache/` may be deleted.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - FAIL, checked tree changed → commit or revert what changed it, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
