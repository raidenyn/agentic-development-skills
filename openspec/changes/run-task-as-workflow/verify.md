# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `run-task-as-workflow`
**Checked head**: `6f139b2f75e3220276c0c075d2afc6ea7dcf38f5`
**Checked tree**: `3e0d5e61b95962d89cb43a28f833563709a81f83`
**Iteration**: `2`
**Verifier**: claude-opus-5-5 (session agent), with two claude-opus-5-5 subagents for the requirement-to-code mapping (`openspec-verify-change`)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
{"totals":{"items":33,"passed":33,"failed":0},"byType":{"change":{"items":2,"passed":2,"failed":0},"spec":{"items":31,"passed":31,"failed":0}}}
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]` (36 of 36; 0 open)

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| `conductor-workflow` | ✗ pending sync | New capability: no `openspec/specs/conductor-workflow/spec.md` yet; 20 added requirements |
| `task-run-thread` | ✗ pending sync | 8 added, 4 modified requirements not in the main spec |
| `conductor-phase-stop` | ✗ pending sync | 2 modified requirements (the `step-` hand-offs) not in the main spec |

Finalize syncs all three.

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D2 run as a generator of operations | generator yields ops, engine adapter drives them, a fake driver runs them in tests | conductor-workflow "Run order is testable without the engine" | none |
| D6 look, claim, guard, release | look before any write, owned writes with intent, guard before every write and turn | "Look before claiming", "Owned writes", "Claim writes", "Guard before every write and turn" | none; the claim-branch write is now `createLinkedBranch` (neither design nor specs name the command) |
| D8 switch | fresh read of settings, switcher agent, confirm, at most 3 attempts | "Switch with a fresh session" | none; a gap ends the run through `stopRun` before an attempt is counted |
| D13 stop hook | only the `HANDOFFS` list changes | conductor-phase-stop "Conductor-phase-open predicate" | none |
| D10 templates | task 2 makes the issue copy and the `blocked` label | task-run-thread "Workflow run: questions" | none |

**Drift warnings** (non-blocking):

- `plan.md:418-419` still gives `createBranch` as `gh issue develop`; the code uses `createLinkedBranch` since the claim fix. `plan.md` is the historical plan; the task report records the fix.
- `skills/project-conductor/references/run-github.md:862` (old conductor-thread procedure, a file this task must leave unchanged) still uses `gh issue develop`; it runs in a git checkout, where the command works.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (only this change's `apply.md` is modified, which is exempt)
- [x] Checked tree computed again after the checks equals the recorded one (`3e0d5e61b95962d89cb43a28f833563709a81f83`)

**Commit range**: `7f2fe95a..6f139b2f` (140 commits, including the merge of `origin/main` with #191)

### Requirement mapping (`openspec-verify-change`)

| Capability | Requirements | With code evidence | Scenarios | With a test |
|---|---|---|---|---|
| conductor-workflow | 20 added | 20 | 58 | all, unit or driven; some only at unit level (below) |
| task-run-thread | 8 added, 4 modified | 12 | 31 | 23; the 8 without a test are older scenarios the modified requirements carry, all on the unchanged conductor-thread path |
| conductor-phase-stop | 2 modified | 2 | 8 | 8 |

No requirement is missing. No CRITICAL issue.

**Warnings**

1. Takeover (`src/conductor/task-run.mts:231-232`): the guard runs before the record-only takeover turn; a failed guard ends the run stopped without the takeover turn, so the owner's answer is not recorded in the thread. The outcome (stopped) is the one the spec gives.
2. Merged route (`src/conductor/lib/advance.mts:164-167`): the merged branch of an implement `done` skips the Attempt and Run phase checks the spec lists before it branches on the pull request's state. The route is read-only, as design D9 says.
3. A plan turn that failed but returned a thread still writes Run thread before stopping (`task-run.mts:529-534`); the spec exempts only a `stopped` result. Outcome-equivalent.
4. After `phase-implement`, a closed issue or gone branch is checked before the settings (`lib/claim.mts:383-391`), so a merged task settles even when the board now names another server. The route is read-only.
5. `skills/task-run/references/workflow-run.md:75` says the run makes the issue copy and the `blocked` label; the run does not yet. The spec and design D10 give it to task 2, and the task report lists it under "Left to task 2".
6. Scenarios with unit coverage only: "Started twice" (the key, not the engine's deduplication), "Switch model missing", "Board names another server" (thread-id variant); "Stop between two writes" does not assert the assignee skip.

Checked and not a warning: `++s.switches` before the switch guard (`task-run.mts:382`). A guard gap returns `stopRun`, which ends the run, so a gap never counts as a failed switch.

**Suggestions**

- `lib/claim.mts:553`: the "target without intent" rule lives only in `ownedCheck`; a comment would make it findable.
- `workflow-run.md:79`: a mismatched answer message returns `stopped`, which the spec does not state.

---

## Overall Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS_WITH_WARNINGS — warnings 1 to 6 and the two drift warnings above; ready for the finalize artifact
- [ ] ❌ FAIL

**Next step**:

The finalize artifact: merge back, sync the three capabilities, archive, draft pull request, head review, monitoring to merge.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - FAIL, checked tree changed → commit or revert what changed it, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
