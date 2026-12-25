# Verification Report

**Change**: `merge-gate-needs-a-source`
**Checked head**: `c7dd5a445001c00f4acec67680bada97a1c052b1`
**Checked tree**: `34d85af9c4fe4be363009cccd66284eba3253d1c`
**Iteration**: `1`
**Verifier**: Claude Opus 5.6, the session that applied the change

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
48 passed, 0 failed. The change has warnings about requirement texts over 500 characters.
```

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

4 of 4 boxes are ticked, each with its evidence reference.

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| `task-run-thread` | ✗ pending sync | 1 ADDED, 2 MODIFIED; synced at archive, in the same pull request |
| `board-onboarding` | ✗ pending sync | 1 MODIFIED |
| `rfc-design-direction` | ✗ pending sync | 1 ADDED |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| Checked where auto-merge is armed | Item 4 of a care turn | "Before it arms auto-merge or leaves it on"; `care-github.md` item 4 | none |
| New row is the last shipped row | Onboarding pairs earlier wordings by position | "Row shipped later" and "Earlier wording"; both tested in `onboarding.test.mts` | none |
| The question is the last message | An approval on GitHub must wake the thread | "Owner approves on the pull request while the question is open" | none |

**Drift warnings** (non-blocking):

- None

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `bcb1825f..c7dd5a44`

---

## 6. Project Checks

| Check | Required by | Result | Source |
|---|---|---|---|
| `pnpm run check` | `AGENTS.md`, Workflow step 2 | pass: each of its steps exited 0, 1454 integration tests | its steps run side by side after one build, after the record |
| `node scripts/skills.mts validate` | `AGENTS.md`, Workflow step 2 | pass: 19 skills, 0 errors | run after the record |
| `claude plugin validate .` | `AGENTS.md`, Workflow step 2 | pass, with the known warnings about plugin descriptions and authors | run after the record |

---

## Overall Decision

- [x] ✅ PASS — ready for the finalize artifact
- [ ] ⚠️ PASS_WITH_WARNINGS
- [ ] ❌ FAIL

**Next step**:

Write the finalize artifact per `openspec instructions finalize --change merge-gate-needs-a-source`.
