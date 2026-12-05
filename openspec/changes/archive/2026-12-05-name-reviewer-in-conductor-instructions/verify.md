# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `name-reviewer-in-conductor-instructions`
**Checked head**: `1ae2760867f7410e280a60d7639c5660da1b88a8`
**Checked tree**: `3e0881476fc9ba0745bcd8544be8f7e41c33a0e2`
**Iteration**: `1`
**Verifier**: Claude Opus 5.5 (session), `openspec-verify-change`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
28 items, 28 valid, 0 invalid (run after the record). The change also passes `openspec validate name-reviewer-in-conductor-instructions --strict`.
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]` (progress 5 of 5, 0 remaining)

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| conductor-wake | ✗ pending sync | ADDED "Instruction reviewer sentence", MODIFIED "Apply instruction: leading command"; finalize syncs |
| task-run-thread | ✗ pending sync | ADDED "Reviewer sentence is the owner's instruction", "Owner's words win over the reviewer sentence", "A newer conductor sentence replaces an older one"; finalize syncs |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| Sentence on the first line | after the command, start appended, apply after `.` | conductor-wake "Instruction reviewer sentence", "Apply instruction: leading command" | none |
| Left out for `none` | missing line or written `none` | both conductor-wake scenarios "No review cell" and the apply first-line scenario | none |
| Scoped to the phase, owner wins | phase scopes; owner's own line wins, also an earlier one | task-run-thread first two requirements | none |
| Field stays | `Review model:` still feeds the run mark | task-run-thread "Reviewer sentence is the owner's instruction" | none |

Implementation mapping:
- conductor-wake "Instruction reviewer sentence" → `skills/project-conductor/references/run-github.md:1197` (placeholders, null or `none` empty, never resolved) and `:1212` (`…design approval.<start review sentence>`).
- conductor-wake "Apply instruction: leading command" → `run-github.md:1236` (`<c>openspec-apply-change <change> within <c>task-run<apply review sentence>`); `Launch key:` and `Head:` lines unchanged.
- task-run-thread (all three) → `skills/task-run/SKILL.md:30` (Reviewer rule) and `:22` (`Review model` row).

**Drift warnings** (non-blocking):

- `skills/task-run/SKILL.md:30` adds "In a schema whose Review rule has no owner's instruction step, follow the sentence as written."; the task-run-thread delta has no requirement or scenario for it (whole-branch review round 2, low, left as found).
- Scenario coverage not verified by automated tests: the change is skill text with no test harness for instruction texts. Each scenario was checked by hand against the filled templates (implementer report, task review, whole-branch review).

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (only this change's `apply.md` and `brainstorm.md`, both exempt)
- [x] Checked tree computed again after the checks equals the recorded one (`3e0881476fc9ba0745bcd8544be8f7e41c33a0e2`)

**Commit range** (if known): `3a01fda6..1ae27608`

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: `older-schema fallback without a delta scenario; scenario coverage checked by hand, not by tests`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: `<which>`

**Next step**:

The finalize artifact.
