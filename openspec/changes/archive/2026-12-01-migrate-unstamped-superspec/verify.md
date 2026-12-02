# Verification Report

**Change**: `migrate-unstamped-superspec`
**Verified at**: `2026-12-01 17:15`
**Iteration**: `1`
**Verifier**: `subagent-driven-development / openspec-verify-change`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
$ openspec validate --all --json
22 items, 22 passed, 0 failed (exit 0)
```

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

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/<name>/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| `superspec-migration` | ✗ pending sync | `MODIFIED` "Update preflight" points an unstamped copy to migrate, plus eight `ADDED` requirements (discoverability, preflight, plan, fork wins, rules outside the copy, reminder rewrite-or-delete, policy/reminder install, checks/report/commit). The Purpose was edited directly in `openspec/specs/superspec-migration/spec.md`; finalize syncs the requirements. |
| `superspec-onboarding` | ✗ pending sync | `MODIFIED` "Existing schema kept" points an unstamped copy to migrate; the Purpose was edited directly. Finalize syncs the requirement. |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 seven marked blocks | `prepare`, `plan`, `apply`, `record`, `report`, `commit`, `undo`, POSIX `sh` | Migrate preflight, Migration plan, Fork wins, checks/report/commit | None |
| D2 work area and preflight | `superspec-migrate/` state; nothing written before apply; dirty targets stop | Migrate preflight; Migration plan | None |
| D3 plan and dropped diff | `unchanged/replaced/added/removed`, `exact-match`, `dropped.diff` | Migration plan; report's dropped section | None |
| D4 rules outside the copy | read the named places; duplicate/contradiction/placement with a recommendation; wait for answers; `kept` | Superspec rules outside the schema copy | None |
| D5 reminder | rewrite to a pointer, or delete when the reminder's triggers cover the rule; own-runtime branch keeps an existing reminder | Restating hooked rule becomes a reminder; Policy and reminder after migrate | None |
| D6 apply/record/report/commit/undo | stamp, manifest, report hash, pathspec commit, pre-commit undo, recoverable record refusals | Migration checks, report and commit; Fork wins | None |

**Drift warnings** (non-blocking):

- None. The final fix wave brought spec, design, plan and prose to the same rewrite-or-delete rule, and step 5 now covers deleted rule-file paths.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree
- [ ] All related commits have been pushed — finalize pushes the branch
- [x] Full gate passed on the final tree: `pnpm run check` 791/791, `node scripts/skills.mts validate` 11/0, `claude plugin validate .` passed, `openspec validate --all --json` 22/22
- [x] Focused extracted-block suite: `migrate.test.mts` 16/16, including one end-to-end flow under `sh`
- [x] Recorded fixture run in `run/` exercises duplicate, placement and kept rules, the doc rule's schema-copy edit, the reminder install, and the own-runtime reminder

**Commit range** (if known): `e226d7d9..7f589652`

---

## Overall Decision

- [ ] ✅ PASS — ready to proceed via /opsx:continue to the finalize artifact, then /opsx:archive
- [x] ⚠️ PASS WITH WARNINGS — the delta specs sync and the push happen in finalize; no code issue
- [ ] ❌ FAIL — return to the failed artifact, fix, then re-run verify

**Next step**:

Proceed to the finalize artifact once the owner approves the merge and push.
The delta specs are intentionally pending: finalize merges the worktree into
`feat/openspec-ff-issue-112`, pushes it, syncs the specs, and archives the
change. Two non-blocking notes: the pre-apply dirty-path check is prose, so
`record`'s refusal is the tested backstop; and the manual-restore correction was
a controller adjudication after the single final re-review, covered by the prose
and the full gate but not by a second review wave.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → `/opsx:continue` advances to the finalize
>   artifact, which executes the git-side closeout directly (merges
>   worktree → feature branch, pushes to update existing PR, posts
>   code-reviewer onboarding comment). The skill
>   `superpowers:finishing-a-development-branch` is an escape hatch for
>   non-canonical flows. Then `/opsx:archive` once finalize.md exists.
> - FAIL with items fixable by code change → return to the apply artifact
>   and re-run `/opsx:apply`, then re-run `/opsx:verify` — this overwrites
>   both apply.md and verify.md with the next iteration.
> - FAIL with artifact-level items → fix the offending artifact, then
>   re-enter apply.
> - Iteration > 5 → stop the loop and report to the user.
