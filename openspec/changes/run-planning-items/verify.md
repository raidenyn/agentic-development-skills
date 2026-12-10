# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `run-planning-items`
**Checked head**: `17893e3b74bd409f0e02830d3103784786126b76`
**Checked tree**: `62eec5ce7aee822affd824eea6c85cafaad281c8`
**Iteration**: `1`
**Verifier**: OpenCode session (subagent-driven-development apply)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
31 items, 31 passed, 0 failed (2 changes, 29 specs). Warnings (long requirement text) on 7 items:
board-onboarding (1), conductor-wake (21), hooked-rules-delivery (3), run-planning-items (16),
superspec-onboarding (1), task-run-thread (17), telemetry-guidance (4).
```

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

All 19 of 19 checkboxes are `- [x]`.

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/run-planning-items/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| conductor-phase-stop | ✗ pending sync | `item-closed` added to the run mark and the handed-off scenario; finalize syncs on archive |
| conductor-wake | ✗ pending sync | planning items started, instruction, report-only Judge, Settle and Restart; finalize syncs on archive |
| superspec-onboarding | ✗ pending sync | the policy now holds nine conductor-run rows; finalize syncs on archive |
| task-run-thread | ✗ pending sync | item run, `item-closed`, owner points, `item-run.md`; finalize syncs on archive |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1/D2 Ready filter and branch type | drop `planning`, `chore` for Planning | conductor-wake "Planning items are started as item runs", "Claimed planning item" | none |
| D3 planning instruction | new `### Planning`, Start's field lines, own attempt paragraph | conductor-wake "Planning instruction" and its three scenarios | none |
| D4 Judge `report-only item-run` | route before the item checks; Stuck passes it | conductor-wake "Item run reports are reported only" | none |
| D5 Settle closed item run | re-read the issue only for Planning; any close reason settles; no branch deletion | conductor-wake "Settle a closed item run" | none |
| D6 Restart only in plan | Planning branch in the resume fence; the planning instruction | conductor-wake "Restart an item run" | none |
| D7 `item-closed` | `HANDOFFS`, `Handoff`, tests, docs, tool 0.11.0 | conductor-phase-stop "Run mark … reading the file" and "Handed off" | none |
| D8 item run | `item-run.md` steps 1–11, `task-run` edits | task-run-thread "Item run" and its siblings | none |
| D9 owner points | one action per point | task-run-thread "Breakdown owner points in a conductor run" | none |
| D10 policy rows | three rows, identical files | superspec-onboarding "conductor run rows" (nine rows) | none |

**Drift warnings** (non-blocking):

- None.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `c71eaa72..17893e3b` (implementation `957dd3a5`, task ticks `957dd3a5`, whole-branch fix `bb21a8ce`, apply receipt `17893e3b`).

Checks: `pnpm run check` passed 1249/1249 on the final head after one retry (the unrelated load-sensitive `verify-gate/telemetry.test.mts` "stalled receiver" case failed once under load, passed alone 18/18, and the full rerun passed); `node scripts/skills.mts validate` 0 errors; `claude plugin validate .` passed; `openspec validate --all` 31/31.

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: `openspec validate` warnings for long requirement text on 7 items (existing style across the specs); ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: none

**Next step**:

Run the `finalize` artifact (`openspec instructions finalize --change run-planning-items`).

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - FAIL, checked tree changed → commit or revert what changed it, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
