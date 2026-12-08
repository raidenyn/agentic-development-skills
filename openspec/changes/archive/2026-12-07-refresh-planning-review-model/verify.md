# Verification Report

**Change**: `refresh-planning-review-model`
**Checked head**: `a2748aba06fce27ef0da07846f07515fbd5af083`
**Checked tree**: `5ca5c186dc560d5910310fc9608187e8c25a53c0`
**Iteration**: `1`
**Verifier**: OpenCode session (subagent-driven-development executor)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
$ openspec validate --all --json    # run after the checked-tree record
exit 0; 31 item(s); 0 invalid; 47 WARNING issue(s), none of them an error

$ openspec validate refresh-planning-review-model
"Change 'refresh-planning-review-model' is valid"
```

Every warning is `Requirement text is very long (>500 characters)`; the change's own two delta specs hold 7 of them. No item failed.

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

`tasks.md` holds 5 checkboxes, all `- [x]`: 1.1, 2.1, 2.2, 3.1, 3.2.

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/<name>/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| `conductor-wake` | ✗ pending sync | The delta adds "Refresh the review model of a planning run", "Refresh only a working thread", "Refresh message", "Refresh fence" and modifies "Wake order" and "Wake report"; `openspec/specs/conductor-wake/spec.md` has none of them yet. Archive syncs it. |
| `task-run-thread` | ✗ pending sync | The delta adds "Review refresh in planning", "Review refresh: reviewer and listing", "Review refresh: work goes on" and modifies "Run mark", "Run mark: fields", "Messages told apart in a conductor run"; `openspec/specs/task-run-thread/spec.md` has none of them yet. Archive syncs it. |

Pending sync is the expected pre-archive state: `openspec/specs/` changes only at archive, from these delta specs (the plan's Global Constraints).

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| Decision 1 (the thread's own messages say what it was told last) | newest conductor `user_message` with the exact `Launch key:` line and a `Review model:` line | "Refresh the review model of a planning run" (the cell the run was told last) | none |
| Decision 3 (only a working thread gets the message) | active run or background work, no pending request; narrower than Stuck on purpose for `preparing`/`queued` | "Refresh only a working thread" (active run or background work, no pending request, not archived, titled with the launch key) | the shipped fence also counts `blockedOnThreadWait` as work, as Stuck does, and reads `<work>/pending-<f>.json`; `design.md` keeps the plan's narrower wording. Deliberate, listed in `brainstorm.md`. |
| Decision 5 (the message) | first line ends with `<start review sentence>`; `Launch key:`, `Phase: plan`, `Review model:`; no `Head:`, no `Phase: implement`, no `phase-done` | "Refresh message" | none; two tests read the fence and assert each negative |
| Decision 6 (what the thread does) | mark guard, `jq` update, listing, go on | "Review refresh in planning", "…reviewer and listing", "…work goes on" | none |
| Plan Task 2's fence text | the old fence without `blockedOnThreadWait` and without the pending read | shipped fence in `run-github.md` | `plan.md` and `design.md` still show the pre-ruling fence; they stay the record of what was approved. Listed in `brainstorm.md`. |

**Drift warnings** (non-blocking):

- `design.md` decision 3 and `plan.md` Task 2's fence text predate the ruled thread-wait and pending-request changes the shipped fence carries. The shipped text is the stricter one, and `brainstorm.md` lists both calls.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `be718c8971ecebbb5050ac1f8e14e438a1230ff7..a2748ab`

`git status --porcelain` is empty. The code commits are `f076dc2a`, `4381be07`, `8f9f8275`, `f628e986`, `21a078f9`, `f859d621`, `782e76b6`; `a2748aba` is the receipt and decision-log commit. The checked tree printed `5ca5c186dc560d5910310fc9608187e8c25a53c0` both before and after the checks.

---

## Verification Report: refresh-planning-review-model

### Summary

| Dimension    | Status           |
|--------------|------------------|
| Completeness | 5/5 tasks, 12 requirements (9 added, 3 modified) |
| Correctness  | 12/12 requirements covered; every fence scenario run by `tests/integrations/project-conductor/refresh.test.mts` |
| Coherence    | Followed; one deliberate, listed deviation of `design.md` decision 3 |

### Issues by Priority

1. **CRITICAL** (Must fix before archive): none.

2. **WARNING** (Should fix): none blocking.
   - `design.md` decision 3 and `plan.md` Task 2 keep the pre-ruling fence text; the shipped fence counts a thread wait as work and reads `<work>/pending-<f>.json`. The behaviour is the stricter one and both calls are listed in `brainstorm.md`.

3. **SUGGESTION** (Nice to fix):
   - Wake-level scenarios (a run in `implement`, a blocked item, an idle thread that reported its plan) are stated as prose rules for the conductor rather than covered by an automated test; the fence's own scenarios are covered by the integration test's case table.

**Final Assessment**: No critical issues. 1 warning to consider. Ready for archive (with noted improvements).
