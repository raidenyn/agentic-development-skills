# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `restart-dead-or-stuck-thread`
**Checked head**: `d91adbbcafdd0a848be3de87bd20e1c2935e8b69`
**Checked tree**: `1db46627f2064af46e63cacd79a6945f2d6909c5`
**Iteration**: `1`
**Verifier**: `OpenCode (DeepSeek V4.1 Flash), openspec-verify-change`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
exit 0; 31 items checked, 31 valid, 0 invalid
includes: restart-dead-or-stuck-thread change valid=true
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

12 of 12 tasks complete.

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/<name>/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| `conductor-wake` | ✗ pending sync | 7 ADDED and 17 MODIFIED requirements; archive sync applies them. |
| `task-run-thread` | ✗ pending sync | 1 ADDED requirement: Restarted attempt: apply instruction. |

Pending sync is expected before `archive`; the delta content is valid and implemented.

---

## 4. Design / Specs Coherence Spot Check

Spot-check whether decisions in `design.md` are reflected in the Requirements and
Scenarios in `specs/*.md`:

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 | Dead restarts in Repair; `dead.txt` and `restarted.txt` in Advance/Slots | Wake order, Repair results, Parallel limit, Answer order | None |
| D3 | Stuck judged after Advance; skip open reports; last activity, pending request and failed-turn order | Stuck threads, Stuck threads: reports come first | None |
| D4 | Resume phase, remote head and the branch's one change folder for implement/care | Restart resume phase and resume change folder | None |
| D5 | Automatic gate order, once per attempt, recheck before first write | Automatic restart: gate and once per attempt | None |
| D6 | Reason line, ordered stop/unwatch/archive, run-phase kept, model/instruction by phase | Restart write order, claim reset, thread launch, report | None |
| D7 | Apply `Change folder` and archived-change entry in task-run | Restarted attempt: apply instruction | None |
| D8 | Restarted and Stuck wake-report lists | Wake report | None |

**Drift warnings** (non-blocking):

- None. The two spec-wording notes from Task 8 (trigger disablement after Advance, owner-ended care filtered by the gate) remain non-blocking wording observations; the observable behavior matches.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `0f2d6ab6dc6ac90a05ba7f112080c67ee6beabd1..d91adbbcafdd0a848be3de87bd20e1c2935e8b69`

---

## Overall Decision

- [x] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [ ] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: `<list>`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: `<which>`

**Next step**:

Produce `finalize.md` per `openspec instructions finalize --change restart-dead-or-stuck-thread`.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - FAIL, checked tree changed → commit or revert what changed it, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
