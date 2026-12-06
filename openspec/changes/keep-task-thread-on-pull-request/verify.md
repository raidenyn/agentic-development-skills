# Verification Report

**Change**: `keep-task-thread-on-pull-request`
**Checked head**: `76b75a1719f2c22276f66a31e92fae1ca0ebb93d`
**Checked tree**: `587066e976d754bd75d2aa0cc648e421fead378e`
**Iteration**: `1`
**Verifier**: task thread (`task-run`, implement phase)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
items: 31, passed: 31, failed: 0
byType: change 2 passed, spec 29 passed
```

If any items failed, list id + issues:

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

20 checked, 0 unchecked.

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| `task-run-thread` | ✗ pending sync | The main spec lacks the ADDED requirements (care entry, care report, routing, care turn, fix attempts, bounded fixing, hand-started sessions, care from a wake, questions after archive). |
| `conductor-wake` | ✗ pending sync | The main spec still has the old answer order, no `care`/`phase-unknown`, and the `Apply instruction` requirement lacks `Phase:`. |
| `superspec-onboarding` | ✗ pending sync | The main spec still says "five rows"; the delta makes six. |

The finalize step 6 archives the change and syncs these deltas (`openspec/schemas/superspec/schema.yaml:568–575`), which is also design §6's "main spec at implementation".

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| Care entry line and order | §2: arming line → `pr-armed` + `; handed off.` → watch → report → `; watched and reported.` | "Care entry after arming" + its scenarios | None |
| Switch decision fence | §6: one `jq` fence, run twice, `read-head`/`wait`/`care`/`report-only` | "Switch decision fence" + scenarios | None |
| Half-done switch with a phase | §6: implement report matches `Launch key:` + `Phase: implement`, any `Head:`; rejudged same wake | "Half-done switch found for an implement report" + scenarios | None |
| Bounded fixing | §4–§5: 5 fixes per root cause, ledger in the PR body, policy row | "Fix attempts counted in the pull request body", "Bounded fixing in a conductor run", onboarding conductor rows | None |
| Waiting in care | §3: no `until: "checks"` watch; the standing `until: "merged"` covers waits | "Wait by ending the turn: pull request" (MODIFIED) | None |

**Drift warnings** (non-blocking):

- None

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt); `apply.md` is the only untracked file at the record.
- [x] Checked tree computed again after the checks equals the recorded one (`587066e976d754bd75d2aa0cc648e421fead378e`).

**Commit range** (if known): `204373631003113c42787db96c2d23f42d1db0c5..76b75a1719f2c22276f66a31e92fae1ca0ebb93d`

---

## Verification Report: keep-task-thread-on-pull-request

### Summary

| Dimension | Status |
|---|---|
| Completeness | 20/20 tasks; 26 delta requirements (17 task-run-thread, 8 conductor-wake, 1 superspec-onboarding) |
| Correctness | 26/26 ADDED/MODIFIED requirements mapped to implementation; fence scenarios covered by `judge.test.mts`, `switch-care.test.mts`, `reminder.test.mts`; task-run scenarios handled in the instruction text and reviewed in the PR (design §7) |
| Coherence | Design decisions followed; no drift found |

### Issues by Priority

1. **CRITICAL** (Must fix before archive): none
2. **WARNING** (Should fix): none
3. **SUGGESTION** (Nice to fix): none

**Final Assessment**:

All checks passed. Ready for the finalize artifact.

---

## Overall Decision

- [x] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [ ] ⚠️ PASS_WITH_WARNINGS
- [ ] ❌ FAIL

**Next step**:

Go on to the `finalize` artifact (`openspec instructions finalize --change keep-task-thread-on-pull-request`).

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact.
> - FAIL, code-fixable → fix, receipt (next iteration), verify again.
> - FAIL, artifact-level → fix the artifact, then the code, receipt, verify again.
> - FAIL, checked tree changed → commit or revert, receipt, verify again.
> - Iteration > 5 → stop and report.
