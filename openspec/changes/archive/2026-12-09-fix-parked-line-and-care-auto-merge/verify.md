# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `fix-parked-line-and-care-auto-merge`
**Checked head**: `0ed4789abf1d748b814169675c79721471618c1b`
**Checked tree**: `6836e930d3c64248ddfc39cf29bad0693d80b343`
**Iteration**: `1`
**Verifier**: Claude Code (claude-opus-5-5), `openspec-verify-change` and the five checks

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
{"totals":{"items":31,"passed":31,"failed":0},"byType":{"change":{"items":2,"passed":2,"failed":0},"spec":{"items":29,"passed":29,"failed":0}}}
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]` (6 of 6)

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| conductor-wake | ✗ pending sync | 1 MODIFIED; the archive in this pull request syncs it |
| task-run-thread | ✗ pending sync | 4 MODIFIED, 2 ADDED; the archive in this pull request syncs them |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 | the reader accepts the line with or without the full stop | Parked items, "No final full stop" and "No reason" | none |
| D2 | off before a push and first of all for an unreviewed head, on at item 4 | Auto-merge off for an unreviewed head; Care turn | none |
| D2, resume routes | five steps before the hand-off | Hand-off only with auto-merge settled | none |
| D3 | the read-back decides, one retry, then ask | Auto-merge off for an unreviewed head, "Auto-merge cannot be turned off", "Merged meanwhile" | none |

**Drift warnings** (non-blocking):

- None

**Implementation**: all 7 ADDED or MODIFIED requirements are in `skills/project-conductor/references/run-github.md` (Parked), `skills/task-run/references/care-github.md` (Routing, A care turn) and `skills/task-run/SKILL.md` (Apply). `pnpm run check` exits 0; the three test files of the change give 211 pass, 0 fail.

**Warning**: the care scenarios are instructions an agent follows. The fence and its read-back run in tests, and the order of the steps is checked in the text, but no test runs a whole care turn. Only a conductor run shows that.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `cf0c800f..0ed4789a`

---

## Overall Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but: the care scenarios have no end-to-end test; ready for the finalize artifact
- [ ] ❌ FAIL

**Next step**:

The `finalize` artifact.
