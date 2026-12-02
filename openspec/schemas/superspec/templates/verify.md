# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.

**Change**: `<change-name>`
**Verified at**: `YYYY-MM-DD HH:mm`
**Iteration**: `<integer; copy from apply.md>`
**Verifier**: `<who / which agent>`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [ ] All items `"valid": true`

**Result**:

```text
<paste openspec validate --all output summary>
```

If any items failed, list id + issues:

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [ ] All `- [ ]` have been changed to `- [x]`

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
| — | ✓ synced / ✗ pending sync / N/A | — |

---

## 4. Design / Specs Coherence Spot Check

Spot-check whether decisions in `design.md` are reflected in the Requirements and
Scenarios in `specs/*.md`:

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| — | — | — | — |

**Drift warnings** (non-blocking):

- <list if any; otherwise write "None">

---

## 5. Implementation Signal

- [ ] No unstaged files in the worktree (this change's `apply.md`, `verify.md` and `tasks.md` are exempt)

**Commit range** (if known): `<from-sha>..<to-sha>`

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, warning or unverified check; ready for the finalize artifact
- [ ] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: `<list>`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate` or uncommitted code: `<which>`

**Next step**:

<describe the next action>

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
